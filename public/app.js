const byId = id => document.getElementById(id);
const ui = Object.fromEntries([
  'connection', 'account-summary', 'add-account', 'account-search', 'account-list', 'refresh', 'sync-status',
  'global-note', 'selected-avatar', 'selected-name', 'selected-status',
  'job-form', 'prompt', 'job-hint', 'relogin', 'send',
  'history-scope', 'history-summary', 'history-rows', 'empty-history',
  'account-dialog', 'account-form', 'account-label', 'account-help', 'account-error', 'account-submit',
  'job-dialog', 'job-detail',
].map(id => [id, byId(id)]));

const dateFormat = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const syncTimeFormat = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const jobStatuses = {
  running: 'Đang chạy',
  done: 'Hoàn tất',
  failed: 'Có lỗi',
  interrupted: 'Chưa rõ kết quả',
};
const drafts = new Map();
const jobErrors = new Map();
let state = { mode: '', accounts: [], jobs: [], signIn: { status: 'idle' }, bridgeError: '' };
let selectedId = '';
let detailId = '';
let rosterKey = '';
let historyKey = '';
let sending = false;
let signingIn = false;
let refreshing = false;
let connectionError = '';
let lastSyncAttempt = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(path, body) {
  const response = await fetch(path, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Không kết nối được với máy chủ.');
  return payload;
}

const currentAccount = () => state.accounts.find(account => account.id === selectedId);

function accountStatus(account) {
  if (!account) return { text: 'Chưa kết nối', tone: 'offline' };
  if (account.checking) return { text: 'Đang kiểm tra…', tone: 'busy' };
  if (account.health?.state === 'error') return { text: 'Lỗi kết nối', tone: 'offline' };
  const appRunning = state.jobs.some(job => job.accountId === account.id && job.status === 'running');
  const busy = Math.max(account.busy, Number(appRunning));
  if (busy || account.locked) {
    return { text: busy ? busy + ' việc đang chạy' : 'Đang có việc', tone: 'busy' };
  }
  if (account.status === 'signed_in') return { text: 'Sẵn sàng', tone: 'ready' };
  return { text: 'Cần đăng nhập', tone: 'offline' };
}

function initial(label) {
  const suffix = label.match(/\d+$/);
  return suffix ? suffix[0].slice(-3) : [...label.trim()].slice(0, 2).join('').toUpperCase();
}

function colorFor(account) {
  return 'tone-' + (state.accounts.indexOf(account) % 5);
}

function statusLabel(node, text, tone, base) {
  node.className = base + (tone ? ' ' + tone : '');
  const dot = element('span', undefined, 'dot');
  dot.setAttribute('aria-hidden', 'true');
  node.replaceChildren(dot, document.createTextNode(text));
}

function renderConnection() {
  const offline = connectionError || state.bridgeError;
  const mode = state.mode;
  statusLabel(ui.connection,
    offline ? 'Mất kết nối' : mode === 'demo' ? 'Chế độ mô phỏng' : mode ? 'Đã kết nối Musebridge' : 'Đang kết nối',
    offline ? 'offline' : mode, 'connection');

  const signIn = state.signIn;
  const notice = offline || (signIn.status === 'failed' && signIn.error) ||
    (signIn.status === 'pending' && (mode === 'demo' ? 'Đang mô phỏng đăng nhập…' : 'Đăng nhập trong cửa sổ Chromium trên máy chạy ứng dụng.')) ||
    (signIn.status === 'done' && (mode === 'demo' ? 'Đã thêm phiên mô phỏng.' : 'Đã đăng nhập vào Muse.'));
  ui['global-note'].hidden = !notice;
  ui['global-note'].textContent = notice || '';
  ui['global-note'].dataset.tone = offline || signIn.status === 'failed' ? 'error' : '';
  ui['add-account'].disabled = !mode || Boolean(offline) || signingIn || signIn.status === 'pending';
  ui['sync-status'].textContent = offline ? 'Chưa đồng bộ được' :
    state.syncedAt ? 'Đồng bộ lúc ' + syncTimeFormat.format(new Date(state.syncedAt)) : '';
  ui['sync-status'].title = mode === 'demo' ? 'Trạng thái tài khoản mô phỏng' : 'Số việc do Musebridge ghi nhận trên máy này';
}

function accountName(account) {
  const number = state.accounts.indexOf(account) + 1;
  return `#${String(number).padStart(2, '0')} ${account.label}`;
}

function renderAccounts() {
  const search = ui['account-search'].value.trim().toLocaleLowerCase('vi');
  const shown = state.accounts.filter(account => (accountName(account) + ' ' + account.id).toLocaleLowerCase('vi').includes(search));
  const signedIn = state.accounts.filter(account => account.status === 'signed_in').length;
  const busy = state.accounts.filter(account => accountStatus(account).tone === 'busy').length;
  ui['account-summary'].textContent = state.mode ? signedIn + '/' + state.accounts.length + ' đã đăng nhập' + (busy ? ' · ' + busy + ' đang bận' : '') : 'Đang tải…';

  const key = JSON.stringify([state.mode, selectedId, search, shown.map(account => [account.id, accountName(account), accountStatus(account).text])]);
  if (key === rosterKey) return;
  rosterKey = key;
  const rows = shown.map(account => {
    const item = element('li');
    const button = element('button', undefined, 'account-option');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(selectedId === account.id));
    button.title = account.label;
    button.addEventListener('click', () => selectAccount(account.id));
    const avatar = element('span', initial(account.label), 'avatar ' + colorFor(account));
    avatar.setAttribute('aria-hidden', 'true');
    const info = element('span');
    const status = element('span');
    const { text, tone } = accountStatus(account);
    statusLabel(status, text, tone, 'account-status');
    info.append(element('span', accountName(account), 'account-name'), status);
    button.append(avatar, info);
    item.append(button);
    return item;
  });
  if (!rows.length) {
    rows.push(element('li', search ? 'Không tìm thấy tài khoản.' : state.mode ? 'Chưa có tài khoản. Bấm + để thêm.' : 'Đang tải tài khoản…', 'account-empty'));
  }
  ui['account-list'].replaceChildren(...rows);
}

