import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const loginState = z.object({
  status: z.enum(['idle', 'pending', 'done', 'failed']),
  accountId: z.string().optional(),
  label: z.string().optional(),
  error: z.string().optional(),
  step: z.enum(['submitted', 'manual', 'verify', 'finishing']).optional(),
});

export const accountState = z.object({
  mode: z.literal('live'),
  accounts: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      status: z.string(),
      busy: z.number(),
      locked: z.boolean().optional(),
      health: z.object({ state: z.string(), checkedAt: z.string() }).optional(),
      checking: z.boolean().optional(),
      skills: z.array(z.string()).optional(),
    }),
  ),
  signIn: loginState,
  syncedAt: z.string(),
});

export const list = defineRpc({
  name: 'accounts.list',
  input: z.object({}),
  output: accountState,
});

export const signIn = defineRpc({
  name: 'accounts.login',
  input: z.union([
    z.strictObject({ label: z.string().trim().min(1).max(64), byEmail: z.boolean().optional() }),
    z.strictObject({ accountId: z.string().min(1), byEmail: z.boolean().optional() }),
  ]),
  output: loginState,
});

export const healthCheck = defineRpc({
  name: 'accounts.health',
  input: z.object({ runId: z.string().optional() }),
  output: z.object({ runId: z.string(), pending: z.boolean(), error: z.string().optional() }),
});
