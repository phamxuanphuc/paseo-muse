import { accountTools } from './account-tools.js';
import { validateFiles, withFiles } from './attachments.js';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { enrich, mediaChunk, rememberMessage, jobParts } from './presentation.js';
import { createBridge } from './bridge.js';

const demo = process.argv.includes('--demo');
const port = Number(process.env.PORT || (demo ? 3000 : 3001));
const dataDirectory = resolve(process.env.MUSE_DATA_DIR || fileURLToPath(new URL('./data', import.meta.url)));
const bridge = createBridge(demo);
const activeJobs = new Set();
let signIn = { status: 'idle' };
let database;
let tools;
function occupied(a) {
  return (
    activeJobs.has(a.id) ||
    (signIn.status === 'pending' && (signIn.accountId === a.id || signIn.label === a.label))
  );
}

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
]);

function initializeDatabase() {
  if (!demo) mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(demo ? ':memory:' : join(dataDirectory, 'jobs.sqlite'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS preferences (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
    INSERT OR IGNORE INTO preferences VALUES ('mcp',1);
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      accountId TEXT NOT NULL,
      accountLabel TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      result TEXT,
      error TEXT,
      chatId TEXT,
      createdAt TEXT NOT NULL,
      finishedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS chat_replies (
      jobId TEXT PRIMARY KEY REFERENCES jobs(id),
      sourceId TEXT NOT NULL REFERENCES jobs(id),
      role TEXT NOT NULL, excerpt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_files (
      jobId TEXT PRIMARY KEY REFERENCES jobs(id), names TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS job_messages (
      jobId TEXT PRIMARY KEY REFERENCES jobs(id), messageId TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_turns (
      jobId TEXT PRIMARY KEY REFERENCES jobs(id),
      accountId TEXT NOT NULL,
      thread TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_account ON chat_turns(accountId);
    CREATE INDEX IF NOT EXISTS jobs_created ON jobs(createdAt DESC);
  `);

  if (demo) {
    const examples = [
      [
        'muse-01',
        'Muse 01',
        'Tóm tắt ghi chú cuộc họp tuần này',
        'Ba việc đã thống nhất\n1. Chốt phạm vi bản thử nghiệm.\n2. Tổng hợp phản hồi của nhóm.\n3. Gửi bản cập nhật trước thứ Sáu.',
      ],
      [
        'muse-01',
        'Muse 01',
        'Lên dàn ý báo cáo tiến độ tháng 12',
        'Dàn ý gồm tiến độ theo mục tiêu, phần việc đang vướng và kế hoạch tháng tới.',
      ],
      [
        'muse-02',
        'Muse 02',
        'Soạn danh sách câu hỏi cho buổi phỏng vấn',
        'Bắt đầu với câu hỏi mở, sau đó hỏi về ví dụ cụ thể và cách ứng viên đánh giá kết quả.',
      ],
    ];
    const insert = db.prepare('INSERT INTO jobs VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)');
    for (const [index, [id, label, prompt, result]] of examples.entries()) {
      const now = Date.now();
      insert.run(
        'sample-' + index,
        id,
        label,
        prompt,
        'done',
        result,
        'sample-chat-' + index,
        new Date(now - (index + 1) * 3600000).toISOString(),
        new Date(now - (index + 1) * 3600000 + 2000).toISOString(),
      );
    }
  } else {
    db.prepare(
      "UPDATE jobs SET status = 'interrupted', error = ?, finishedAt = ? WHERE status = 'running'",
    ).run(
      'Máy chủ đã khởi động lại. Kiểm tra Muse để biết yêu cầu đã được xử lý chưa.',
      new Date().toISOString(),
    );
  }
  return db;
}

function json(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function requestError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function readJson(request, limit = 64000) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw requestError(415, 'Yêu cầu phải ở định dạng JSON.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limit) throw requestError(413, 'Yêu cầu quá dài.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw requestError(400, 'Yêu cầu JSON không hợp lệ.');
  }
}

async function snapshot(includeJobs) {
  try {
    const accounts = (await bridge.list()).map((account) => ({
      ...account,
      busy: Math.max(account.busy, Number(activeJobs.has(account.id))),
    }));
    return {
      mode: demo ? 'demo' : 'live',
      accounts: tools.decorate(accounts),
      jobs: includeJobs ? recentJobs() : undefined,
      signIn,
      bridgeError: '',
      syncedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      mode: 'live',
      accounts: [],
      jobs: includeJobs ? recentJobs() : undefined,
      signIn,
      bridgeError: error.message,
    };
  }
}

function recentJobs() {
  return database.prepare('SELECT * FROM jobs ORDER BY createdAt DESC, rowid DESC LIMIT 200').all();
}

function chatHistory(accountId) {
  return database
    .prepare(
      `
    SELECT j.id, j.prompt, j.status, j.result, j.error, j.chatId, t.thread, m.messageId, f.names, r.sourceId, r.role, r.excerpt
    FROM chat_turns t JOIN jobs j ON j.id = t.jobId LEFT JOIN job_files f ON f.jobId = j.id
    LEFT JOIN job_messages m ON m.jobId = j.id
    LEFT JOIN chat_replies r ON r.jobId = j.id
    WHERE t.accountId = ? AND j.accountId = t.accountId AND t.thread = (
      SELECT thread FROM chat_turns WHERE accountId = ? ORDER BY rowid DESC LIMIT 1
    ) ORDER BY t.rowid DESC LIMIT 30
  `,
    )
    .all(accountId, accountId)
    .reverse()
    .map(({ names, sourceId, role, excerpt, ...turn }) => ({
      ...turn,
      ...(names && { fileNames: JSON.parse(names) }),
      ...(sourceId && { replyTo: { id: sourceId, role, excerpt } }),
    }));
}

async function startJob(input, route) {
  const chat = route === '/api/chat';
  const auto = route === '/api/jobs/auto';
  let { accountId, prompt } = input ?? {};
  const files = validateFiles(input?.files);
  let chatId;
  if (route === '/api/jobs/continue') {
    const parent = database
      .prepare('SELECT accountId, chatId, status FROM jobs WHERE id = ?')
      .get(input?.jobId ?? '');
    if (parent?.status !== 'done' || !parent.chatId)
      throw requestError(409, 'Cần mã việc đã hoàn thành có cuộc trò chuyện.');
    if (accountId && accountId !== parent.accountId)
      throw requestError(409, 'Sai tài khoản của cuộc trò chuyện.');
    accountId = parent.accountId;
    chatId = parent.chatId;
  }
  if (auto) {
    if (
      input.allowedAccountIds !== undefined &&
      (!Array.isArray(input.allowedAccountIds) ||
        !input.allowedAccountIds.every((id) => typeof id === 'string'))
    )
      throw requestError(400, 'Danh sách tài khoản không hợp lệ.');
    if (accountId != null) throw requestError(400, 'Dùng submit_job khi đã chọn tài khoản.');
    accountId = 'auto';
  }
  const text = typeof prompt === 'string' ? prompt.trim() : '';
  if (typeof accountId !== 'string' || !accountId || !text || text.length > 8000 || text.includes('\0')) {
    throw requestError(400, 'Chọn tài khoản và nhập yêu cầu từ 1 đến 8.000 ký tự.');
  }
  const accounts = await bridge.list();
  const signingIn = (a) =>
    signIn.status === 'pending' && (signIn.accountId === a.id || signIn.label === a.label);
  const account = auto
    ? accounts.find(
        (a) =>
          tools.available(a.id) &&
          a.status === 'signed_in' &&
          !a.busy &&
          !a.locked &&
          !activeJobs.has(a.id) &&
          !signingIn(a) &&
          (!input.allowedAccountIds || input.allowedAccountIds.includes(a.id)),
      )
    : accounts.find((item) => item.id === accountId);
  if (auto && !account) throw requestError(409, 'Không có tài khoản rảnh trong nhóm đã chọn. Chưa gửi việc.');
  if (!account) throw requestError(404, 'Không tìm thấy tài khoản Muse đã chọn.');
  if (tools.checking.has(account.id)) throw requestError(409, 'Đang kiểm tra kết nối.');
  if (signingIn(account)) {
    throw requestError(409, 'Tài khoản đang đăng nhập.');
  }
  if (account.status !== 'signed_in') throw requestError(409, 'Hãy đăng nhập vào tài khoản này trước.');
  if (account.busy || account.locked || activeJobs.has(account.id))
    throw requestError(409, 'Tài khoản này đang có việc.');
  const previous = chat && input.newChat !== true ? chatHistory(account.id) : [];
  let replyTo;
  let outgoing = text;
  if (input.replyTo) {
    const { id, role } = input.replyTo;
    const source = previous.find((turn) => turn.id === id);
    if (!source || !['user', 'muse'].includes(role) || (role === 'muse' && source.status !== 'done')) {
      throw requestError(409, 'Tin gốc không còn trong cuộc trò chuyện này. Hãy chọn lại tin cần trả lời.');
    }
    const body = (role === 'user' ? source.prompt : source.result || '')
      .replace(/\[\[hatch_widget:[\w.-]+\]\]/g, '')
      .trim();
    const excerpt = body.length > 2000 ? body.slice(0, 1999) + '…' : body || '[Nội dung đa phương tiện]';
    replyTo = { id, role, excerpt };
    outgoing =
      'Trả lời tin nhắn của ' +
      (role === 'user' ? 'người dùng' : 'Muse') +
      ':\n' +
      excerpt.replace(/^/gm, '> ') +
      '\n\n' +
      text;
  }
  const job = {
    id: randomUUID(),
    accountId: account.id,
    accountLabel: account.label,
    prompt: text,
    status: 'running',
    createdAt: new Date().toISOString(),
  };
  database
    .prepare(
      'INSERT INTO jobs (id, accountId, accountLabel, prompt, status, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(job.id, job.accountId, job.accountLabel, job.prompt, job.status, job.createdAt);
  if (chat) {
    if (replyTo) {
      job.replyTo = replyTo;
      database
        .prepare('INSERT INTO chat_replies VALUES (?, ?, ?, ?)')
        .run(job.id, replyTo.id, replyTo.role, replyTo.excerpt);
    }
    chatId = previous.findLast((turn) => turn.chatId)?.chatId;
    database
      .prepare('INSERT INTO chat_turns VALUES (?, ?, ?)')
      .run(job.id, account.id, previous.at(-1)?.thread ?? job.id);
  }
  if (files.length) {
    job.fileNames = files.map((f) => f.name);
    database.prepare('INSERT INTO job_files VALUES (?, ?)').run(job.id, JSON.stringify(job.fileNames));
  }
  activeJobs.add(account.id);

  void completeJob(job, chatId, files, tools.apply(account.id, outgoing));
  return job;
}

async function completeJob(job, previousChatId, files, prompt) {
  const update = database.prepare(
    'UPDATE jobs SET status = ?, result = ?, error = ?, chatId = ?, finishedAt = ? WHERE id = ?',
  );
  try {
    const { chatId, text, messageId } = await withFiles(files, (paths) =>
      bridge.send(job.accountId, prompt, previousChatId, paths),
    );
    if (typeof messageId === 'string' && messageId) {
      rememberMessage(job.id, messageId);
      database.prepare('INSERT INTO job_messages VALUES (?, ?)').run(job.id, messageId);
    }
    tools.record(job.accountId, 'signed_in');
    update.run('done', text, null, chatId, new Date().toISOString(), job.id);
  } catch (error) {
    update.run(
      error.uncertain ? 'interrupted' : 'failed',
      null,
      error.message,
      null,
      new Date().toISOString(),
      job.id,
    );
  } finally {
    activeJobs.delete(job.accountId);
  }
}

async function startSignIn(input) {
  if (signIn.status === 'pending') throw requestError(409, 'Đang mở một phiên đăng nhập.');
  const id = typeof input?.accountId === 'string' ? input.accountId : '';
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  let email;
  if (id) {
    const account = (await bridge.list()).find((account) => account.id === id);
    if (!account) throw requestError(404, 'Không tìm thấy tài khoản.');
    if (input.byEmail) email = account.label;
    if (tools.checking.has(id) || activeJobs.has(id) || account.busy || account.locked)
      throw requestError(409, 'Tài khoản này đang có việc.');
  } else if (!label || label.length > 64 || /[\u0000-\u001f]/.test(label)) {
    throw requestError(400, 'Nhập tên tài khoản từ 1 đến 64 ký tự.');
  } else if (input.byEmail) {
    email = label;
    if ((await bridge.list()).some((account) => account.label.toLowerCase() === email.toLowerCase())) {
      throw requestError(409, 'Email đã có trong danh sách. Chọn tài khoản đó để đăng nhập.');
    }
  }
  if (input.byEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw requestError(400, 'Cần địa chỉ email hợp lệ.');
  if (signIn.status === 'pending') throw requestError(409, 'Đang mở một phiên đăng nhập.');
  signIn = { status: 'pending', accountId: id, label };
  const report = (step) => {
    signIn.step = step;
  };
  void bridge.signIn({ id, label, email, report }).then(
    () => {
      if (id) tools.record(id, 'signed_in');
      signIn = { status: 'done', accountId: id, label };
    },
    (error) => {
      signIn = { status: 'failed', accountId: id, label, error: error.message };
    },
  );
  return { ...signIn };
}

const server = createServer(async (request, response) => {
  const host = request.headers.host ?? '';
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) {
    return json(response, 403, { error: 'Ứng dụng chỉ nhận yêu cầu từ địa chỉ local.' });
  }
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  const url = new URL(request.url, 'http://localhost');
  try {
    const expectedMode = request.headers['x-muse-mode'];
    if (expectedMode && expectedMode !== (demo ? 'demo' : 'live')) {
      throw requestError(409, 'Chế độ MCP và máy chủ Muse không khớp.');
    }
    const plugin = request.headers['x-muse-client'] === 'paseo';
    const mcpEnabled = () =>
      database.prepare("SELECT value FROM preferences WHERE key='mcp'").get().value === 1;
    if (url.pathname === '/api/settings/mcp') {
      if (!plugin || !expectedMode || request.headers.origin)
        throw requestError(403, 'Đổi cài đặt từ Paseo.');
      if (request.method === 'POST') {
        const input = await readJson(request);
        if (typeof input?.enabled !== 'boolean') throw requestError(400, 'Giá trị không hợp lệ.');
        database.prepare("UPDATE preferences SET value=? WHERE key='mcp'").run(Number(input.enabled));
      } else if (request.method !== 'GET') throw requestError(405, 'Phương thức không hợp lệ.');
      return json(response, 200, { enabled: mcpEnabled() });
    }
    if (expectedMode && !plugin && !mcpEnabled()) {
      throw requestError(403, 'MCP Muse đang tắt. Bật lại trong Settings → Plugins → Muse Accounts.');
    }
    if (url.pathname === '/api/mcp/ready' && expectedMode) return json(response, 200, { enabled: true });
    if (request.method === 'POST' && url.pathname === '/api/account-tools') {
      if (!expectedMode || request.headers.origin) throw requestError(403, 'Chỉ dùng qua Workbench.');
      const { action, input } = (await readJson(request, 128000)) ?? {};
      return json(response, 200, await tools.execute(action, input));
    }
    if (request.method === 'GET' && url.pathname === '/api/accounts/activity') {
      const { accounts, signIn, syncedAt, bridgeError } = await snapshot(false);
      if (bridgeError) throw requestError(503, bridgeError);
      const running = database
        .prepare(
          `
        SELECT id AS jobId, accountId, substr(prompt, 1, 240) AS preview, createdAt
        FROM jobs WHERE status = 'running' ORDER BY createdAt
      `,
        )
        .all();
      for (const job of running) {
        job.elapsedSeconds = Math.max(
          0,
          Math.floor((Date.parse(syncedAt) - Date.parse(job.createdAt)) / 1000),
        );
      }
      const rows = accounts.map((account) => {
        const jobs = running.filter((job) => job.accountId === account.id);
        const loggingIn =
          signIn.status === 'pending' && (signIn.accountId === account.id || signIn.label === account.label);
        let activity = 'idle';
        if (jobs.length) activity = 'running';
        else if (loggingIn) activity = 'signing_in';
        else if (account.busy) activity = 'busy_unknown';
        else if (account.locked) activity = 'locked';
        else if (account.checking) activity = 'checking';
        else if (account.health?.state === 'error') activity = 'connection_error';
        else if (account.status !== 'signed_in' || account.health?.state === 'signed_out')
          activity = 'needs_login';
        return { ...account, activity, jobs };
      });
      return json(response, 200, { accounts: rows, syncedAt });
    }
    if (request.method === 'GET' && url.pathname === '/api/state') {
      return json(response, 200, await snapshot(url.searchParams.get('jobs') !== 'omit'));
    }
    if (request.method === 'GET' && url.pathname === '/api/chat') {
      const accountId = url.searchParams.get('accountId');
      if (!accountId) throw requestError(400, 'Chọn tài khoản Muse.');
      const turns = chatHistory(accountId);
      return json(response, 200, demo || process.env.MUSEBRIDGE_BIN ? turns : enrich(turns, accountId));
    }
    if (request.method === 'GET' && url.pathname === '/api/chat/media') {
      const { accountId, jobId, index, offset } = Object.fromEntries(url.searchParams);
      const chunk = await mediaChunk(accountId, jobId, Number(index), Number(offset));
      if (!chunk) throw requestError(404, 'Không tải được tệp hoặc tệp vượt quá 32 MB.');
      return json(response, 200, chunk);
    }
    if (request.method === 'POST' && url.pathname === '/api/jobs/parts') {
      if (request.headers['x-muse-mode'] !== (demo ? 'demo' : 'live'))
        throw requestError(403, 'Chỉ dùng qua Workbench.');
      const { jobId, index } = (await readJson(request)) ?? {};
      if (typeof jobId !== 'string') throw requestError(400, 'Cần mã việc.');
      const job = database
        .prepare('SELECT j.*, m.messageId FROM jobs j LEFT JOIN job_messages m ON m.jobId=j.id WHERE j.id=?')
        .get(jobId);
      if (job?.status !== 'done' || !job.chatId) throw requestError(409, 'Cần mã việc đã hoàn thành.');
      if (demo && index === undefined) return json(response, 200, { parts: [] });
      if (demo || process.env.MUSEBRIDGE_BIN) throw requestError(400, 'Đọc tệp cần bản Musebridge cục bộ.');
      return json(response, 200, await jobParts(job, index));
    }
    if (request.method === 'GET' && url.pathname === '/api/jobs') {
      const id = url.searchParams.get('id');
      if (id) {
        const job = database
          .prepare(
            url.searchParams.has('summary')
              ? 'SELECT id, accountId, status, createdAt, finishedAt, error FROM jobs WHERE id = ?'
              : 'SELECT * FROM jobs WHERE id = ?',
          )
          .get(id);
        if (!job) throw requestError(404, 'Không tìm thấy công việc.');
        const files = database.prepare('SELECT names FROM job_files WHERE jobId=?').get(id);
        if (files) job.fileNames = JSON.parse(files.names);
        return json(response, 200, job);
      }
      const account = url.searchParams.get('accountId');
      const jobs = database
        .prepare(
          `
        SELECT id, accountId, accountLabel, substr(prompt, 1, 160) AS preview, status, createdAt, finishedAt
        FROM jobs WHERE (? IS NULL OR accountId = ?) ORDER BY createdAt DESC, rowid DESC LIMIT 50
      `,
        )
        .all(account, account);
      return json(response, 200, jobs);
    }
    if (
      request.method === 'POST' &&
      ['/api/jobs', '/api/jobs/auto', '/api/jobs/continue', '/api/accounts', '/api/chat'].includes(
        url.pathname,
      )
    ) {
      if (request.headers.origin && request.headers.origin !== 'http://' + host) {
        return json(response, 403, { error: 'Yêu cầu đến từ một trang khác.' });
      }
      const body = await readJson(request, url.pathname === '/api/accounts' ? 64000 : 41 * 1024 * 1024);
      const value =
        url.pathname === '/api/accounts' ? await startSignIn(body) : await startJob(body, url.pathname);
      return json(response, 202, value);
    }
    const asset = request.method === 'GET' && assets.get(url.pathname);
    if (!asset) return json(response, 404, { error: 'Không tìm thấy trang.' });
    const [file, type] = asset;
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(readFileSync(new URL('./public/' + file, import.meta.url)));
  } catch (error) {
    const known = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599;
    if (!known) console.error('Workbench request failed', request.method, url.pathname, error?.name);
    json(response, known ? error.status : 500, { error: known ? error.message : 'Máy chủ gặp lỗi.' });
  }
});

server.listen(port, '127.0.0.1', () => {
  database = initializeDatabase();
  tools = accountTools(database, bridge, occupied);
  console.log(
    'Muse Workbench ' + (demo ? '(mô phỏng) ' : '') + 'đang chạy ở http://127.0.0.1:' + server.address().port,
  );
});
