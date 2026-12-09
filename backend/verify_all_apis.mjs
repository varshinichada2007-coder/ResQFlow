/**
 * ResQFlow AI - Complete Backend API & Multi-Agent Workflow Verification Suite
 *
 * Tests all 30 registered API endpoints, authentication & RBAC enforcement,
 * Zod request validation, transactional inventory rollback, duplicate approval
 * protection, OSRM routing, Gemini analysis, and the full end-to-end disaster
 * response workflow against an isolated controlled SQLite database.
 *
 * Usage:
 *   cd backend && node verify_all_apis.mjs
 *
 * Never prints API keys, passwords, or JWT tokens.
 */

import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VERIFY_PORT = Number(process.env.VERIFY_PORT || 5055);
const BASE_URL = `http://127.0.0.1:${VERIFY_PORT}/api`;
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'resqflow-api-verify-'));
const TEMP_DB_PATH = path.join(TEMP_DIR, 'resqflow-verify.db');

// Dev credentials sourced from environment or local development seed defaults
const ADMIN_CREDS = {
  username: process.env.VERIFY_ADMIN_USER || 'admin',
  password: process.env.VERIFY_ADMIN_PASS || 'ResQAdmin!2026',
};
const VIEWER_CREDS = {
  username: process.env.VERIFY_VIEWER_USER || 'viewer',
  password: process.env.VERIFY_VIEWER_PASS || 'ResQViewer!2026',
};

const REGISTERED_ENDPOINTS = [
  'GET /api/health',
  'POST /api/auth/login',
  'GET /api/auth/me',
  'GET /api/incidents',
  'POST /api/incidents',
  'GET /api/regions',
  'GET /api/depots',
  'GET /api/resources',
  'GET /api/vehicles',
  'GET /api/routes',
  'GET /api/dispatches',
  'GET /api/agents/logs',
  'GET /api/services/gemini/health',
  'POST /api/services/gemini/analyze-disaster',
  'GET /api/services/osrm/health',
  'POST /api/services/osrm/route',
  'POST /api/services/osrm/matrix',
  'POST /api/swarm/run',
  'GET /api/swarm/runs',
  'GET /api/swarm/status/:runId',
  'GET /api/swarm/logs/:runId',
  'GET /api/swarm/results/:runId',
  'POST /api/swarm/:runId/approve',
  'POST /api/swarm/:runId/reject',
  'POST /api/dispatches/:id/depart',
  'POST /api/dispatches/:id/simulate-step',
  'PATCH /api/dispatches/:id/status',
  'POST /api/demo/reset',
  'GET /api/inventory/transactions',
  'GET /api/audit-logs',
];

const results = [];
const testedEndpoints = new Set();

function recordTest(endpointKey, name, fn) {
  return { endpointKey, name, fn };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until timeout
    }
    await wait(250);
  }
  throw new Error(`Backend failed to start within ${timeoutMs}ms`);
}

async function apiRequest(method, routePath, { token, body } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE_URL}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  return { status: res.status, ok: res.ok, json };
}

function sumDepotResourceTotals(resources) {
  return resources.reduce((sum, item) => sum + Number(item.quantity_available || 0), 0);
}

