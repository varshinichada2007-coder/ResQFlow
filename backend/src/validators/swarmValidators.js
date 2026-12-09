import { z } from 'zod';

export const runSwarmSchema = z.object({
  incident_id: z.coerce.number().int().positive('incident_id must be a positive integer'),
});

export const runIdParamsSchema = z.object({
  runId: z.string().trim().min(3, 'Invalid runId').max(120),
});

export const swarmRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
