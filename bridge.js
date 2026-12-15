import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { existsSync, globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const exec = promisify(execFile);
const localBridge = fileURLToPath(import.meta.resolve('bb-plugin-muse/bin/musebridge.mjs'));

// Use the newest local build so existing profiles aren't opened with an older Chromium.
function configureBrowser() {
  if (
    process.platform !== 'linux' ||
    process.env.MUSE_BROWSER_PATH?.trim() ||
    process.env.MUSEBRIDGE_BIN ||
    !existsSync(localBridge)
  )
    return;
  if (['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].some((path) => existsSync(path))) return;
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'ms-playwright');
  const builds = globSync('chromium-*/chrome-linux*/chrome', { cwd: cache })
    .filter((path) => /^chromium-\d+\//.test(path))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  if (builds.length) process.env.MUSE_BROWSER_PATH = join(cache, builds[0]);
}

class BridgeError extends Error {
  constructor(message, status = 502, uncertain = false) {
    super(message);
    this.status = status;
    this.uncertain = uncertain;
  }
}

async function run(args, timeout = 10000) {
  const custom = process.env.MUSEBRIDGE_BIN;
  const useCheckout = !custom && existsSync(localBridge);
  const executable = custom || (useCheckout ? process.execPath : 'musebridge');
  const argv = useCheckout ? [localBridge, ...args] : args;
  const env = { ...process.env };
  delete env.MUSE_BRIDGE_FAKE;

  try {
    const { stdout } = await exec(executable, argv, { env, timeout, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    const stderr = error.stderr ?? '';
    if (error.code === 'ENOENT') {
      throw new BridgeError('Chưa tìm thấy Musebridge. Xem hướng dẫn cài đặt trong README.', 503);
    }
    if (
      /no (?:chrome|chromium|supported browser)|browser executable|missing x server|display/i.test(stderr)
    ) {
      throw new BridgeError(
        'Không mở được Chromium trên máy chạy app. Kiểm tra MUSE_BROWSER_PATH và màn hình đăng nhập.',
      );
    }
    if (/not signed in|signed out|timed out waiting for.*sign.in/i.test(stderr)) {
      throw new BridgeError('Phiên Muse chưa sẵn sàng. Đăng nhập lại vào tài khoản này.');
    }
    if (/all .*slots|\bbusy\b/i.test(stderr)) {
      throw new BridgeError('Tài khoản đang bận. Thử lại khi việc trước đã xong.', 409);
    }
    if (error.killed || /timed?\s*out|timeout/i.test(stderr)) {
      throw new BridgeError(
        'Đã hết thời gian chờ. Kiểm tra cuộc chat trên Muse trước khi giao lại.',
        504,
        true,
      );
    }
    throw new BridgeError(
      'Musebridge gặp lỗi. Kiểm tra phiên đăng nhập hoặc kết nối với Muse.',
      502,
      args[0] === 'send',
    );
  }
}

function parseOutput(output, uncertain = false) {
  try {
    return JSON.parse(output);
  } catch {
    throw new BridgeError('Musebridge trả về dữ liệu không đọc được.', 502, uncertain);
  }
}

export function createBridge(demo) {
  if (!demo) configureBrowser();
  if (demo) {
    const accounts = Array.from({ length: 10 }, (_, index) => {
      const number = String(index + 1).padStart(2, '0');
      return {
        id: 'muse-' + number,
        label: 'Muse ' + number,
        status: index >= 8 ? 'signed_out' : 'signed_in',
        busy: 0,
      };
    });
    return {
      list: async () => accounts,
      check: async (id) => accounts.find((a) => a.id === id)?.status,
      signIn: async ({ id, label }) => {
        await delay(600);
        if (id) {
          accounts.find((account) => account.id === id).status = 'signed_in';
        } else {
          accounts.push({ id: 'demo-' + (accounts.length + 1), label, status: 'signed_in', busy: 0 });
        }
      },
      send: async (id, prompt, chatId) => {
        await delay(1100);
        return {
          chatId: chatId || 'demo-' + id + '-' + Date.now(),
          text: 'Muse đã nhận việc trong chế độ mô phỏng.\n\nYêu cầu bạn gửi:\n' + prompt,
        };
      },
    };
  }

  return {
    check: async (id) => {
      const result = await run(['accounts', 'check', id], 30000);
      const row = result.split(/\r?\n/).find((line) => line.startsWith(id + '\t'));
      const status = row?.split('\t')[1];
      return ['signed_in', 'signed_out'].includes(status) ? status : 'error';
    },
    list: async () => {
      const accounts = parseOutput(await run(['accounts', 'list', '--json']));
      if (!Array.isArray(accounts))
        throw new BridgeError('Musebridge trả về danh sách tài khoản không hợp lệ.');
      return accounts
        .filter((account) => account && typeof account.id === 'string')
        .map(({ id, label, status, busy, locked }) => ({
          id,
          label: typeof label === 'string' ? label : id,
          status,
          busy: Number(busy) || 0,
          locked: Boolean(locked),
        }));
    },
    signIn: async ({ id, label, email, report }) => {
      if (email) {
        if (process.env.MUSEBRIDGE_BIN || !existsSync(localBridge)) {
          throw new BridgeError('Đăng nhập bằng email cần bản Musebridge đi kèm Workbench.');
        }
        const { emailLogin } = await import('./email-login.js');
        id = await emailLogin(id, email, report);
        report('finishing');
      }
      await run(id ? ['accounts', 'login', id] : ['accounts', 'add', label], 660000);
    },
    send: async (id, prompt, chatId, paths = []) => {
      // Musebridge scans its arguments for known flags, then trims the remaining prompt.
      const text = prompt.startsWith('--') ? prompt + '\n' : prompt;
      const output = await run(
        [
          'send',
          '--account',
          id,
          ...(chatId ? ['--chat', chatId] : []),
          ...paths.flatMap((path) => ['--attach', path]),
          '--timeout',
          '600',
          '--json',
          text,
        ],
        620000,
      );
      const result = parseOutput(output, true);
      if (typeof result?.text !== 'string' || typeof result?.chatId !== 'string') {
        throw new BridgeError('Musebridge đã phản hồi nhưng thiếu kết quả hoặc mã chat.', 502, true);
      }
      return result;
    },
  };
}
