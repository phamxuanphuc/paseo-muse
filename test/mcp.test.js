import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const child = spawn(process.execPath, ['server.js', '--demo'], { env: { ...process.env, PORT: '0' } });
const clients = [];
try {
  const [line] = await once(child.stdout, 'data');
  const url = String(line).match(/http:\/\/127.0.0.1:\d+/)[0];
  const port = new URL(url).port;
  async function connect(demo, target) {
    const client = new Client({ name: 'verify', version: '1' });
    clients.push(client);
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: demo ? ['mcp.js', '--demo'] : ['mcp.js'],
        env: { MUSE_WORKBENCH_PORT: target },
      }),
    );
    assert.equal((await client.listTools()).tools.length, 17);
    return (name, args = {}) => client.callTool({ name, arguments: args });
  }
  const [a, b, bad] = await Promise.all([connect(true, port), connect(true, port), connect(false, port)]);

  assert((await bad('submit_job', { accountId: 'muse-01', prompt: 'blocked' })).isError);
  assert.equal((await a('list_accounts')).structuredContent.accounts.length, 10);
  assert((await a('submit_job', { prompt: 'no account' })).isError);
  const headers = { 'Content-Type': 'application/json', 'X-Muse-Mode': 'demo', 'X-Muse-Client': 'paseo' };
  const toggle = async (enabled) =>
    assert.deepEqual(
      await (
        await fetch(url + '/api/settings/mcp', { method: 'POST', headers, body: JSON.stringify({ enabled }) })
      ).json(),
      { enabled },
    );
  await toggle(false);
  assert((await a('list_accounts')).isError);
  assert((await b('submit_auto', { prompt: 'disabled' })).isError);
  assert.equal((await fetch(url + '/api/state?jobs=omit', { headers })).status, 200);
  await toggle(true);
  assert.equal((await b('list_accounts')).structuredContent.accounts.length, 10);
  const attachments = { attachmentPaths: [resolve('README.md')] };
  assert(
    (await a('submit_job', { accountId: 'muse-01', prompt: 'bad', attachmentPaths: ['relative.txt'] }))
      .isError,
  );
  const [x, y] = await Promise.all([
    a('submit_job', { accountId: 'muse-01', prompt: 'one', ...attachments }),
    b('submit_job', { accountId: 'muse-02', prompt: 'two' }),
  ]);
  const id = x.structuredContent.job.id;
  assert.deepEqual(x.structuredContent.job.fileNames, ['README.md']);
  assert((await b('submit_job', { accountId: 'muse-01', prompt: 'duplicate' })).isError);
  const web = await (await fetch(url + '/api/state')).json();
  assert.equal(web.accounts.filter((a) => a.busy).length, 2);
  const result = await b('get_job', { jobId: id, waitSeconds: 5 });
  assert.equal(result.structuredContent.job.status, 'done');
  assert(result.structuredContent.job.result.endsWith('one'));
  assert.equal(
    (await a('list_jobs', { accountId: 'muse-02' })).structuredContent.jobs[0].id,
    y.structuredContent.job.id,
  );
  assert((await b('get_job', { jobId: 'unknown' })).isError);
  assert.equal(
    (await a('get_job', { jobId: y.structuredContent.job.id, waitSeconds: 5 })).structuredContent.job.status,
    'done',
  );
  const auto = (prompt) => ({ prompt, ...attachments, allowedAccountIds: ['muse-01', 'muse-02'] });
  const jobs = (await Promise.all([a('submit_auto', auto('A')), b('submit_auto', auto('B'))])).map(
    (r) => r.structuredContent.job,
  );
  assert.notEqual(jobs[0].accountId, jobs[1].accountId);
  assert((await a('submit_auto', auto('overflow'))).isError);
  const jobIds = jobs.map((j) => j.id);
  const roster = (await b('account_activity')).structuredContent;
  assert.equal(roster.total, 10);
  assert.equal(roster.counts.running, 2);
  assert.equal(roster.counts.idle, 6);
  assert.equal(roster.counts.needs_login, 2);
  assert.deepEqual(new Set(roster.runningJobIds), new Set(jobIds));
  for (const job of jobs) {
    const [current] = roster.accounts.find((row) => row.id === job.accountId).jobs;
    assert.equal(current.preview, job.prompt);
    assert.equal(current.jobId, job.id);
    assert(current.elapsedSeconds >= 0);
  }
  const group = (
    await a('account_activity', { accountIds: [jobs[0].accountId, 'muse-09', 'missing'], busyOnly: true })
  ).structuredContent;
  assert.deepEqual(group.missingAccountIds, ['missing']);
  assert.equal(group.accounts.length, 1);
  assert.equal(group.accounts[0].id, jobs[0].accountId);
  const snapshot = (await a('check_progress', { jobIds })).structuredContent;
  assert.equal(snapshot.pendingJobIds.length, 2);
  assert((await b('continue_job', { jobId: jobs[0].id, prompt: 'early' })).isError);
  const done = (await b('check_progress', { jobIds, waitSeconds: 5 })).structuredContent;
  assert.equal(done.allDone, true);
  assert.deepEqual((await a('account_activity', { busyOnly: true })).structuredContent.accounts, []);
  const childJob = (await a('continue_job', { jobId: id, prompt: 'follow', ...attachments }))
    .structuredContent.job;
  const follow = (await b('get_job', { jobId: childJob.id, waitSeconds: 5 })).structuredContent.job;
  assert.deepEqual(follow.fileNames, ['README.md']);
  assert.deepEqual(jobs[0].fileNames, ['README.md']);
  assert.equal(follow.chatId, result.structuredContent.job.chatId);
  assert.equal(follow.accountId, result.structuredContent.job.accountId);
  assert.deepEqual((await a('get_job_parts', { jobId: id })).structuredContent.parts, []);
  assert((await a('get_media', { jobId: id, index: 0 })).isError);
  assert.deepEqual(
    (await a('check_progress', { jobIds: [id, 'missing'] })).structuredContent.needsAttention,
    ['missing'],
  );
  const skill = { name: 'brief', content: 'Keep it short' };
  const accountId = 'muse-01';
  assert.equal(
    (await a('install_skill_batch', { ...skill, all: true })).structuredContent.accountIds.length,
    10,
  );
  assert.equal(
    (await b('list_skills')).structuredContent.accounts.filter((a) => a.skills.includes('brief')).length,
    10,
  );
  assert((await a('install_skill_batch', { ...skill })).isError);
  assert((await b('install_skill', { accountId, ...skill, content: 'other' })).isError);
  assert(!(await a('update_skill', { accountId, ...skill, content: 'Two lines' })).isError);
  const task = (await b('submit_job', { accountId, prompt: 'hello' })).structuredContent.job;
  assert.equal(
    (await a('health_check', { accountIds: [accountId] })).structuredContent.results[0].state,
    'skipped_busy',
  );
  const answer = (await b('get_job', { jobId: task.id, waitSeconds: 5 })).structuredContent.job;
  assert.equal(answer.prompt, 'hello');
  assert.match(answer.result, /Two lines/);
  assert(!(await b('remove_skill', { accountId, name: skill.name })).isError);
  assert.equal((await a('list_account_skills', { accountId })).structuredContent.skills.length, 0);
  assert(!(await b('install_skill', { accountId, ...skill })).isError);
  assert.equal((await a('health_check')).structuredContent.results.length, 10);
  console.log(
    'PASS: MCP tools, auto, progress, follow-up, mode isolation, account selection, concurrency, web sync and results',
  );
} finally {
  await Promise.all(clients.map((c) => c.close()));
  child.kill();
}
