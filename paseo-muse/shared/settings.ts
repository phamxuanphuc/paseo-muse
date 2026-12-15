import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const mcpSetting = defineRpc({
  name: 'settings.mcp',
  input: z.object({ enabled: z.boolean().optional() }),
  output: z.object({ enabled: z.boolean() }),
});
