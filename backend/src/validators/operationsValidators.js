import { z } from 'zod';

export const loginSchema = z.object({
  username: z.string().trim().min(2, 'Username is required').max(64),
  password: z.string().min(4, 'Password is required').max(128),
});

export const approveSwarmProposalSchema = z.object({
  confirm: z.literal(true, {
    errorMap: () => ({ message: 'Explicit human confirmation (confirm: true) is required' }),
  }),
  notes: z.string().trim().max(500).optional().default(''),
});

export const rejectSwarmProposalSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason must be at least 3 characters').max(500),
});

export const dispatchStatusUpdateSchema = z.object({
  status: z.enum(['In Transit', 'Delivered', 'Cancelled']),
  notes: z.string().trim().max(500).optional().default(''),
});

export const simulateMovementSchema = z.object({
  step_pct: z.coerce.number().int().min(5).max(100).default(25),
});

export const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  entity_type: z.string().trim().min(1).optional(),
});
