import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('MCP preference survives a restart without disabling the plugin', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'muse-setting-'));
  const plugin = {'X-Muse-Mode':'live', 'X-Muse-Client':'paseo','Content-Type':'application/json'};
  let child;
  async function start() {
    child = spawn(process.execPath, ['server.js'], {env:{...process.env, PORT:'0', MUSE_DATA_DIR:dir}});
    const [line] = await once(child.stdout, 'data');
    return String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  }
  async function stop() {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
  try {
    const url = await start();
    const setting = url + '/api/settings/mcp';
    assert.equal((await fetch(setting, {headers:plugin})).status,200);
    assert.equal((await fetch(setting, {headers:plugin,method:'POST',body:'{"enabled":false}'})).status,200);
    await stop();
    const next = await start();
    assert.equal((await fetch(next+'/api/mcp/ready',{headers:{'X-Muse-Mode':'live'}})).status,403);
    assert.deepEqual(await (await fetch(next+'/api/settings/mcp',{headers:plugin})).json(), {enabled:false});
    assert.equal((await fetch(next+'/api/jobs',{headers:plugin})).status,200);
  } finally {
    if (child?.exitCode === null && !child.signalCode) await stop();
    await rm(dir,{recursive:true,force:true});
  }
});
