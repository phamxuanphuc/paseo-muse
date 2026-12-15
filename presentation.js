const maxBytes = 32 * 1024 * 1024;
const clean = (text) => (typeof text === 'string' ? text.trim() : '');
function link(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
}

function collect(items) {
  const parts = [];
  const seen = new Set();
  function add(part) {
    const key = part.path || part.url || part.kind + part.label;
    if (!seen.has(key) && parts.length < 32) {
      seen.add(key);
      parts.push(part);
    }
  }
  for (const widget of items) {
    if (!widget || typeof widget !== 'object') continue;
    const data = widget.data ?? {};
    const id = clean(widget.widget_id || widget.id);
    const choices = data.options ?? data.actions ?? widget.actions;
    if (Array.isArray(choices)) {
      for (const option of choices) {
        const label = clean(option?.label ?? option?.text ?? option?.title ?? option);
        const url = link(option?.url ?? option?.href);
        if (label && url) add({ kind: 'link', label, url, id });
        else if (label && (widget.kind === 'option' || option?.type === 'reply')) {
          add({ kind: 'option', label, id });
        } else if (label) add({ kind: 'action', label, id });
      }
    }
    if (['action', 'tool_call', 'tool', 'link'].includes(widget.kind)) {
      const label = clean(data.title || data.label || widget.display_text || data.name);
      const url = link(data.url || widget.url);
      if (label) add({ kind: url ? 'link' : 'action', label, url, id });
    }
    for (const kind of ['image', 'video']) {
      const files = data[kind + 's'] ?? widget[kind + 's'];
      const fallback = widget[kind + '_path'] || data[kind + '_url'] || widget[kind + '_url'];
      const list =
        Array.isArray(files) && files.length
          ? files
          : fallback
            ? [fallback]
            : widget.kind === kind
              ? [data]
              : [];
      for (const file of list) {
        const raw = clean(file?.url || file?.path || file?.src || file);
        if (!raw) continue;
        const url = link(raw);
        const path = raw.replace(/^sandbox:\/\//, '').replace(/^\/+/, '');
        if (!url && (!/^[\w./-]+$/.test(path) || path.split('/').includes('..'))) continue;
        const mime = clean(file.mime || file.mime_type) || (kind === 'video' ? 'video/mp4' : 'image/webp');
        if (!/^(image\/(png|jpeg|gif|webp|avif)|video\/(mp4|webm|ogg))$/.test(mime) || !mime.startsWith(kind))
          continue;
        add({ kind, id, label: clean(file.label || file.title), mime, ...(url ? { url } : { path }) });
      }
    }
    if (id && !parts.some((p) => p.id === id) && clean(widget.fallback_text)) {
      add({ kind: 'action', label: clean(widget.fallback_text), id });
    }
  }
  return parts;
}

// Presentation events can have a different message ID from the assistant text.
export function presentations(history, turns) {
  const groups = [];
  for (const event of history?.result?.chat_events ?? history?.chat_events ?? []) {
    const p = event.payload ?? {};
    if (event.event_name === 'message.user')
      groups.push({ prompt: clean(event.display_text || p.content), answers: [], items: [] });
    const group = groups.at(-1);
    if (!group || p.role === 'user' || (p.visibility && p.visibility !== 'public')) continue;
    if (event.event_name === 'message.assistant') {
      group.answers.push({
        id: event.message_id ?? p.message_id,
        text: clean(event.display_text ?? p.content),
      });
      if (Array.isArray(p.widgets)) group.items.push(...p.widgets);
      group.items.push(p);
    } else if (event.event_name === 'delta.presentation') group.items.push(p);
  }
  const byJob = new Map();
  for (const turn of turns) {
    const matches = groups.filter((g) =>
      g.answers.some((a) =>
        turn.messageId
          ? a.id === turn.messageId
          : a.text === clean(turn.result) && g.prompt === clean(turn.prompt),
      ),
    );
    if (matches.length === 1) byJob.set(turn.id, collect(matches[0].items));
  }
  return byJob;
}

async function withMuse(accountId, fn) {
  const { createMuseClient } = await import('bb-plugin-muse/bridge/protocol/api.mjs');
  const client = await createMuseClient({ accountId });
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

const cache = new Map();
const messages = new Map();
export function rememberMessage(jobId, messageId) {
  if (messages.size >= 500) messages.delete(messages.keys().next().value);
  if (messageId) messages.set(jobId, messageId);
}

export function enrich(turns, accountId) {
  const done = turns.filter((t) => t.status === 'done' && t.chatId);
  const last = done.at(-1);
  if (!last) return turns;
  let entry = cache.get(accountId);
  if (!entry || entry.id !== last.id || entry.expires < Date.now()) {
    if (cache.size >= 50) cache.delete(cache.keys().next().value);
    entry = { id: last.id, parts: new Map(), expires: Date.now() + 900000 };
    cache.set(accountId, entry);
    const matching = done
      .filter((t) => t.chatId === last.chatId)
      .map((t) => ({ ...t, messageId: t.messageId ?? messages.get(t.id) }));
    withMuse(accountId, (c) => c.historyRaw(last.chatId))
      .then((history) => {
        entry.parts = presentations(history, matching);
      })
      .catch(() => {
        entry.expires = Date.now() + 60000;
      });
  }
  return turns.map((t) => ({ ...t, parts: entry.parts.get(t.id)?.map(({ path, ...part }) => part) }));
}

const downloads = new Map();
export async function mediaChunk(accountId, jobId, index, offset) {
  const part = cache.get(accountId)?.parts.get(jobId)?.[index];
  if (!part?.path || !Number.isSafeInteger(offset) || offset < 0) return;
  // Concurrent images and video chunks must share the same download per attachment.
  let download = downloads.get(part);
  if (!download) {
    if (offset !== 0 || downloads.size >= 8) return;
    download = withMuse(accountId, async (c) => Buffer.from(await c.fetchMedia(part.path)));
    downloads.set(part, download);
    setTimeout(() => {
      if (downloads.get(part) === download) downloads.delete(part);
    }, 120000).unref();
  }
  let bytes;
  try {
    bytes = await download;
  } catch {
    downloads.delete(part);
    throw new Error('Muse media unavailable');
  }
  if (offset + 192 * 1024 >= bytes.length || bytes.length > maxBytes) downloads.delete(part);
  if (bytes.length > maxBytes || offset >= bytes.length) return;
  const chunk = bytes.subarray(offset, offset + 192 * 1024);
  return { data: chunk.toString('base64'), next: offset + chunk.length, total: bytes.length };
}

// Resolve one specific job independently of the account's currently open Paseo thread.
export async function jobParts(job, index, connect = withMuse) {
  return connect(job.accountId, async (client) => {
    const history = await client.historyRaw(job.chatId);
    const parts = presentations(history, [job]).get(job.id);
    if (!parts)
      throw Object.assign(new Error('Không xác định được lượt trả lời trong lịch sử Muse.'), { status: 404 });
    if (index === undefined) return { parts: parts.map(({ path, ...part }, index) => ({ index, ...part })) };
    const part = parts[index];
    if (!Number.isSafeInteger(index) || !['image', 'video'].includes(part?.kind)) {
      throw Object.assign(new Error('Chỉ số này không phải ảnh hoặc video.'), { status: 400 });
    }
    if (part.url) return { url: part.url, kind: part.kind, mime: part.mime };
    const bytes = Buffer.from(await client.fetchMedia(part.path));
    if (!bytes.length || bytes.length > maxBytes)
      throw Object.assign(new Error('Tệp trống hoặc lớn hơn 32 MB.'), { status: 413 });
    return { kind: part.kind, mime: part.mime, data: bytes.toString('base64') };
  });
}
