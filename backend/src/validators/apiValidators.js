import { z } from 'zod';

export const regionInputSchema = z.object({
  region_name: z.string().trim().min(2).max(160),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  affected_population: z.coerce.number().int().min(0),
  urgency_score: z.coerce.number().int().min(0).max(100).default(70),
  vulnerability_score: z.coerce.number().int().min(0).max(100).default(60),
  required_supplies: z
    .array(
      z.union([
        z.string().trim().min(1),
        z.object({
          resource_type: z.string().trim().min(1),
          quantity: z.coerce.number().int().positive(),
          unit: z.string().trim().min(1),
        }),
      ])
    )
    .default([]),
  status: z
    .enum(['Active', 'Awaiting Supply', 'In Relief', 'Stabilized'])
    .default('Active'),
});

export const createIncidentSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
  disaster_type: z.string().trim().min(2, 'Disaster type is required').max(80),
  description: z.string().trim().min(5, 'Description must be at least 5 characters').max(2000),
  severity: z.enum(['Critical', 'High', 'Moderate', 'Low']),
  status: z
    .enum(['Active', 'Monitoring', 'Contained', 'Resolved'])
    .default('Active'),
  regions: z.array(regionInputSchema).optional().default([]),
});

export const agentLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  agent_name: z.string().trim().min(1).optional(),
});

export const allocationRequestSchema = z.object({
  incident_id: z.coerce.number().int().positive(),
  region_id: z.coerce.number().int().positive(),
  depot_id: z.coerce.number().int().positive(),
  vehicle_id: z.coerce.number().int().positive(),
  resource_type: z.string().trim().min(1),
  quantity: z.coerce.number().int().positive('Allocation quantity must be greater than zero'),
  unit_weight_kg: z.coerce.number().positive().optional(),
});
