import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const maxFile = 10 * 1024 * 1024;
export const maxTotal = 30 * 1024 * 1024;
export function validateFiles(files = []) {
  const invalid = (message) => {
    throw Object.assign(new Error(message), { status: 400 });
  };
  if (!Array.isArray(files) || files.length > 10) invalid('Tối đa 10 tệp mỗi lần gửi.');
  let total = 0;
  return files.map((file) => {
    const { name, data } = file ?? {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      /[\/\\\x00-\x1f]/.test(name) ||
      name === '.' ||
      name === '..' ||
      Buffer.byteLength(name) > 255
    )
      invalid('Tên tệp không hợp lệ.');
    if (typeof data !== 'string' || !data || data.length > Math.ceil(maxFile / 3) * 4)
      invalid('Tệp trống hoặc vượt 10 MB.');
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.length > maxFile || bytes.toString('base64') !== data)
      invalid('Dữ liệu tệp không hợp lệ hoặc vượt 10 MB.');
    total += bytes.length;
    if (total > maxTotal) invalid('Tổng dung lượng vượt 30 MB.');
    return { name, bytes };
  });
}

export async function withFiles(files, send) {
  if (!files.length) return send([]);
  const dir = await mkdtemp(join(tmpdir(), 'muse-files-'));
  try {
    const paths = [];
    for (const [i, file] of files.entries()) {
      const folder = join(dir, String(i));
      await mkdir(folder);
      const path = join(folder, file.name);
      await writeFile(path, file.bytes, { mode: 0o600, flag: 'wx' });
      paths.push(path);
    }
    return await send(paths);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
