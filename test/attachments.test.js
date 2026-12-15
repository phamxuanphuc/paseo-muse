import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { validateFiles, withFiles, maxFile } from '../attachments.js';

test('attachments preserve content and isolate duplicate filenames, including on failure', async () => {
  const files = validateFiles(
    ['abc', 'xyz'].map((text) => ({ name: 'bài.pdf', data: Buffer.from(text).toString('base64') })),
  );
  let temp;
  await assert.rejects(
    withFiles(files, async (paths) => {
      temp = paths;
      assert.deepEqual(await Promise.all(paths.map((file) => readFile(file, 'utf8'))), ['abc', 'xyz']);
      throw Error('send failed');
    }),
    /send failed/,
  );
  for (const path of temp) await assert.rejects(stat(path), { code: 'ENOENT' });
});
test('reject bad uploads', () => {
  for (const name of ['../bad', 'a/b', '..', ''])
    assert.throws(() => validateFiles([{ name, data: 'YQ==' }]));
  assert.throws(() => validateFiles([{ name: 'x', data: '***' }]));
  assert.throws(() => validateFiles([{ name: 'x', data: Buffer.alloc(maxFile + 1).toString('base64') }]));
});
