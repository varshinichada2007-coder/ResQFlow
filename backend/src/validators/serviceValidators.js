import { z } from 'zod';

export const analyzeDisasterRequestSchema = z.object({
  title: z.string().trim().min(2, 'Disaster title is required').max(200),
  description: z.string().trim().min(5, 'Disaster description is required').max(4000),
  disaster_type: z.string().trim().min(2).max(100).optional().default('Unknown'),
  affected_population: z.coerce.number().int().min(0).default(0),
  location: z.union([
    z.string().trim().min(1).max(250),
    z.object({
      region_name: z.string().trim().min(1).max(200),
      latitude: z.coerce.number().min(-90).max(90).optional(),
      longitude: z.coerce.number().min(-180).max(180).optional(),
    }),
  ]),
  incident_info: z.string().trim().max(2000).optional().default(''),
});

export const geminiDisasterAnalysisOutputSchema = z.object({
  identified_disaster_type: z.string().min(2),
  suggested_severity: z.enum(['Critical', 'High', 'Moderate', 'Low']),
  estimated_urgency: z.number().int().min(0).max(100),
  required_supplies: z
    .array(
      z.object({
        resource_type: z.string().min(1),
        estimated_quantity: z.number().int().nonnegative(),
        unit: z.string().min(1),
        rationale: z.string().min(1),
      })
    )
    .min(1),
  priority_level: z.enum([
    'P1 - Immediate',
    'P2 - Urgent',
    'P3 - Elevated',
    'P4 - Standard',
  ]),
  explanation: z.string().min(10),
  confidence_indicator: z.object({
    score: z.number().min(0).max(1),
    label: z.enum(['High', 'Medium', 'Low']),
    is_ai_estimate: z.literal(true).default(true),
    disclaimer: z
      .string()
      .default(
        'AI-generated estimate for decision support only. Verify with ground telemetry before dispatch.'
      ),
  }),
});

const coordinatePointSchema = z.object({
  latitude: z.coerce.number().finite().min(-90).max(90),
  longitude: z.coerce.number().finite().min(-180).max(180),
});

export const osrmRouteRequestSchema = z
  .object({
    depot_id: z.coerce.number().int().positive().optional(),
    region_id: z.coerce.number().int().positive().optional(),
    origin: coordinatePointSchema.optional(),
    destination: coordinatePointSchema.optional(),
    save_to_db: z.boolean().optional().default(true),
  })
  .refine(
    (data) =>
      (data.depot_id && data.region_id) || (data.origin && data.destination),
    {
      message:
        'Provide either both depot_id and region_id, or both origin and destination coordinates',
    }
  );

export const osrmMatrixRequestSchema = z
  .object({
    locations: z.array(coordinatePointSchema).min(2).max(25).optional(),
    depot_ids: z.array(z.coerce.number().int().positive()).min(1).max(12).optional(),
    region_ids: z.array(z.coerce.number().int().positive()).min(1).max(12).optional(),
  })
  .refine(
    (data) =>
      (data.locations && data.locations.length >= 2) ||
      ((data.depot_ids?.length || 0) + (data.region_ids?.length || 0) >= 2),
    {
      message:
        'Provide at least 2 locations via locations[] or combined depot_ids[] and region_ids[]',
    }
  );
