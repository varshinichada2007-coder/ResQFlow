import { z } from 'zod';
import { getDatabase } from '../db/database.js';
import { executeAgent } from './baseAgent.js';

export const AGENT_NAME = 'Priority Decision Agent';

const SEVERITY_SCORES = {
  Critical: 100,
  High: 75,
  Moderate: 50,
  Low: 25,
};

const DEFAULT_WEIGHTS = {
  urgency: 0.4,
  population: 0.25,
  vulnerability: 0.2,
  severity: 0.15,
};

const inputSchema = z.object({
  incident_id: z.number().int().positive(),
  ai_suggested_severity: z.enum(['Critical', 'High', 'Moderate', 'Low']).optional(),
});

const outputSchema = z.object({
  scoring_weights: z.object({
    urgency: z.number(),
    population: z.number(),
    vulnerability: z.number(),
    severity: z.number(),
  }),
  ranked_regions: z.array(
    z.object({
      rank: z.number().int().positive(),
      region_id: z.number().int().positive(),
      region_name: z.string(),
      latitude: z.number(),
      longitude: z.number(),
      affected_population: z.number().int().nonnegative(),
      urgency_score: z.number().int().min(0).max(100),
      vulnerability_score: z.number().int().min(0).max(100),
      priority_score: z.number().min(0).max(100),
      priority_tier: z.enum(['P1 - Critical', 'P2 - High', 'P3 - Moderate', 'P4 - Standard']),
      explanation: z.string(),
    })
  ),
});

/**
 * Agent 3: Deterministic, transparent multi-factor priority scoring and ranking
 * across all affected regions for an incident.
 */
export async function runPriorityDecisionAgent({
  runId,
  incidentId,
  aiSuggestedSeverity,
  weights = DEFAULT_WEIGHTS,
}) {
  return executeAgent({
    agentName: AGENT_NAME,
    runId,
    task: `Compute deterministic priority ranking for incident #${incidentId}`,
    input: {
      incident_id: incidentId,
      ...(aiSuggestedSeverity ? { ai_suggested_severity: aiSuggestedSeverity } : {}),
    },
    inputSchema,
    outputSchema,
    handler: async ({ incident_id }) => {
      const db = getDatabase();
      const incident = db
        .prepare('SELECT id, severity FROM incidents WHERE id = ?')
        .get(incident_id);

      if (!incident) {
        const err = new Error(`Incident #${incident_id} not found`);
        err.statusCode = 404;
        throw err;
      }

      const regions = db
        .prepare(
          `SELECT id, region_name, latitude, longitude, affected_population,
                  urgency_score, vulnerability_score, status
           FROM affected_regions
           WHERE incident_id = ?
           ORDER BY id ASC`
        )
        .all(incident_id);

      if (regions.length === 0) {
        const err = new Error(`No affected regions found for incident #${incident_id}`);
        err.statusCode = 400;
        throw err;
      }

      const maxPop = Math.max(...regions.map((r) => r.affected_population), 1);
      const verifiedSeverityScore = SEVERITY_SCORES[incident.severity] ?? 50;

      const scored = regions.map((region) => {
        const popNormalized = Math.round((region.affected_population / maxPop) * 100);
        const rawScore =
          region.urgency_score * weights.urgency +
          popNormalized * weights.population +
          region.vulnerability_score * weights.vulnerability +
          verifiedSeverityScore * weights.severity;

        const priorityScore = Number(Math.min(100, Math.max(0, rawScore)).toFixed(2));
        const priorityTier =
          priorityScore >= 85
            ? 'P1 - Critical'
            : priorityScore >= 70
            ? 'P2 - High'
            : priorityScore >= 50
            ? 'P3 - Moderate'
            : 'P4 - Standard';

        const explanation =
          `Score ${priorityScore}/100 = urgency(${region.urgency_score}*${weights.urgency}) + ` +
          `population(${region.affected_population} => ${popNormalized}/100*${weights.population}) + ` +
          `vulnerability(${region.vulnerability_score}*${weights.vulnerability}) + ` +
          `verified_severity(${incident.severity}=${verifiedSeverityScore}*${weights.severity}).`;

        return {
          region_id: region.id,
          region_name: region.region_name,
          latitude: region.latitude,
          longitude: region.longitude,
          affected_population: region.affected_population,
          urgency_score: region.urgency_score,
          vulnerability_score: region.vulnerability_score,
          priority_score: priorityScore,
          priority_tier: priorityTier,
          explanation,
        };
      });

      scored.sort(
        (a, b) =>
          b.priority_score - a.priority_score ||
          b.affected_population - a.affected_population ||
          a.region_id - b.region_id
      );

      const rankedRegions = scored.map((item, idx) => ({
        rank: idx + 1,
        ...item,
      }));

      return {
        status: 'Success',
        inputSummary: {
          incident_id,
          verified_severity: incident.severity,
          regions_evaluated: regions.length,
        },
        output: {
          scoring_weights: weights,
          ranked_regions: rankedRegions,
        },
      };
    },
  });
}
