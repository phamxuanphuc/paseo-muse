import { mcpSetting } from './shared/settings';
import { randomUUID } from 'node:crypto';
import { history, media, sendMessage, upload } from './shared/chat';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import { accountState, list, signIn, healthCheck } from './shared/accounts';

async function workbench(path: string, input?: unknown) {
  const port = Number(process.env.MUSE_WORKBENCH_PORT || 3001);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), path === '/api/account-tools' ? 150000 : 15000);
  try {
    const response = await fetch('http://127.0.0.1:' + port + path, {
      method: input ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Muse-Mode': 'live', 'X-Muse-Client': 'paseo' },
      body: JSON.stringify(input),
      redirect: 'error',
      signal: controller.signal as RequestInit['signal'],
    })
      .catch(() => {
        throw new Error(
          'Không kết nối được với Muse Workbench. Chạy npm start trong thư mục muse trên máy chủ.',
        );
      });
    const data = (await response.json()) as { bridgeError?: string; error?: string };
    if (!response.ok || data.bridgeError) {
      throw new Error(data.bridgeError || data.error || 'Muse Workbench chưa sẵn sàng.');
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export default function contribute(server: PluginServerContext) {
  server.handle(mcpSetting, async (input) =>
    mcpSetting.output.parse(
      await workbench('/api/settings/mcp', input.enabled === undefined ? undefined : input),
    ),
  );
  server.handle(media, async ({ accountId, jobId, index, offset }) => {
    const params = new URLSearchParams({ accountId, jobId, index: String(index), offset: String(offset) });
    return media.output.parse(await workbench('/api/chat/media?' + params));
  });
  server.handle(history, async ({ accountId }) =>
    history.output.parse(await workbench('/api/chat?accountId=' + encodeURIComponent(accountId))),
  );
  type Pending = {
    accountId: string;
    name: string;
    size: number;
    chunks: Buffer[];
    received: number;
    expires: number;
  };
  const pending = new Map<string, Pending>();
  const cleanup = setInterval(() => {
    for (const [id, file] of pending) if (file.expires < Date.now()) pending.delete(id);
  }, 30000);
  cleanup.unref?.();
  server.handle(upload, async ({ id, accountId, name, size, offset, data }) => {
    const key = id ?? randomUUID();
    if (!id) {
      const allocated = Array.from(pending.values()).reduce((sum, item) => sum + item.size, 0);
      if (offset || pending.size >= 100 || allocated + size > 120 * 1024 * 1024)
        throw new Error('Không thể nhận thêm tệp lúc này.');
      pending.set(key, { accountId, name, size, chunks: [], received: 0, expires: Date.now() + 300000 });
    }
    const file = pending.get(key);
    const chunk = Buffer.from(data, 'base64');
    if (
      !file ||
      file.accountId !== accountId ||
      file.name !== name ||
      file.size !== size ||
      offset !== file.received ||
      !chunk.length ||
      offset + chunk.length > size
    )
      throw new Error('Tệp không đầy đủ. Hãy gửi lại.');
    file.chunks.push(chunk);
    file.received += chunk.length;
    file.expires = Date.now() + 300000;
    return { id: key, next: file.received };
  });
  server.handle(sendMessage, async ({ uploads = [], ...input }) => {
    let total = 0;
    const files = uploads.map((id) => {
      const file = pending.get(id);
      if (!file || file.accountId !== input.accountId || file.received !== file.size)
        throw new Error('Tệp chưa tải xong hoặc đã hết hạn.');
      total += file.size;
      if (total > 30 * 1024 * 1024) throw new Error('Tổng dung lượng vượt 30 MB.');
      return { name: file.name, data: Buffer.concat(file.chunks).toString('base64') };
    });
    for (const id of uploads) pending.delete(id);
    return sendMessage.output.parse(await workbench('/api/chat', { ...input, files }));
  });
  type HealthRun = { runId: string; pending: boolean; error?: string };
  const runs = new Map<string, HealthRun>();
  let active: HealthRun | undefined;
  server.handle(healthCheck, async ({ runId }) => {
    if (runId !== undefined) {
      const run = runs.get(runId);
      if (!run) throw new Error('Lượt kiểm tra đã hết hạn. Hãy kiểm tra lại.');
      return { ...run };
    }
    if (active) return { ...active };
    const run: HealthRun = { runId: randomUUID(), pending: true };
    active = run;
    runs.set(run.runId, run);
    void workbench('/api/account-tools', { action: 'health_check', input: {} })
      .then((data) => {
        if (!('results' in data) || !Array.isArray(data.results))
          throw new Error('Workbench trả về kết quả kiểm tra không hợp lệ.');
      })
      .catch((error: unknown) => {
        run.error = error instanceof Error ? error.message : 'Không kiểm tra được kết nối.';
      })
      .finally(() => {
        run.pending = false;
        active = undefined;
        setTimeout(() => runs.delete(run.runId), 60000).unref();
      });
    return { ...run };
  });
  server.handle(list, async () => accountState.parse(await workbench('/api/state?jobs=omit')));
  server.handle(signIn, async (input) => signIn.output.parse(await workbench('/api/accounts', input)));
  return () => {
    clearInterval(cleanup);
    pending.clear();
  };
}