function renderComposer() {
  const account = currentAccount();
  const status = accountStatus(account);
  ui['selected-name'].textContent = account ? accountName(account) : 'Chưa chọn tài khoản';
  ui['selected-avatar'].textContent = account ? initial(account.label) : '–';
  ui['selected-avatar'].className = 'avatar banner-avatar' + (account ? ' ' + colorFor(account) : '');
  statusLabel(ui['selected-status'], status.text, status.tone, 'banner-status');
  ui.prompt.disabled = !account;
  ui.send.disabled = status.tone !== 'ready' || !ui.prompt.value.trim() || sending || Boolean(connectionError);
  ui.relogin.hidden = !account || status.tone === 'busy' || state.mode === 'demo' && status.tone !== 'offline';
  ui.relogin.disabled = signingIn || state.signIn.status === 'pending';
  const jobError = jobErrors.get(selectedId);
  const hint = jobError || (status.tone === 'busy' ? 'Bạn vẫn có thể giao việc cho tài khoản khác.' :
    !account ? 'Chọn một tài khoản ở danh sách.' :
    status.tone === 'offline' ? 'Đăng nhập để giao việc cho tài khoản này.' :
    'Mỗi yêu cầu được gửi đến tài khoản đang chọn.');
  ui['job-hint'].textContent = hint;
  ui['job-hint'].dataset.tone = jobError ? 'error' : '';
}

function jobPill(job) {
  const pill = element('span');
  statusLabel(pill, jobStatuses[job.status] || job.status, job.status, 'job-pill');
  return pill;
}

function renderHistory() {
  const all = ui['history-scope'].value === 'all';
  const jobs = all ? state.jobs : state.jobs.filter(job => job.accountId === selectedId);
  ui['history-summary'].textContent = jobs.length + ' công việc';
  ui['empty-history'].hidden = jobs.length > 0;
  const key = JSON.stringify([all, jobs.map(({ id, status }) => [id, status])]);
  if (historyKey === key) return;
  historyKey = key;
  ui['history-rows'].replaceChildren(...jobs.map(job => {
    const row = element('tr');
    const work = element('td');
    const button = element('button', job.prompt, 'history-link');
    button.type = 'button';
    button.title = job.prompt;
    button.addEventListener('click', () => {
      detailId = job.id;
      renderDetail();
      ui['job-dialog'].showModal();
    });
    work.append(button);
    if (all) work.append(element('span', job.accountLabel, 'row-account'));
    const status = element('td');
    status.append(jobPill(job));
    row.append(work, status, element('td', dateFormat.format(new Date(job.createdAt)), 'date-cell'));
    return row;
  }));
}

function renderDetail() {
  const job = state.jobs.find(item => item.id === detailId);
  if (!job) return;
  const meta = element('div', undefined, 'detail-meta');
  meta.append(element('span', job.accountLabel + ' • ' + dateFormat.format(new Date(job.createdAt)), 'muted'), jobPill(job));
  const prompt = element('section', undefined, 'detail-block');
  prompt.append(element('h3', 'Yêu cầu'), element('p', job.prompt, 'detail-text'));
  const result = element('section', undefined, 'detail-block');
  result.append(element('h3', 'Kết quả'), element('p',
    job.error || job.result || (job.status === 'running' ? 'Đang chờ Muse phản hồi…' : 'Muse không trả về nội dung văn bản.'),
    'detail-text'));
  if (job.chatId) result.append(element('p', 'Mã chat ' + job.chatId, 'detail-chat'));
  ui['job-detail'].replaceChildren(meta, prompt, result);
}

