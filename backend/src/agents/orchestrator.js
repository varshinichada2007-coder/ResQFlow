import crypto from 'crypto';
import { getDatabase } from '../db/database.js';
import { parseJsonField } from '../utils/jsonHelper.js';
import { recordSkippedAgent } from './baseAgent.js';
import {
  AGENT_NAME as AGENT_1_NAME,
  runDisasterMonitoringAgent,
} from './disasterMonitoringAgent.js';
import {
  AGENT_NAME as AGENT_2_NAME,
  runResourceManagementAgent,
} from './resourceManagementAgent.js';
import {
  AGENT_NAME as AGENT_3_NAME,
  runPriorityDecisionAgent,
} from './priorityDecisionAgent.js';
import {
  AGENT_NAME as AGENT_4_NAME,
  runRouteOptimisationAgent,
} from './routeOptimisationAgent.js';
import {
  AGENT_NAME as AGENT_5_NAME,
  runLogisticsCoordinationAgent,
} from './logisticsCoordinationAgent.js';
import {
  AGENT_NAME as AGENT_6_NAME,
  runSafetyValidationAgent,
} from './safetyValidationAgent.js';

const AGENT_PIPELINE_ORDER = [
  { name: AGENT_1_NAME, task: 'Analyze disaster incident with Gemini AI' },
  { name: AGENT_2_NAME, task: 'Audit depot inventory and shortages' },
  { name: AGENT_3_NAME, task: 'Compute deterministic regional priority ranking' },
  { name: AGENT_4_NAME, task: 'Calculate OSRM depot-to-region routes' },
  { name: AGENT_5_NAME, task: 'Prepare proposed dispatch plan' },
  { name: AGENT_6_NAME, task: 'Validate dispatch proposal against safety rules' },
];

/**
 * Marks any swarm runs left in 'Running' state (e.g., from an unexpected server restart)
 * as 'Interrupted' so workflow state remains accurate and recoverable.
 */
export function recoverInterruptedSwarmRuns() {
  const db = getDatabase();
  const info = db
    .prepare(
      `UPDATE swarm_runs
       SET status = 'Interrupted',
           completed_at = datetime('now'),
           error_message = COALESCE(error_message, 'Server restarted while swarm run was in progress')
       WHERE status = 'Running'`
    )
    .run();

  if (info.changes > 0) {
    console.warn(`[SWARM] Marked ${info.changes} interrupted swarm run(s) from prior process.`);
  }
  return info.changes;
}

function finalizeSwarmRun(db, { runId, status, totalTimeMs, finalResult, errorMessage = null }) {
  db.prepare(
    `UPDATE swarm_runs
     SET status = ?,
         completed_at = datetime('now'),
         total_execution_time_ms = ?,
         final_result = ?,
         error_message = ?
     WHERE id = ?`
  ).run(
    status,
    Math.max(0, Math.round(totalTimeMs)),
    finalResult ? JSON.stringify(finalResult) : null,
    errorMessage,
    runId
  );
}

/**
 * Executes the six specialized AI agents in strict dependency order for an incident.
 * Pipeline architecture supports future parallelization of Stage 1 (Agents 1 & 2)
 * before Stage 2 (Agent 3 -> Agent 4 -> Agent 5 -> Agent 6).
 */
