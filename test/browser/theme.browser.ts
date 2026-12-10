// 表示テーマの切り替え (src/web/public/theme.js、app.css の color-scheme) を、実サーバーと実ブラウザー (Edge か Chrome) で確かめる。
//   npm run test:browser
// 旧 DB かブラウザーがなければ、このテストは飛ばす。
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, legacyDbPath, login, startSampleApp, type SampleApp } from './harness.ts';

const legacy = legacyDbPath();
const browser: Browser | null = legacy === null ? null : await launchBrowser();
type Scheme = 'light' | 'dark';
type Mode = 'system' | Scheme;
/** app.css の --bg (ライト #f3f5f9 / ダーク #0f141b) の、計算済みの値 */
const BG: Readonly<Record<Scheme, string>> = { light: 'rgb(243, 245, 249)', dark: 'rgb(15, 20, 27)' };
const STORAGE_KEY = 'shukka-theme';

describe.skipIf(legacy === null || browser === null)('表示テーマの切り替え (実ブラウザー)', () => {
  let app: SampleApp;
  const opened: BrowserContext[] = [];

  beforeAll(async () => {
    if (legacy === null) return;
    app = await startSampleApp(legacy);
  });
  afterAll(async () => {
    await browser?.close();
    app?.stop();
  });
  afterEach(async () => {
    await Promise.all(opened.splice(0).map((context) => context.close()));
  });

  /** 保存のない新しい利用者 (localStorage は空) が、OS の配色 os で開く */
  const open = async (os: Scheme): Promise<{ context: BrowserContext; page: Page }> => {
    const context = await (browser as Browser).newContext({ viewport: { width: 1280, height: 900 }, colorScheme: os });
    opened.push(context);
    return { context, page: await context.newPage() };
  };
  const bg = (page: Page): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const attr = (page: Page): Promise<string | null> => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const stored = (page: Page): Promise<string | null> => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  const choice = (page: Page, mode: Mode) => page.locator(`[data-theme-choice=${mode}]`);
  const pick = (page: Page, mode: Mode): Promise<void> => choice(page, mode).click();
  const pressed = (page: Page): Promise<string[]> =>
    page.locator('[data-theme-choice][aria-pressed=true]').evaluateAll((els) => els.map((el) => el.getAttribute('data-theme-choice') ?? ''));
  /** 背景色で、明るいか暗いかを見る。固定 (data-theme あり) のときは、フォームの部品を決める color-scheme も合っている */
  const expectLook = async (page: Page, scheme: Scheme): Promise<void> => {
    expect(await bg(page)).toBe(BG[scheme]);
    const fixed = await attr(page);
    const used = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    expect(used).toBe(fixed === null ? 'light dark' : scheme);
  };

  it.each(['dark', 'light'] as const)('(a) 保存がなければ、OS が %s のときは、その配色 (属性なし、選択はシステム)', async (os) => {
    const { page } = await open(os);
    await page.goto(`${app.origin}/login`);
    await expectLook(page, os);
    expect(await attr(page)).toBeNull();
    expect(await pressed(page)).toEqual(['system']);
  });

  it.each([['dark', 'light'], ['light', 'dark']] as const)('(b) OS が %s でも、固定の「%s」を選ぶとそうなり、再読み込みしても、別の画面でも保つ', async (os, pickMode) => {
    const { page } = await open(os);
    await page.goto(`${app.origin}/login`);
    await pick(page, pickMode);
    await expectLook(page, pickMode);
    expect(await stored(page)).toBe(pickMode);
    expect(await pressed(page)).toEqual([pickMode]);
    await page.reload();
    await expectLook(page, pickMode);
    expect(await pressed(page)).toEqual([pickMode]);
    expect(await attr(page)).toBe(pickMode);
    await page.goto(`${app.origin}/no-such-page`);
    await expectLook(page, pickMode);
  });

  it('(c) 「システム」に戻すと OS の設定に従い、OS の設定を変えるとその場で追従する。固定のときは追従しない', async () => {
    const { page } = await open('light');
    await page.goto(`${app.origin}/login`);
    await pick(page, 'dark');
    await pick(page, 'system');
    expect(await attr(page)).toBeNull();
    expect(await stored(page)).toBeNull();
    await expectLook(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectLook(page, 'dark'); // 再読み込みなし
    await page.emulateMedia({ colorScheme: 'light' });
    await expectLook(page, 'light');
    await pick(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expectLook(page, 'dark'); // 固定は OS に従わない
    await pick(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectLook(page, 'light');
  });

  it('(d) ログイン画面にも切り替えがあり、ログイン前に選んだものが、ログイン後も残る', async () => {
    const { page } = await open('light');
    await page.goto(`${app.origin}/login`);
    expect(await page.locator('[data-theme-choice]').count()).toBe(3);
    expect(await choice(page, 'dark').isVisible()).toBe(true);
    await pick(page, 'dark');
    await login(page, app);
    await expectLook(page, 'dark');
    expect(await pressed(page)).toEqual(['dark']);
    expect(await page.locator('.bar .user-name').isVisible()).toBe(true);
    await pick(page, 'light'); // ログイン後の画面からも切り替えられる
    await page.goto(`${app.origin}/admin/settei`);
    await expectLook(page, 'light');
  });

  it.each([
    ['不正な値', 'purple'],
    ['空の値', ''],
    ['JSON ふうの値', '{"theme":"dark"}'],
  ] as const)('(e) 保存の値が %s でも壊れず、システムになる', async (_label, value) => {
    const { page } = await open('dark');
    await page.goto(`${app.origin}/login`);
    await page.evaluate(([key, v]) => localStorage.setItem(key as string, v as string), [STORAGE_KEY, value]);
    await page.reload();
    await expectLook(page, 'dark');
    expect(await attr(page)).toBeNull();
    expect(await pressed(page)).toEqual(['system']);
    await pick(page, 'light'); // 壊れた値のあとでも切り替えられる
    await expectLook(page, 'light');
  });

  it('(e) localStorage が使えない (例外) 環境でも壊れず、システムになる。その画面の中では切り替えられる', async () => {
    const { context, page } = await open('dark');
    await context.addInitScript(() => {
      const boom = (): never => { throw new DOMException('denied', 'SecurityError'); };
      Storage.prototype.getItem = boom;
      Storage.prototype.setItem = boom;
      Storage.prototype.removeItem = boom;
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${app.origin}/login`);
    await expectLook(page, 'dark');
    expect(await pressed(page)).toEqual(['system']);
    await pick(page, 'light');
    await expectLook(page, 'light');
    expect(errors).toEqual([]);
  });

  it.each(['dark', 'light'] as const)('(f) ちらつきがない。最初の描画の前 (本文を作る前) に、保存した %s が決まっている', async (mode) => {
    const { context, page } = await open(mode === 'dark' ? 'light' : 'dark');
    await page.goto(`${app.origin}/login`);
    await pick(page, mode);
    await context.addInitScript(() => {
      const seen = { setBeforeBody: false, atDomContentLoaded: null as string | null, bgAtDomContentLoaded: '' };
      (window as unknown as Record<string, unknown>)['__theme'] = seen;
      new MutationObserver(() => {
        if (document.documentElement.hasAttribute('data-theme') && document.body === null) seen.setBeforeBody = true;
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] }); // 初期化の時点では <html> がまだない
      document.addEventListener('DOMContentLoaded', () => {
        seen.atDomContentLoaded = document.documentElement.getAttribute('data-theme');
        seen.bgAtDomContentLoaded = getComputedStyle(document.body).backgroundColor;
      });
    });
    await page.reload();
    const seen = await page.evaluate(() => (window as unknown as Record<string, unknown>)['__theme']);
    expect(seen).toEqual({ setBeforeBody: true, atDomContentLoaded: mode, bgAtDomContentLoaded: BG[mode] });
  });

  it('(g) キーボードだけで切り替えられる。Tab で届き、Space と Enter で選べ、フォーカスの輪が出る', async () => {
    const { page } = await open('light');
    await page.goto(`${app.origin}/login`);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-theme-choice'))).toBe('system');
    const ring = await page.evaluate(() => {
      const style = getComputedStyle(document.activeElement as Element);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(ring).toEqual({ style: 'solid', width: '2px' });
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab'); // ライト → ダーク
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-theme-choice'))).toBe('dark');
    await page.keyboard.press('Space');
    await expectLook(page, 'dark');
    expect(await pressed(page)).toEqual(['dark']);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter'); // ライト
    await expectLook(page, 'light');
    expect(await stored(page)).toBe('light');
  });

  it('切り替えはログイン後のバーの右側 (ユーザー名の近く) にあり、ログインのフォームを送らない', async () => {
    const { page } = await open('light');
    await login(page, app);
    const box = async (selector: string) => (await page.locator(selector).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    const [sw, user, nav] = [await box('.theme-switch'), await box('.user'), await box('.bar nav')];
    expect(sw.x).toBeGreaterThan(nav.x + nav.width / 2);
    expect(sw.x + sw.width).toBeLessThanOrEqual(user.x);
    const before = page.url();
    await pick(page, 'dark');
    expect(page.url()).toBe(before);
  });
});