function render() {
  renderConnection();
  renderAccounts();
  renderComposer();
  renderHistory();
  if (ui['job-dialog'].open) renderDetail();
}

function selectAccount(id) {
  selectedId = id;
  ui.prompt.value = drafts.get(id) || '';
  render();
  [...ui['account-list'].querySelectorAll('button')].find(button => button.getAttribute('aria-pressed') === 'true')?.focus();
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  lastSyncAttempt = Date.now();
  ui.refresh.disabled = true;
  try {
    const next = await request('/api/state');
    const finishedSignIn = state.signIn.status === 'pending' && next.signIn.status === 'done';
    state = next;
    connectionError = '';
    const newlySignedIn = finishedSignIn && next.accounts.find(account =>
      next.signIn.accountId ? account.id === next.signIn.accountId : account.label === next.signIn.label);
    if (newlySignedIn || !currentAccount()) {
      selectedId = newlySignedIn?.id || state.accounts.find(account => account.status === 'signed_in')?.id || state.accounts[0]?.id || '';
      ui.prompt.value = drafts.get(selectedId) || '';
    }
  } catch {
    connectionError = 'Không kết nối được với máy chủ local.';
  } finally {
    ui.refresh.disabled = false;
    refreshing = false;
    render();
  }
}

ui['account-search'].addEventListener('input', renderAccounts);
ui.refresh.addEventListener('click', refresh);
ui['history-scope'].addEventListener('change', renderHistory);
ui.prompt.addEventListener('input', () => {
  if (selectedId) drafts.set(selectedId, ui.prompt.value);
  jobErrors.delete(selectedId);
  renderComposer();
});
ui.prompt.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !ui.send.disabled) {
    event.preventDefault();
    ui['job-form'].requestSubmit();
  }
});

ui['job-form'].addEventListener('submit', async event => {
  event.preventDefault();
  if (ui.send.disabled) return;
  const accountId = selectedId;
  const prompt = ui.prompt.value.trim();
  sending = true;
  jobErrors.delete(accountId);
  renderComposer();
  try {
    const job = await request('/api/jobs', { accountId, prompt });
    if (drafts.get(accountId)?.trim() === prompt) {
      drafts.delete(accountId);
      if (selectedId === accountId) ui.prompt.value = '';
    }
    state.jobs = [job, ...state.jobs.filter(item => item.id !== job.id)];
  } catch (error) {
    jobErrors.set(accountId, error.message);
  } finally {
    sending = false;
    render();
  }
});

ui['add-account'].addEventListener('click', () => {
  ui['account-form'].reset();
  ui['account-error'].hidden = true;
  const demo = state.mode === 'demo';
  ui['account-help'].textContent = demo ? 'Tài khoản mô phỏng chỉ dùng trong bản thử.' : 'Đăng nhập trong cửa sổ Chromium trên máy chạy ứng dụng.';
  ui['account-submit'].textContent = demo ? 'Thêm tài khoản mô phỏng' : 'Mở cửa sổ đăng nhập';
  ui['account-dialog'].showModal();
});

async function signIn(input, onError) {
  signingIn = true;
  render();
  try {
    state.signIn = await request('/api/accounts', input);
    if (ui['account-dialog'].open) ui['account-dialog'].close();
  } catch (error) {
    onError(error.message);
  } finally {
    signingIn = false;
    render();
    void refresh();
  }
}

ui['account-form'].addEventListener('submit', event => {
  event.preventDefault();
  if (signingIn) return;
  const button = ui['account-submit'];
  button.disabled = true;
  ui['account-error'].hidden = true;
  void signIn({ label: ui['account-label'].value.trim() }, message => {
    ui['account-error'].textContent = message;
    ui['account-error'].dataset.tone = 'error';
    ui['account-error'].hidden = false;
  }).finally(() => { button.disabled = false; });
});
ui.relogin.addEventListener('click', () => {
  const accountId = selectedId;
  jobErrors.delete(accountId);
  void signIn({ accountId }, message => { jobErrors.set(accountId, message); });
});

for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
}

void refresh();
setInterval(() => {
  if (document.hidden) return;
  const working = state.jobs.some(job => job.status === 'running') || state.signIn.status === 'pending';
  if (Date.now() - lastSyncAttempt >= (working ? 1500 : 5000)) void refresh();
}, 500);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refresh();
});
