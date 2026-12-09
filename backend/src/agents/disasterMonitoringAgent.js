import { z } from 'zod';
import { getDatabase } from '../db/database.js';
import { analyzeDisaster } from '../services/geminiClient.js';
import { parseJsonField } from '../utils/jsonHelper.js';
import { geminiDisasterAnalysisOutputSchema } from '../validators/serviceValidators.js';
import { executeAgent } from './baseAgent.js';

export const AGENT_NAME = 'Disaster Monitoring Agent';

const inputSchema = z.object({
  incident_id: z.number().int().positive(),
});

const outputSchema = z.object({
  incident: z.object({
    id: z.number().int().positive(),
    title: z.string(),
    disaster_type: z.string(),
    severity: z.string(),
    status: z.string(),
  }),
  regions_count: z.number().int().nonnegative(),
  total_affected_population: z.number().int().nonnegative(),
  ai_analysis: geminiDisasterAnalysisOutputSchema,
  ai_meta: z.object({
    model: z.string(),
    execution_time_ms: z.number().nonnegative(),
    usage: z.any().nullable(),
    is_ai_estimate: z.literal(true),
  }),
  verified_records_modified: z.literal(false),
});

/**
 * Agent 1: Reads incident & regional data from SQLite and invokes Gemini
 * for structured disaster analysis without modifying verified records.
 */
export async function runDisasterMonitoringAgent({ runId, incidentId, services = {} }) {
  const analyzeFn = services.analyzeDisaster || analyzeDisaster;

  return executeAgent({
    agentName: AGENT_NAME,
    runId,
    task: `Analyze incident #${incidentId} with Gemini AI`,
    input: { incident_id: incidentId },
    inputSchema,
    outputSchema,
    handler: async ({ incident_id }) => {
      const db = getDatabase();
      const incident = db
        .prepare(
          `SELECT id, title, disaster_type, description, severity, status, created_at
           FROM incidents WHERE id = ?`
        )
        .get(incident_id);

      if (!incident) {
        const err = new Error(`Incident #${incident_id} not found`);
        err.statusCode = 404;
        throw err;
      }

      const regions = db
        .prepare(
          `SELECT id, region_name, latitude, longitude, affected_population,
                  urgency_score, vulnerability_score, required_supplies, status
           FROM affected_regions WHERE incident_id = ? ORDER BY id ASC`
        )
        .all(incident_id)
        .map((r) => ({
          ...r,
          required_supplies: parseJsonField(r.required_supplies, []),
        }));

      if (regions.length === 0) {
        const err = new Error(
          `Incident #${incident_id} has no affected_regions recorded to analyze`
        );
        err.statusCode = 400;
        throw err;
      }

      const totalAffected = regions.reduce((sum, r) => sum + r.affected_population, 0);
      const primaryRegion = regions[0];
      const regionSummary = regions
        .map(
          (r) =>
            `${r.region_name} (${r.affected_population} affected, urgency ${r.urgency_score}/100)`
        )
        .join('; ');

      const geminiResult = await analyzeFn({
        title: incident.title,
        description: incident.description,
        disaster_type: incident.disaster_type,
        affected_population: totalAffected,
        location: {
          region_name: primaryRegion.region_name,
          latitude: primaryRegion.latitude,
          longitude: primaryRegion.longitude,
        },
        incident_info: `Verified severity: ${incident.severity}. Affected zones: ${regionSummary}`,
      });

      return {
        status: 'Success',
        inputSummary: {
          incident_id: incident.id,
          title: incident.title,
          disaster_type: incident.disaster_type,
          regions_count: regions.length,
          total_affected_population: totalAffected,
        },
        output: {
          incident: {
            id: incident.id,
            title: incident.title,
            disaster_type: incident.disaster_type,
            severity: incident.severity,
            status: incident.status,
          },
          regions_count: regions.length,
          total_affected_population: totalAffected,
          ai_analysis: geminiResult.analysis,
          ai_meta: {
            model: geminiResult.meta.model,
            execution_time_ms: geminiResult.meta.execution_time_ms,
            usage: geminiResult.meta.usage ?? null,
            is_ai_estimate: true,
          },
          verified_records_modified: false,
        },
      };
    },
  });
}