async function main() {
  const serverLogs = [];
  const backendProc = spawn('node', ['src/index.js'], {
    cwd: __dirname,
    env: {
      ...process.env,
      PORT: String(VERIFY_PORT),
      NODE_ENV: 'development',
      DB_PATH: TEMP_DB_PATH,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  backendProc.stdout.on('data', (chunk) => serverLogs.push(chunk.toString()));
  backendProc.stderr.on('data', (chunk) => serverLogs.push(chunk.toString()));

  const state = {
    adminToken: '',
    viewerToken: '',
    createdIncidentId: null,
    rejectedRunId: null,
    approvedRunId: null,
    rollbackTestRunId: null,
    dispatches: [],
  };

  try {
    await waitForServer(`${BASE_URL}/health`);

    // Seed baseline deterministically via Node child or reset endpoint after admin login
    const checks = [
      // 1. Health & Baseline Verification
      recordTest('GET /api/health', 'Health endpoint reports SQLite connected + FK enabled', async () => {
        const res = await apiRequest('GET', '/health');
        assert.equal(res.status, 200);
        assert.equal(res.json.success, true);
        assert.equal(res.json.service, 'ResQFlow AI Backend');
        assert.equal(res.json.status, 'healthy');
        assert.equal(res.json.database.connected, true);
        assert.equal(res.json.database.foreignKeysEnabled, true);
      }),

      // 2. Unknown route 404 handling
      recordTest('GET /api/health', 'Undefined API route returns controlled 404 JSON error', async () => {
        const res = await apiRequest('GET', '/nonexistent-endpoint-check');
        assert.equal(res.status, 404);
        assert.equal(res.json.success, false);
        assert.equal(res.json.error.statusCode, 404);
      }),

      // 3. Authentication endpoints + negative auth cases
      recordTest('POST /api/auth/login', 'Invalid credentials return 401 and malformed login returns 400', async () => {
        const badCreds = await apiRequest('POST', '/auth/login', {
          body: { username: ADMIN_CREDS.username, password: 'WrongPassword!999' },
        });
        assert.equal(badCreds.status, 401);
        assert.equal(badCreds.json.success, false);

        const badShape = await apiRequest('POST', '/auth/login', {
          body: { username: 'a', password: '12' },
        });
        assert.equal(badShape.status, 400);
        assert.equal(badShape.json.success, false);
      }),

      recordTest('POST /api/auth/login', 'Valid admin and viewer logins issue tokens with expected roles', async () => {
        const adminLogin = await apiRequest('POST', '/auth/login', { body: ADMIN_CREDS });
        assert.equal(adminLogin.status, 200);
        assert.equal(adminLogin.json.success, true);
        assert.equal(adminLogin.json.data.user.role, 'admin');
        assert.ok(typeof adminLogin.json.data.token === 'string' && adminLogin.json.data.token.length > 20);
        state.adminToken = adminLogin.json.data.token;

        const viewerLogin = await apiRequest('POST', '/auth/login', { body: VIEWER_CREDS });
        assert.equal(viewerLogin.status, 200);
        assert.equal(viewerLogin.json.data.user.role, 'viewer');
        assert.ok(typeof viewerLogin.json.data.token === 'string' && viewerLogin.json.data.token.length > 20);
        state.viewerToken = viewerLogin.json.data.token;
      }),

      recordTest('GET /api/auth/me', 'Unauthenticated and invalid tokens return 401; valid tokens return verified user', async () => {
        const unauth = await apiRequest('GET', '/auth/me');
        assert.equal(unauth.status, 401);

        const tampered = await apiRequest('GET', '/auth/me', { token: 'invalid.jwt.token' });
        assert.equal(tampered.status, 401);

        const meAdmin = await apiRequest('GET', '/auth/me', { token: state.adminToken });
        assert.equal(meAdmin.status, 200);
        assert.equal(meAdmin.json.data.role, 'admin');

        const meViewer = await apiRequest('GET', '/auth/me', { token: state.viewerToken });
        assert.equal(meViewer.status, 200);
        assert.equal(meViewer.json.data.role, 'viewer');
      }),

      // 4. Demo Reset RBAC + Baseline initialization
      recordTest('POST /api/demo/reset', 'Demo reset enforces 401 unauth, 403 viewer, and restores clean baseline for admin', async () => {
        const unauth = await apiRequest('POST', '/demo/reset');
        assert.equal(unauth.status, 401);

        const viewer = await apiRequest('POST', '/demo/reset', { token: state.viewerToken });
        assert.equal(viewer.status, 403);

        const admin = await apiRequest('POST', '/demo/reset', { token: state.adminToken });
        assert.equal(admin.status, 200);
        assert.equal(admin.json.success, true);
        assert.equal(admin.json.data.totals.incidents, 1);
        assert.equal(admin.json.data.totals.affected_regions, 3);
        assert.equal(admin.json.data.totals.depots, 3);
        assert.equal(admin.json.data.totals.vehicles, 4);
      }),

      // 5. Core GET endpoints on clean seeded baseline
      recordTest('GET /api/incidents', 'Returns seeded flood incident with 3 nested affected regions', async () => {
        const res = await apiRequest('GET', '/incidents');
        assert.equal(res.status, 200);
        assert.equal(res.json.success, true);
        assert.equal(res.json.count, 1);
        assert.equal(res.json.data[0].affected_regions.length, 3);
      }),

      recordTest('POST /api/incidents', 'Validates invalid incident input (400) and persists valid incident + region (201)', async () => {
        const invalid = await apiRequest('POST', '/incidents', {
          body: { title: 'Hi', disaster_type: 'Flood', description: 'Bad', severity: 'Invalid' },
        });
        assert.equal(invalid.status, 400);

        const created = await apiRequest('POST', '/incidents', {
          body: {
            title: 'Simulated Coastal Flash Flood Alert',
            disaster_type: 'Flash Flood',
            description: 'Simulated verification incident for API persistence test.',
            severity: 'High',
            regions: [
              {
                region_name: 'Simulated Test Basin',
                latitude: 13.11,
                longitude: 80.22,
                affected_population: 250,
                urgency_score: 75,
                vulnerability_score: 65,
                required_supplies: [{ resource_type: 'Drinking Water', quantity: 250, unit: 'liters' }],
              },
            ],
          },
        });
        assert.equal(created.status, 201);
        assert.equal(created.json.success, true);
        assert.ok(created.json.data.id > 1);
        assert.equal(created.json.data.affected_regions.length, 1);
        state.createdIncidentId = created.json.data.id;

        const listAfter = await apiRequest('GET', '/incidents');
        assert.equal(listAfter.json.count, 2);

        // Restore clean 1-incident demo baseline before workflow tests
        const resetRes = await apiRequest('POST', '/demo/reset', { token: state.adminToken });
        assert.equal(resetRes.status, 200);
      }),

      recordTest('GET /api/regions', 'Lists seeded affected regions with parsed required_supplies', async () => {
        const res = await apiRequest('GET', '/regions');
        assert.equal(res.status, 200);
        assert.equal(res.json.count, 3);
        assert.ok(Array.isArray(res.json.data[0].required_supplies));
      }),

      recordTest('GET /api/depots', 'Lists 3 depots with nested resource stock and non-negative totals', async () => {
        const res = await apiRequest('GET', '/depots');
        assert.equal(res.status, 200);
        assert.equal(res.json.count, 3);
        for (const depot of res.json.data) {
          assert.ok(Array.isArray(depot.resources));
          assert.ok(depot.total_units >= 0);
        }
      }),

      recordTest('GET /api/resources', 'Lists warehouse resources without negative quantities', async () => {
        const res = await apiRequest('GET', '/resources');
        assert.equal(res.status, 200);
        assert.ok(res.json.count > 0);
        for (const r of res.json.data) {
          assert.ok(r.quantity_available >= 0);
        }
      }),

      recordTest('GET /api/vehicles', 'Lists 4 fleet vehicles with capacities and statuses', async () => {
        const res = await apiRequest('GET', '/vehicles');
        assert.equal(res.status, 200);
        assert.equal(res.json.count, 4);
      }),

      recordTest('GET /api/routes', 'Lists routes endpoint cleanly', async () => {
        const res = await apiRequest('GET', '/routes');
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.json.data));
      }),

      recordTest('GET /api/dispatches', 'Lists dispatches endpoint cleanly', async () => {
        const res = await apiRequest('GET', '/dispatches');
        assert.equal(res.status, 200);
        assert.ok(Array.isArray(res.json.data));
      }),

      // 6. External Service Health & APIs (Gemini + OSRM)
      recordTest('GET /api/services/gemini/health', 'Returns Gemini connectivity status without exposing API key', async () => {
        const res = await apiRequest('GET', '/services/gemini/health');
        assert.equal(res.status, 200);
        assert.equal(res.json.service, 'gemini');
        assert.equal(res.json.data.configured, true);
        assert.equal(res.json.data.connected, true);
        assert.ok(!JSON.stringify(res.json).includes(process.env.GEMINI_API_KEY || 'NEVER_MATCH_PLACEHOLDER'));
      }),

      recordTest('POST /api/services/gemini/analyze-disaster', 'Rejects invalid payload (400) and returns Zod-validated Gemini analysis (200)', async () => {
        const invalid = await apiRequest('POST', '/services/gemini/analyze-disaster', {
          body: { title: 'A' },
        });
        assert.equal(invalid.status, 400);

        const valid = await apiRequest('POST', '/services/gemini/analyze-disaster', {
          body: {
            title: 'Simulated River Basin Flood',
            description: 'Heavy monsoon flooding inundating low-lying coastal neighborhoods with 1200 displaced.',
            disaster_type: 'Flood',
            affected_population: 1200,
            location: { region_name: 'Region A - North Basin', latitude: 13.0827, longitude: 80.2707 },
          },
        });
        assert.equal(valid.status, 200);
        assert.equal(valid.json.success, true);
        assert.equal(valid.json.data.confidence_indicator.is_ai_estimate, true);
        assert.ok(Array.isArray(valid.json.data.required_supplies) && valid.json.data.required_supplies.length > 0);
      }),

      recordTest('GET /api/services/osrm/health', 'Verifies live OSRM routing connectivity', async () => {
        const res = await apiRequest('GET', '/services/osrm/health');
        assert.equal(res.status, 200);
        assert.equal(res.json.service, 'osrm');
        assert.equal(res.json.data.connected, true);
      }),

      recordTest('POST /api/services/osrm/route', 'Validates bad input (400/404), calculates GeoJSON route, and deduplicates persistence', async () => {
        const badBody = await apiRequest('POST', '/services/osrm/route', { body: {} });
        assert.equal(badBody.status, 400);

        const notFound = await apiRequest('POST', '/services/osrm/route', {
          body: { depot_id: 9999, region_id: 1, save_to_db: false },
        });
        assert.equal(notFound.status, 404);

        const first = await apiRequest('POST', '/services/osrm/route', {
          body: { depot_id: 1, region_id: 1, save_to_db: true },
        });
        assert.equal(first.status, 200);
        assert.ok(first.json.data.distance_km > 0);
        assert.equal(first.json.data.route_geometry.type, 'LineString');
        assert.ok(['inserted_new', 'updated_existing'].includes(first.json.data.persistence_action));

        const second = await apiRequest('POST', '/services/osrm/route', {
          body: { depot_id: 1, region_id: 1, save_to_db: true },
        });
        assert.equal(second.status, 200);
        assert.equal(second.json.data.persistence_action, 'updated_existing');
      }),

      recordTest('POST /api/services/osrm/matrix', 'Validates matrix errors (400/404) and computes depot-region matrix (200)', async () => {
        const badBody = await apiRequest('POST', '/services/osrm/matrix', {
          body: { locations: [{ latitude: 13.0, longitude: 80.2 }] },
        });
        assert.equal(badBody.status, 400);

        const notFound = await apiRequest('POST', '/services/osrm/matrix', {
          body: { depot_ids: [9999], region_ids: [1] },
        });
        assert.equal(notFound.status, 404);

        const valid = await apiRequest('POST', '/services/osrm/matrix', {
          body: { depot_ids: [1, 2], region_ids: [1, 2] },
        });
        assert.equal(valid.status, 200);
        assert.equal(valid.json.data.locations.length, 4);
        assert.equal(valid.json.data.distances_km.length, 4);
      }),

      // 7. Complete Workflow Step 2-4: Swarm Execution, All 6 Agents, Rejection Protection
      recordTest('POST /api/swarm/run', 'Validates 400/404 and runs all 6 AI agents for Incident #1 (Run #1)', async () => {
        const badId = await apiRequest('POST', '/swarm/run', { body: { incident_id: -5 } });
        assert.equal(badId.status, 400);

        const missing = await apiRequest('POST', '/swarm/run', { body: { incident_id: 99999 } });
        assert.equal(missing.status, 404);

        const stockBefore = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);

        const runRes = await apiRequest('POST', '/swarm/run', { body: { incident_id: 1 } });
        assert.equal(runRes.status, 200);
        assert.equal(runRes.json.success, true);
        const swarm = runRes.json.data;
        assert.equal(swarm.status, 'Completed');
        assert.equal(swarm.proposal_only, true);
        assert.equal(swarm.requires_human_approval, true);

        const expectedOrder = [
          'Disaster Monitoring Agent',
          'Resource Management Agent',
          'Priority Decision Agent',
          'Route Optimisation Agent',
          'Logistics Coordination Agent',
          'Safety & Validation Agent',
        ];
        assert.deepEqual(
          swarm.agent_executions.map((t) => t.agent_name),
          expectedOrder
        );
        assert.ok(swarm.agent_executions.every((t) => ['Success', 'Warning'].includes(t.status)));

        // Verify Gemini-backed Agent 1 output schema & provenance
        assert.equal(swarm.disaster_analysis.verified_records_modified, false);
        assert.equal(swarm.disaster_analysis.ai_meta.is_ai_estimate, true);
        assert.ok(typeof swarm.disaster_analysis.ai_meta.model === 'string' && swarm.disaster_analysis.ai_meta.model.length > 0);
        const aiOut = swarm.disaster_analysis.ai_analysis;
        assert.equal(aiOut.confidence_indicator.is_ai_estimate, true);
        assert.ok(['Critical', 'High', 'Moderate', 'Low'].includes(aiOut.suggested_severity));
        assert.ok(aiOut.estimated_urgency >= 0 && aiOut.estimated_urgency <= 100);
        assert.ok(Array.isArray(aiOut.required_supplies) && aiOut.required_supplies.length > 0);

        // Verify Agent 2, Agent 3, Agent 4, Agent 5, Agent 6 structured outputs
        assert.equal(swarm.resource_assessment.region_resource_plans.length, 3);
        assert.equal(swarm.priority_ranking.ranked_regions.length, 3);
        const scores = swarm.priority_ranking.ranked_regions.map((r) => r.priority_score);
        assert.ok(scores[0] >= scores[1] && scores[1] >= scores[2]);
        assert.ok(swarm.route_optimisation.calculated_routes.length > 0);
        assert.equal(swarm.safety_validation.validation_status, 'Approved');
        assert.equal(swarm.safety_validation.ready_for_human_approval, true);
        assert.ok(swarm.dispatch_proposal.proposed_dispatches.length > 0);
        state.rejectedRunId = swarm.run_id;
        state.sampleSwarmSummary = {
          run_id: swarm.run_id,
          total_execution_time_ms: swarm.total_execution_time_ms,
          gemini_model: swarm.disaster_analysis.ai_meta.model,
          agents: swarm.agent_executions.map((a) => ({
            agent_name: a.agent_name,
            status: a.status,
            execution_time_ms: a.execution_time_ms,
          })),
          ranked_regions: swarm.priority_ranking.ranked_regions.map((r) => ({
            rank: r.priority_rank,
            region_name: r.region_name,
            priority_score: r.priority_score,
          })),
          proposed_dispatches_count: swarm.dispatch_proposal.proposed_dispatches.length,
        };

        // Verify OSRM routes persisted in SQLite routes endpoint
        const persistedRoutes = await apiRequest('GET', '/routes');
        assert.equal(persistedRoutes.status, 200);
        assert.ok(persistedRoutes.json.count >= swarm.route_optimisation.calculated_routes.length);

        // Proposal generation must NOT deduct inventory
        const stockAfter = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);
        assert.equal(stockAfter, stockBefore);
      }),

      recordTest('GET /api/swarm/runs', 'Lists recent swarm runs and validates limit query', async () => {
        const bad = await apiRequest('GET', '/swarm/runs?limit=999');
        assert.equal(bad.status, 400);

        const res = await apiRequest('GET', '/swarm/runs?limit=10');
        assert.equal(res.status, 200);
        assert.ok(res.json.data.some((r) => r.id === state.rejectedRunId));
      }),

      recordTest('GET /api/swarm/status/:runId', 'Returns live status for Run #1 and 404 for unknown runId', async () => {
        const missing = await apiRequest('GET', '/swarm/status/run_missing_999');
        assert.equal(missing.status, 404);

        const res = await apiRequest('GET', `/swarm/status/${state.rejectedRunId}`);
        assert.equal(res.status, 200);
        assert.equal(res.json.data.status, 'Completed');
        assert.equal(res.json.data.approval_status, 'Pending Review');
        assert.equal(res.json.data.agent_statuses.length, 6);
      }),

      recordTest('GET /api/swarm/logs/:runId', 'Returns 6 persistent agent execution logs for Run #1', async () => {
        const missing = await apiRequest('GET', '/swarm/logs/run_missing_999');
        assert.equal(missing.status, 404);

        const res = await apiRequest('GET', `/swarm/logs/${state.rejectedRunId}`);
        assert.equal(res.status, 200);
        assert.equal(res.json.count, 6);
      }),

      recordTest('GET /api/agents/logs', 'Queries agent logs with optional agent_name filter and validates bad query', async () => {
        const bad = await apiRequest('GET', '/agents/logs?limit=0');
        assert.equal(bad.status, 400);

        const res = await apiRequest(
          'GET',
          '/agents/logs?limit=10&agent_name=Disaster%20Monitoring%20Agent'
        );
        assert.equal(res.status, 200);
        assert.ok(res.json.count >= 1);
      }),

      recordTest('GET /api/swarm/results/:runId', 'Returns full swarm proposal and 404 on unknown runId', async () => {
        const missing = await apiRequest('GET', '/swarm/results/run_missing_999');
        assert.equal(missing.status, 404);

        const res = await apiRequest('GET', `/swarm/results/${state.rejectedRunId}`);
        assert.equal(res.status, 200);
        assert.equal(res.json.data.id, state.rejectedRunId);
        assert.ok(res.json.data.final_result.dispatch_proposal.proposed_dispatches.length > 0);
      }),

      // 8. Reject Proposal & Confirm Stock Unchanged + Rejected Proposal Cannot Be Approved
      recordTest('POST /api/swarm/:runId/reject', 'Enforces 401/403/400, rejects Run #1, leaves inventory untouched, and blocks duplicate reject', async () => {
        const unauth = await apiRequest('POST', `/swarm/${state.rejectedRunId}/reject`, {
          body: { reason: 'Unauthorized test' },
        });
        assert.equal(unauth.status, 401);

        const viewer = await apiRequest('POST', `/swarm/${state.rejectedRunId}/reject`, {
          token: state.viewerToken,
          body: { reason: 'Viewer forbidden test' },
        });
        assert.equal(viewer.status, 403);

        const badReason = await apiRequest('POST', `/swarm/${state.rejectedRunId}/reject`, {
          token: state.adminToken,
          body: { reason: 'no' },
        });
        assert.equal(badReason.status, 400);

        const stockBefore = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);

        const rejectOk = await apiRequest('POST', `/swarm/${state.rejectedRunId}/reject`, {
          token: state.adminToken,
          body: { reason: 'Holding allocation for field hydrology verification' },
        });
        assert.equal(rejectOk.status, 200);
        assert.equal(rejectOk.json.data.approval_status, 'Rejected');

        const stockAfter = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);
        assert.equal(stockAfter, stockBefore);

        const dispatchesAfter = await apiRequest('GET', '/dispatches');
        assert.equal(dispatchesAfter.json.count, 0);

        const dupReject = await apiRequest('POST', `/swarm/${state.rejectedRunId}/reject`, {
          token: state.adminToken,
          body: { reason: 'Second reject attempt' },
        });
        assert.equal(dupReject.status, 409);

        const approveRejected = await apiRequest('POST', `/swarm/${state.rejectedRunId}/approve`, {
          token: state.adminToken,
          body: { confirm: true },
        });
        assert.equal(approveRejected.status, 409);
      }),

      // 9. Generate Run #2, Test RBAC + Approval + Atomic Stock Deduction + Concurrent Double-Approval Protection
      recordTest('POST /api/swarm/:runId/approve', 'Enforces 401/403/400, atomically approves Run #2, deducts stock, and prevents concurrent duplicate approval', async () => {
        const run2 = await apiRequest('POST', '/swarm/run', { body: { incident_id: 1 } });
        assert.equal(run2.status, 200);
        state.approvedRunId = run2.json.data.run_id;

        const unauth = await apiRequest('POST', `/swarm/${state.approvedRunId}/approve`, {
          body: { confirm: true },
        });
        assert.equal(unauth.status, 401);

        const viewer = await apiRequest('POST', `/swarm/${state.approvedRunId}/approve`, {
          token: state.viewerToken,
          body: { confirm: true },
        });
        assert.equal(viewer.status, 403);

        const noConfirm = await apiRequest('POST', `/swarm/${state.approvedRunId}/approve`, {
          token: state.adminToken,
          body: { notes: 'Missing confirm flag' },
        });
        assert.equal(noConfirm.status, 400);

        const resourcesBefore = (await apiRequest('GET', '/resources')).json.data;
        const totalBefore = sumDepotResourceTotals(resourcesBefore);

        // Concurrent double-approval race check: only 1 may succeed (200), the other must return 409
        const [r1, r2] = await Promise.all([
          apiRequest('POST', `/swarm/${state.approvedRunId}/approve`, {
            token: state.adminToken,
            body: { confirm: true, notes: 'Approved in verification workflow' },
          }),
          apiRequest('POST', `/swarm/${state.approvedRunId}/approve`, {
            token: state.adminToken,
            body: { confirm: true, notes: 'Concurrent duplicate request' },
          }),
        ]);

        const statuses = [r1.status, r2.status].sort();
        assert.deepEqual(statuses, [200, 409]);

        const winner = r1.status === 200 ? r1 : r2;
        assert.equal(winner.json.data.approval_status, 'Approved');
        assert.ok(winner.json.data.dispatches_created.length > 0);
        state.dispatches = winner.json.data.dispatches_created;

        const totalAllocated = winner.json.data.dispatches_created.reduce((s, d) => s + d.quantity, 0);
        const totalAfter = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);
        assert.equal(totalAfter, totalBefore - totalAllocated);

        // Duplicate sequential approval must also fail with 409
        const dupAfter = await apiRequest('POST', `/swarm/${state.approvedRunId}/approve`, {
          token: state.adminToken,
          body: { confirm: true },
        });
        assert.equal(dupAfter.status, 409);
      }),

      // 10. Depart Vehicles -> Simulate Movement -> Mark Delivered -> Verify Cancel Stock Restoration
      recordTest('POST /api/dispatches/:id/depart', 'Enforces 401/403/404/409 and transitions Approved dispatch to In Transit', async () => {
        const dispatch = state.dispatches[0];
        assert.ok(dispatch);

        const unauth = await apiRequest('POST', `/dispatches/${dispatch.id}/depart`);
        assert.equal(unauth.status, 401);

        const viewer = await apiRequest('POST', `/dispatches/${dispatch.id}/depart`, {
          token: state.viewerToken,
        });
        assert.equal(viewer.status, 403);

        const missing = await apiRequest('POST', '/dispatches/99999/depart', {
          token: state.adminToken,
        });
        assert.equal(missing.status, 404);

        const departOk = await apiRequest('POST', `/dispatches/${dispatch.id}/depart`, {
          token: state.adminToken,
          body: { notes: 'Departing central depot' },
        });
        assert.equal(departOk.status, 200);
        assert.equal(departOk.json.data.status, 'In Transit');

        const dupDepart = await apiRequest('POST', `/dispatches/${dispatch.id}/depart`, {
          token: state.adminToken,
        });
        assert.equal(dupDepart.status, 409);

        // Depart remaining dispatches from Run #2 if any
        for (const extra of state.dispatches.slice(1)) {
          const extraRes = await apiRequest('POST', `/dispatches/${extra.id}/depart`, {
            token: state.adminToken,
          });
          assert.equal(extraRes.status, 200);
        }
      }),

      recordTest('POST /api/dispatches/:id/simulate-step', 'Enforces 401/403/400 and advances simulated OSRM telemetry along route', async () => {
        const dispatch = state.dispatches[0];

        const unauth = await apiRequest('POST', `/dispatches/${dispatch.id}/simulate-step`, {
          body: { step_pct: 50 },
        });
        assert.equal(unauth.status, 401);

        const viewer = await apiRequest('POST', `/dispatches/${dispatch.id}/simulate-step`, {
          token: state.viewerToken,
          body: { step_pct: 50 },
        });
        assert.equal(viewer.status, 403);

        const badStep = await apiRequest('POST', `/dispatches/${dispatch.id}/simulate-step`, {
          token: state.adminToken,
          body: { step_pct: 250 },
        });
        assert.equal(badStep.status, 400);

        const step1 = await apiRequest('POST', `/dispatches/${dispatch.id}/simulate-step`, {
          token: state.adminToken,
          body: { step_pct: 50 },
        });
        assert.equal(step1.status, 200);
        assert.equal(step1.json.data.route_progress_pct, 50);
        assert.equal(step1.json.data.is_simulated, true);
        assert.equal(step1.json.data.telemetry_mode, 'SIMULATED_OSRM');

        const step2 = await apiRequest('POST', `/dispatches/${dispatch.id}/simulate-step`, {
          token: state.adminToken,
          body: { step_pct: 50 },
        });
        assert.equal(step2.status, 200);
        assert.equal(step2.json.data.route_progress_pct, 100);
      }),

      recordTest('PATCH /api/dispatches/:id/status', 'Enforces 401/403/400, delivers active dispatches, reconciles vehicles to Available, and restores stock on cancel', async () => {
        const dispatch = state.dispatches[0];

        const unauth = await apiRequest('PATCH', `/dispatches/${dispatch.id}/status`, {
          body: { status: 'Delivered' },
        });
        assert.equal(unauth.status, 401);

        const viewer = await apiRequest('PATCH', `/dispatches/${dispatch.id}/status`, {
          token: state.viewerToken,
          body: { status: 'Delivered' },
        });
        assert.equal(viewer.status, 403);

        const badStatus = await apiRequest('PATCH', `/dispatches/${dispatch.id}/status`, {
          token: state.adminToken,
          body: { status: 'InvalidState' },
        });
        assert.equal(badStatus.status, 400);

        // Complete delivery on all departed dispatches
        for (const d of state.dispatches) {
          const delivered = await apiRequest('PATCH', `/dispatches/${d.id}/status`, {
            token: state.adminToken,
            body: { status: 'Delivered', notes: 'Aid handed over cleanly' },
          });
          assert.equal(delivered.status, 200);
          assert.equal(delivered.json.data.status, 'Delivered');
          assert.equal(delivered.json.data.route_progress_pct, 100);
        }

        // Verify all dispatched vehicles returned to 'Available' while non-dispatched Maintenance vehicles stayed unchanged
        const dispatchedVehicleIds = new Set(state.dispatches.map((d) => d.vehicle_id));
        const vehiclesAfterDelivery = (await apiRequest('GET', '/vehicles')).json.data;
        for (const v of vehiclesAfterDelivery) {
          if (dispatchedVehicleIds.has(v.id)) {
            assert.equal(v.status, 'Available');
          }
        }
        const maintenanceVehicle = vehiclesAfterDelivery.find((v) => v.vehicle_name === 'RESQ-TRK-04');
        assert.equal(maintenanceVehicle?.status, 'Maintenance');

        // Re-delivering already-Delivered dispatch must return 409
        const redeliver = await apiRequest('PATCH', `/dispatches/${dispatch.id}/status`, {
          token: state.adminToken,
          body: { status: 'Delivered' },
        });
        assert.equal(redeliver.status, 409);

        // Verify Cancelled transition from Approved restores inventory atomically and releases vehicle
        const runCancel = await apiRequest('POST', '/swarm/run', { body: { incident_id: 1 } });
        assert.equal(runCancel.status, 200);
        const approvedForCancel = await apiRequest('POST', `/swarm/${runCancel.json.data.run_id}/approve`, {
          token: state.adminToken,
          body: { confirm: true, notes: 'Approval before cancellation test' },
        });
        assert.equal(approvedForCancel.status, 200);
        const cancelTarget = approvedForCancel.json.data.dispatches_created[0];
        const stockBeforeCancel = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);
        const cancelRes = await apiRequest('PATCH', `/dispatches/${cancelTarget.id}/status`, {
          token: state.adminToken,
          body: { status: 'Cancelled', notes: 'Verified stock restoration on cancel' },
        });
        assert.equal(cancelRes.status, 200);
        assert.equal(cancelRes.json.data.status, 'Cancelled');
        const stockAfterCancel = sumDepotResourceTotals((await apiRequest('GET', '/resources')).json.data);
        assert.equal(stockAfterCancel, stockBeforeCancel + cancelTarget.quantity);

        // Cancel remaining approved dispatches from runCancel so vehicles/baseline stay clean
        for (const extra of approvedForCancel.json.data.dispatches_created.slice(1)) {
          const cRes = await apiRequest('PATCH', `/dispatches/${extra.id}/status`, {
            token: state.adminToken,
            body: { status: 'Cancelled', notes: 'Cleanup before rollback test' },
          });
          assert.equal(cRes.status, 200);
        }

        // Test transactional rollback when stock becomes insufficient mid-approval
        const run3 = await apiRequest('POST', '/swarm/run', { body: { incident_id: 1 } });
        assert.equal(run3.status, 200);
        state.rollbackTestRunId = run3.json.data.run_id;
        const proposedLine = run3.json.data.dispatch_proposal.proposed_dispatches[0];

        const directDb = new Database(TEMP_DB_PATH);
        try {
          directDb
            .prepare('UPDATE resources SET quantity_available = 0 WHERE depot_id = ? AND resource_type = ?')
            .run(proposedLine.depot_id, proposedLine.resource_type);
        } finally {
          directDb.close();
        }

        const countDispatchesBeforeRollback = (await apiRequest('GET', '/dispatches')).json.count;
        const rollbackAttempt = await apiRequest('POST', `/swarm/${state.rollbackTestRunId}/approve`, {
          token: state.adminToken,
          body: { confirm: true },
        });
        assert.equal(rollbackAttempt.status, 409);
        const countDispatchesAfterRollback = (await apiRequest('GET', '/dispatches')).json.count;
        assert.equal(countDispatchesAfterRollback, countDispatchesBeforeRollback);
      }),

      // 11. Inventory Transactions & Audit Logs Verification
      recordTest('GET /api/inventory/transactions', 'Validates query params and verifies transaction math & persistence', async () => {
        const badQuery = await apiRequest('GET', '/inventory/transactions?limit=0');
        assert.equal(badQuery.status, 400);

        const res = await apiRequest('GET', '/inventory/transactions?limit=50');
        assert.equal(res.status, 200);
        assert.ok(res.json.count >= state.dispatches.length);
        for (const tx of res.json.data) {
          assert.equal(tx.balance_after, tx.balance_before + tx.change_amount);
          assert.ok(tx.balance_after >= 0);
        }
      }),

      recordTest('GET /api/audit-logs', 'Validates query params and verifies complete workflow audit trail', async () => {
        const badQuery = await apiRequest('GET', '/audit-logs?limit=0');
        assert.equal(badQuery.status, 400);

        const res = await apiRequest('GET', '/audit-logs?limit=100');
        assert.equal(res.status, 200);
        const actions = new Set(res.json.data.map((a) => a.action));
        assert.ok(actions.has('PROPOSAL_REJECTED'));
        assert.ok(actions.has('PROPOSAL_APPROVED_AND_EXECUTED'));
        assert.ok(actions.has('VEHICLE_DEPARTED'));
        assert.ok(actions.has('SIMULATED_MOVEMENT_STEP'));
        assert.ok(actions.has('DISPATCH_DELIVERED'));
        assert.ok(actions.has('DISPATCH_CANCELLED'));

        const filtered = await apiRequest('GET', '/audit-logs?entity_type=dispatch&limit=20');
        assert.equal(filtered.status, 200);
        assert.ok(filtered.json.data.every((a) => a.entity_type === 'dispatch'));
      }),

      // 11B. Safety Validation Failure Scenario: Zero Stock -> Rejected Safety Gate -> Blocks Approval (422)
      recordTest('POST /api/swarm/:runId/approve', 'Blocks approval (422) when depot stock is exhausted and Safety Agent rejects proposal', async () => {
        const directDb = new Database(TEMP_DB_PATH);
        try {
          directDb.prepare('UPDATE resources SET quantity_available = 0').run();
        } finally {
          directDb.close();
        }

        const zeroStockRun = await apiRequest('POST', '/swarm/run', { body: { incident_id: 1 } });
        assert.equal(zeroStockRun.status, 200);
        assert.equal(zeroStockRun.json.data.safety_validation.validation_status, 'Rejected');
        assert.equal(zeroStockRun.json.data.safety_validation.ready_for_human_approval, false);

        const blockedApprove = await apiRequest('POST', `/swarm/${zeroStockRun.json.data.run_id}/approve`, {
          token: state.adminToken,
          body: { confirm: true },
        });
        assert.equal(blockedApprove.status, 422);
      }),

      recordTest('POST /api/swarm/run', 'Aborts dependent Agents 2-6 (Skipped) and returns 502 when Agent 1 prerequisite fails', async () => {
        const noRegionsInc = await apiRequest('POST', '/incidents', {
          body: {
            title: 'Simulated Prerequisite Failure Incident',
            disaster_type: 'Flood',
            description: 'Incident intentionally created without regions to verify orchestrator abort propagation.',
            severity: 'High',
            regions: [],
          },
        });
        assert.equal(noRegionsInc.status, 201);

        const failedRun = await apiRequest('POST', '/swarm/run', {
          body: { incident_id: noRegionsInc.json.data.id },
        });
        assert.equal(failedRun.status, 502);
        assert.equal(failedRun.json.success, false);
        assert.equal(failedRun.json.data.status, 'Failed');
        assert.equal(failedRun.json.data.agent_executions.length, 6);
        assert.equal(failedRun.json.data.agent_executions[0].status, 'Failed');
        assert.ok(failedRun.json.data.agent_executions.slice(1).every((a) => a.status === 'Skipped'));

        const approveFailed = await apiRequest('POST', `/swarm/${failedRun.json.data.run_id}/approve`, {
          token: state.adminToken,
          body: { confirm: true },
        });
        assert.equal(approveFailed.status, 409);
      }),

      // 12. Restore clean demo baseline in controlled database and verify SQLite state
      recordTest('POST /api/demo/reset', 'Final baseline restore returns controlled DB to pristine seeded state', async () => {
        const res = await apiRequest('POST', '/demo/reset', { token: state.adminToken });
        assert.equal(res.status, 200);
        assert.equal(res.json.data.totals.incidents, 1);
        assert.equal(res.json.data.totals.affected_regions, 3);
        assert.equal(res.json.data.totals.depots, 3);
        assert.equal(res.json.data.totals.vehicles, 4);

        const dispatchesAfterReset = await apiRequest('GET', '/dispatches');
        assert.equal(dispatchesAfterReset.json.count, 0);
      }),
    ];

    for (const check of checks) {
      testedEndpoints.add(check.endpointKey);
      const started = Date.now();
      try {
        await check.fn();
        results.push({
          endpoint: check.endpointKey,
          test: check.name,
          status: 'PASSED',
          durationMs: Date.now() - started,
        });
      } catch (err) {
        results.push({
          endpoint: check.endpointKey,
          test: check.name,
          status: 'FAILED',
          durationMs: Date.now() - started,
          error: err.message,
        });
      }
    }

    const passed = results.filter((r) => r.status === 'PASSED').length;
    const failed = results.filter((r) => r.status === 'FAILED').length;
    const untested = REGISTERED_ENDPOINTS.filter((ep) => !testedEndpoints.has(ep));

    const summary = {
      totalRegisteredEndpoints: REGISTERED_ENDPOINTS.length,
      totalEndpointsTested: testedEndpoints.size,
      untestedEndpoints: untested,
      totalChecks: results.length,
      passedChecks: passed,
      failedChecks: failed,
      sampleSwarmSummary: state.sampleSwarmSummary,
      results,
    };

    console.log(JSON.stringify(summary, null, 2));

    if (failed > 0 || untested.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    try {
      spawn('taskkill', ['/pid', String(backendProc.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // ignore cleanup error
    }
    await wait(500);
    try {
      fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

main().catch((err) => {
  console.error('Fatal verification harness error:', err.message);
  process.exit(1);
});
