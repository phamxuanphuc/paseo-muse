import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const accountId = z.string().min(1);
const part = z.object({
  kind: z.enum(['option', 'link', 'action', 'image', 'video']),
  id: z.string(),
  label: z.string(),
  url: z.string().startsWith('https://').optional(),
  mime: z.string().optional(),
});
export type Part = z.infer<typeof part>;

export const media = defineRpc({
  name: 'chat.media',
  input: z.object({
    accountId,
    jobId: z.string(),
    index: z.number().int().nonnegative(),
    offset: z.number().int().nonnegative(),
  }),
  output: z.object({ data: z.string(), next: z.number(), total: z.number() }),
});

export const upload = defineRpc({
  name: 'chat.upload',
  input: z.object({
    accountId,
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(255),
    size: z
      .number()
      .int()
      .positive()
      .max(10 * 1024 * 1024),
    offset: z.number().int().nonnegative(),
    data: z
      .string()
      .min(1)
      .max(256 * 1024),
  }),
  output: z.object({ id: z.string(), next: z.number() }),
});

const target = z.object({ id: z.string().min(1), role: z.enum(['user', 'muse']) });
const quote = target.extend({ excerpt: z.string() });
export type Quote = z.infer<typeof quote>;

const turn = z.object({
  replyTo: quote.optional(),
  id: z.string(),
  prompt: z.string(),
  status: z.enum(['running', 'done', 'failed', 'interrupted']),
  result: z.string().nullish(),
  fileNames: z.array(z.string()).optional(),
  parts: z.array(part).optional(),
  error: z.string().nullish(),
});

export const history = defineRpc({
  name: 'chat.history',
  input: z.object({ accountId }),
  output: z.array(turn),
});

export const sendMessage = defineRpc({
  name: 'chat.send',
  input: z.object({
    accountId,
    prompt: z.string().trim().min(1).max(8000),
    newChat: z.boolean(),
    replyTo: target.optional(),
    uploads: z.array(z.string().uuid()).max(10).optional(),
  }),
  output: turn,
});