export async function runSwarmForIncident(incidentId, options = {}) {
  const db = getDatabase();
  const services = options.services || {};

  // Verify incident exists
  const incident = db
    .prepare('SELECT id, title, disaster_type, severity, status FROM incidents WHERE id = ?')
    .get(incidentId);
  if (!incident) {
    const err = new Error(`Incident #${incidentId} not found`);
    err.statusCode = 404;
    throw err;
  }

  // Prevent duplicate concurrent execution for the same incident
  const activeRun = db
    .prepare("SELECT id, started_at FROM swarm_runs WHERE incident_id = ? AND status = 'Running'")
    .get(incidentId);
  if (activeRun) {
    const err = new Error(
      `A swarm run (${activeRun.id}) is already in progress for incident #${incidentId}`
    );
    err.statusCode = 409;
    throw err;
  }

  const runId = `run_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const runStartedAt = Date.now();

  db.prepare(
    `INSERT INTO swarm_runs (id, incident_id, status)
     VALUES (?, ?, 'Running')`
  ).run(runId, incidentId);

  const agentTraces = [];
  let stage1 = null;
  let stage2 = null;
  let stage3 = null;
  let stage4 = null;
  let stage5 = null;
  let stage6 = null;

  const abortWithFailure = (failedStageIndex, failedAgent) => {
    const reason = `Stopped after prerequisite failure in ${failedAgent.agent_name}: ${failedAgent.error_message}`;
    for (let idx = failedStageIndex + 1; idx < AGENT_PIPELINE_ORDER.length; idx += 1) {
      const skippedSpec = AGENT_PIPELINE_ORDER[idx];
      const skippedTrace = recordSkippedAgent({
        agentName: skippedSpec.name,
        runId,
        task: skippedSpec.task,
        reason,
      });
      agentTraces.push(skippedTrace);
    }

    const totalMs = Date.now() - runStartedAt;
    const partialResult = {
      run_id: runId,
      incident_id: incidentId,
      status: 'Failed',
      failed_agent: failedAgent.agent_name,
      error_message: failedAgent.error_message,
      agent_executions: agentTraces,
      disaster_analysis: stage1?.output ?? null,
      resource_assessment: stage2?.output ?? null,
      priority_ranking: stage3?.output ?? null,
      route_optimisation: stage4?.output ?? null,
      dispatch_proposal: stage5?.output ?? null,
      safety_validation: stage6?.output ?? null,
    };

    finalizeSwarmRun(db, {
      runId,
      status: 'Failed',
      totalTimeMs: totalMs,
      finalResult: partialResult,
      errorMessage: failedAgent.error_message,
    });

    return {
      run_id: runId,
      incident_id: incidentId,
      status: 'Failed',
      total_execution_time_ms: totalMs,
      error_message: failedAgent.error_message,
      ...partialResult,
    };
  };

  try {
    // Stage 1A: Disaster Monitoring Agent (Gemini AI)
    stage1 = await runDisasterMonitoringAgent({ runId, incidentId, services });
    agentTraces.push(stage1);
    if (stage1.status === 'Failed') {
      return abortWithFailure(0, stage1);
    }

    // Stage 1B: Resource Management Agent (SQLite Inventory)
    stage2 = await runResourceManagementAgent({ runId, incidentId });
    agentTraces.push(stage2);
    if (stage2.status === 'Failed') {
      return abortWithFailure(1, stage2);
    }

    // Stage 2: Priority Decision Agent (Deterministic Ranking)
    stage3 = await runPriorityDecisionAgent({
      runId,
      incidentId,
      aiSuggestedSeverity: stage1.output?.ai_analysis?.suggested_severity,
    });
    agentTraces.push(stage3);
    if (stage3.status === 'Failed') {
      return abortWithFailure(2, stage3);
    }

    // Stage 3: Route Optimisation Agent (OSRM + SQLite Routes)
    const recommendedDepotIds = Array.from(
      new Set(
        (stage2.output?.region_resource_plans || []).flatMap((plan) =>
          (plan.requirements || []).flatMap((req) =>
            (req.recommended_depots || []).map((d) => d.depot_id)
          )
        )
      )
    );

    stage4 = await runRouteOptimisationAgent({
      runId,
      incidentId,
      rankedRegions: stage3.output.ranked_regions,
      recommendedDepotIds,
      services,
    });
    agentTraces.push(stage4);
    if (stage4.status === 'Failed') {
      return abortWithFailure(3, stage4);
    }

    // Stage 4: Logistics Coordination Agent (Proposed Dispatch Plan)
    stage5 = await runLogisticsCoordinationAgent({
      runId,
      incidentId,
      rankedRegions: stage3.output.ranked_regions,
      regionResourcePlans: stage2.output.region_resource_plans,
      calculatedRoutes: stage4.output.calculated_routes,
    });
    agentTraces.push(stage5);
    if (stage5.status === 'Failed') {
      return abortWithFailure(4, stage5);
    }

    // Stage 5: Safety & Validation Agent (Independent Integrity Gate)
    stage6 = await runSafetyValidationAgent({
      runId,
      incidentId,
      proposedDispatches: stage5.output.proposed_dispatches,
      unfulfilledNeeds: stage5.output.unfulfilled_needs,
    });
    agentTraces.push(stage6);

    const totalMs = Date.now() - runStartedAt;
    const finalResult = {
      run_id: runId,
      incident_id: incidentId,
      incident_title: incident.title,
      status: 'Completed',
      total_execution_time_ms: totalMs,
      proposal_only: true,
      requires_human_approval: true,
      agent_executions: agentTraces,
      disaster_analysis: stage1.output,
      resource_assessment: stage2.output,
      priority_ranking: stage3.output,
      route_optimisation: stage4.output,
      dispatch_proposal: stage5.output,
      safety_validation: stage6.output,
    };

    finalizeSwarmRun(db, {
      runId,
      status: 'Completed',
      totalTimeMs: totalMs,
      finalResult,
      errorMessage:
        stage6.output?.validation_status === 'Rejected'
          ? 'Safety & Validation Agent rejected the dispatch proposal'
          : null,
    });

    return finalResult;
  } catch (unexpectedError) {
    const totalMs = Date.now() - runStartedAt;
    finalizeSwarmRun(db, {
      runId,
      status: 'Failed',
      totalTimeMs: totalMs,
      finalResult: null,
      errorMessage: unexpectedError.message || 'Unexpected orchestrator failure',
    });
    throw unexpectedError;
  }
}

export function getSwarmRunStatus(runId) {
  const db = getDatabase();
  const run = db
    .prepare(
      `SELECT sr.id, sr.incident_id, i.title AS incident_title, sr.status,
              sr.approval_status, sr.reviewed_by, sr.review_notes, sr.reviewed_at,
              sr.started_at, sr.completed_at, sr.total_execution_time_ms, sr.error_message
       FROM swarm_runs sr
       LEFT JOIN incidents i ON i.id = sr.incident_id
       WHERE sr.id = ?`
    )
    .get(runId);

  if (!run) return null;

  const logs = db
    .prepare(
      `SELECT id, agent_name, status, execution_time_ms, error_message, created_at
       FROM agent_logs WHERE run_id = ? ORDER BY id ASC`
    )
    .all(runId);

  return {
    ...run,
    agents_executed: logs.length,
    agent_statuses: logs,
  };
}

export function getSwarmRunLogs(runId) {
  const db = getDatabase();
  const run = db.prepare('SELECT id FROM swarm_runs WHERE id = ?').get(runId);
  if (!run) return null;

  return db
    .prepare(
      `SELECT id, run_id, agent_name, task, status, input_data, output_data,
              execution_time_ms, error_message, created_at
       FROM agent_logs
       WHERE run_id = ?
       ORDER BY id ASC`
    )
    .all(runId)
    .map((row) => ({
      ...row,
      input_data: parseJsonField(row.input_data, null),
      output_data: parseJsonField(row.output_data, null),
    }));
}

export function getSwarmRunResults(runId) {
  const db = getDatabase();
  const run = db
    .prepare(
      `SELECT sr.id, sr.incident_id, i.title AS incident_title, sr.status,
              sr.approval_status, sr.reviewed_by, sr.review_notes, sr.reviewed_at,
              sr.started_at, sr.completed_at, sr.total_execution_time_ms,
              sr.final_result, sr.error_message
       FROM swarm_runs sr
       LEFT JOIN incidents i ON i.id = sr.incident_id
       WHERE sr.id = ?`
    )
    .get(runId);

  if (!run) return null;

  return {
    ...run,
    final_result: parseJsonField(run.final_result, null),
  };
}

export function listSwarmRuns(limit = 20) {
  const db = getDatabase();
  return db
    .prepare(
      `SELECT sr.id, sr.incident_id, i.title AS incident_title, sr.status,
              sr.approval_status, sr.reviewed_by, sr.review_notes, sr.reviewed_at,
              sr.started_at, sr.completed_at, sr.total_execution_time_ms, sr.error_message,
              sr.final_result
       FROM swarm_runs sr
       LEFT JOIN incidents i ON i.id = sr.incident_id
       ORDER BY datetime(sr.started_at) DESC, sr.rowid DESC
       LIMIT ?`
    )
    .all(limit)
    .map((row) => ({
      ...row,
      final_result: parseJsonField(row.final_result, null),
    }));
}
