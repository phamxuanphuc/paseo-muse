import { findBrowser } from 'bb-plugin-muse/bridge/browser.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { profileDir } from 'bb-plugin-muse/bridge/paths.mjs';
import { addAccount } from 'bb-plugin-muse/bridge/accounts.mjs';
import { launchOptions } from 'bb-plugin-muse/bridge/session.mjs';

const muse = 'https://muse.ai';
const auth = 'https://auth.meta.com';

export async function beginLogin(context, email, report, timeout = 600000) {
  const start = Date.now();
  const deadline = start + timeout;
  let opened = false;
  let fieldReadyAt = 0;
  let submitted = false;
  let requested = false;
  let manual = false;
  while (Date.now() < deadline) {
    const pages = context.pages();
    if (!pages.length) throw new Error('Cửa sổ đăng nhập đã đóng.');
    for (const page of pages.reverse()) {
      const origin = new URL(page.url()).origin;
      if (origin !== muse && origin !== auth) continue;
      if (
        origin === muse &&
        (await page
          .locator('[data-testid=hatch-nav-chat]:visible, [contenteditable="true"]:visible')
          .first()
          .isVisible())
      )
        return;
      if (manual) continue;
      if (
        await page
          .locator('input[autocomplete="one-time-code"], input[aria-label*="code" i], input[maxlength="6"]')
          .first()
          .isVisible()
      ) {
        report('verify');
        manual = true;
        break;
      }
      const button = (pattern) =>
        page
          .locator('button:visible, [role="button"]:visible, a:visible')
          .filter({ hasText: pattern })
          .first();
      const field = page
        .locator(
          'input[type=email]:visible, input[name=email]:visible, input[placeholder*="email" i]:visible, input[aria-label*="email" i]:visible, input[autocomplete~="username"]:visible',
        )
        .first();
      if (!submitted && (await field.isVisible())) {
        // Muse can replace its initial input while the app is loading.
        if (!fieldReadyAt) {
          await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
          fieldReadyAt = Date.now() + 1500;
          break;
        }
        if (Date.now() < fieldReadyAt || !(await field.isEditable())) break;
        const value = await field.inputValue({ timeout: 1500 }).catch(() => null);
        if (value === null) continue;
        if (value && value !== email) {
          manual = true;
          report('manual');
          break;
        }
        if (
          !value &&
          !(await field.fill(email, { timeout: 8000 }).then(
            () => true,
            () => false,
          ))
        )
          continue;
        await delay(1000);
        if ((await field.inputValue({ timeout: 1500 }).catch(() => null)) !== email) continue;
        const next = button(/^(Continue|Next|Send code|Tiếp tục|Tiếp theo|Gửi mã)$/i);
        if (!(await next.isVisible()) || !(await next.isEnabled())) continue;
        if ((await field.inputValue({ timeout: 1500 }).catch(() => null)) !== email) continue;
        requested = /send code|gửi mã/i.test(await next.innerText());
        submitted = true;
        try {
          await next.click({ timeout: 5000 });
        } catch {
          manual = true;
          report('manual');
          break;
        }
        report('submitted');
        break;
      }
      const enter = button(/^(Continue with Meta|Log in to Muse|Log into Muse|Log in|Sign in|Đăng nhập)$/i);
      if (!opened && !submitted && origin === muse && (await enter.isVisible())) {
        opened = true;
        await enter.click({ timeout: 5000 });
        break;
      }
      const send = button(/^(Send code|Send email code|Gửi mã)$/i);
      if (submitted && !requested && (await send.isVisible())) {
        requested = true;
        await send.click({ timeout: 5000 });
        break;
      }
    }
    if (!manual && Date.now() - start > 40000) {
      manual = true;
      report('manual');
    }
    await delay(600);
  }
  throw new Error('Hết thời gian đăng nhập. Hãy thử lại trên tài khoản đã thêm.');
}

export async function emailLogin(id, email, report) {
  const browser = findBrowser();
  if (!browser) {
    throw new Error('Không tìm thấy Chrome. Kiểm tra MUSE_BROWSER_PATH trên máy chủ.');
  }
  const options = launchOptions({ headless: false, browser });
  const accountId = id || addAccount(email).id;
  const context = await chromium.launchPersistentContext(profileDir(accountId), options).catch((error) => {
    if (/ProcessSingleton|SingletonLock|profile appears to be in use/i.test(error.message)) {
      throw new Error('Chromium đang dùng hồ sơ này. Đóng cửa sổ đăng nhập cũ rồi thử lại.');
    }
    if (/Missing X server|cannot open display/i.test(error.message)) {
      throw new Error(
        'Chromium không kết nối được với màn hình. Kiểm tra phiên đồ họa đang chạy trên máy chủ.',
      );
    }
    throw new Error('Không khởi động được Chromium. Kiểm tra MUSE_BROWSER_PATH và quyền chạy trên máy chủ.');
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(muse, { waitUntil: 'domcontentloaded' });
    await beginLogin(context, email, report);
    return accountId;
  } catch (error) {
    if (error.message.startsWith('Hết thời gian') || error.message.startsWith('Cửa sổ')) throw error;
    throw new Error('Không thể tiếp tục trên trang Muse. Mở lại Chrome từ dòng tài khoản để thử lại.');
  } finally {
    await context.close();
  }
}
