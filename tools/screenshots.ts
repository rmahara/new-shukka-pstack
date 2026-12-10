// 全画面のスクリーンショットを撮る (見た目の確認用。画像はリポジトリに入れない)。
//   npm run screenshots -- <画像を置くフォルダ> [旧 DB のファイル] [--dark] [--theme=light|dark]
// --dark は、ブラウザー (OS) の配色を暗い方 (prefers-color-scheme: dark) にして撮る (テーマは既定のシステム)。
// --theme=light|dark は、画面のテーマ切り替えをその値に固定して撮る (OS の配色とは別。localStorage に入れる)。
// 旧 DB (既定 ../legacy-shukka/publish/shukka.db) は読むだけ。一時フォルダに移した DB の写しで実サーバーを起動し、
// ブラウザー (この PC の Edge か Chrome。ダウンロードはしない) でログインして、代表的な状態を 1280px と 1024px の幅で撮る。
// 一時の DB とログインのパスワードは、終わると消える (パスワードは都度乱数で、どこにも書かない)。
import { serve } from '@hono/node-server';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { openExistingDb } from '../src/db/connection.ts';
import { createUser } from '../src/usecase/auth.ts';
import { createApp } from '../src/web/app.ts';

const WIDTHS = [1280, 1024] as const;
const HEIGHT = 800;
const DEFAULT_LEGACY = '../legacy-shukka/publish/shukka.db';
const CHANNELS = ['msedge', 'chrome'] as const;
/** 実績・動荷重が多い日 (一覧が長い) */
const BUSY = '2026-12-04';
const EMPTY_DAY = '2026-12-20';

/** 撮るときのブラウザーの配色 (--dark で暗い方) */
let colorScheme: 'light' | 'dark' = 'light';
/** 画面のテーマの固定 (null はシステム)。保存先の名前は src/web/public/theme.js と同じ */
let fixedTheme: 'light' | 'dark' | null = null;
const THEME_KEY = 'shukka-theme';

async function newContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: WIDTHS[0], height: HEIGHT }, colorScheme });
  if (fixedTheme !== null) await context.addInitScript(([key, value]) => localStorage.setItem(key as string, value as string), [THEME_KEY, fixedTheme]);
  return context;
}

type Shooter = (name: string) => Promise<void>;

async function launch(): Promise<Browser> {
  const errors: string[] = [];
  for (const channel of CHANNELS) {
    try {
      return await chromium.launch({ channel });
    } catch (error) {
      errors.push(`${channel}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    }
  }
  throw new Error(`Edge も Chrome も起動できませんでした。\n${errors.join('\n')}`);
}

/** 通し番号。撮る順に並ぶように、利用者を替えても続ける */
let shotNumber = 0;

function makeShooter(outDir: string, getPage: () => Page): Shooter {
  return async (name) => {
    shotNumber += 1;
    const page = getPage();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.screenshot({ path: path.join(outDir, `${String(shotNumber).padStart(2, '0')}-${name}-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: WIDTHS[0], height: HEIGHT });
  };
}

async function login(page: Page, origin: string, loginId: string, password: string): Promise<void> {
  await page.goto(`${origin}/login`);
  await page.fill('input[name=login_id]', loginId);
  await page.fill('input[name=password]', password);
  await Promise.all([page.waitForURL((url) => url.pathname !== '/login'), page.click('button[type=submit]')]);
}

const submit = (page: Page, selector = 'form.form button[type=submit]'): Promise<unknown> => Promise.all([page.waitForLoadState('load'), page.locator(selector).last().click()]);
const firstRowLink = (page: Page): Promise<void> => page.locator('table tbody tr td a').first().click();

async function loginScreens(origin: string, shoot: Shooter, page: Page): Promise<void> {
  await page.goto(`${origin}/login`);
  await shoot('login');
  await page.fill('input[name=login_id]', 'nobody');
  await page.fill('input[name=password]', 'wrong-password');
  await submit(page);
  await shoot('login-failed');
}

async function masterScreens(origin: string, shoot: Shooter, page: Page, context: BrowserContext): Promise<void> {
  await page.goto(`${origin}/`);
  await shoot('menu');
  await page.goto(`${origin}/no-such-page`);
  await shoot('not-found');

  await page.goto(`${origin}/master/keiyaku`);
  await shoot('keiyaku-new');
  await submit(page); // 空のまま登録 → 入力の誤り
  await shoot('keiyaku-error');
  await page.goto(`${origin}/master/keiyaku`);
  await firstRowLink(page);
  await shoot('keiyaku-edit');
  // 409: 別のタブが先に更新する
  const other = await context.newPage();
  await other.goto(page.url());
  await other.fill('input[name=genba_mei]', '別の人が先に直した現場名');
  await submit(other);
  await other.close();
  await page.fill('input[name=sekosha_mei]', '自分が直した施工者名');
  await submit(page);
  await shoot('keiyaku-conflict');

  await page.goto(`${origin}/master/haigo`);
  await shoot('haigo-new');
  await firstRowLink(page);
  await shoot('haigo-edit');
  await page.fill('input[name=yoseki_warimashi]', '');
  await submit(page, 'button[name=action][value=toroku]');
  await shoot('haigo-error');

  await page.goto(`${origin}/master/bin`);
  await shoot('bin-list');
  await firstRowLink(page);
  await shoot('bin-edit');

  await page.goto(`${origin}/admin/settei`);
  await shoot('settei');
  await page.fill('input[name=kaisha_mei]', '保存の確認用');
  await submit(page);
  await shoot('settei-saved');
}

async function shukkaScreens(origin: string, shoot: Shooter, page: Page): Promise<void> {
  await page.goto(`${origin}/shukka/yotei?bi=2026-12-01`);
  await shoot('yotei-new');
  await firstRowLink(page);
  await shoot('yotei-edit');
  await page.goto(`${origin}/shukka/yotei?bi=${EMPTY_DAY}`);
  await shoot('yotei-empty');
  await submit(page);
  await shoot('yotei-error');

  await page.goto(`${origin}/shukka/jisseki?bi=${BUSY}`);
  await shoot('jisseki-list');
  await page.locator('select[name=yotei]').selectOption({ index: 1 });
  await page.click('form.bi-form:has(select) button');
  await page.waitForLoadState('load');
  await shoot('jisseki-new');
  await submit(page);
  await shoot('jisseki-error');
  await page.goto(`${origin}/shukka/jisseki?bi=${BUSY}`);
  await firstRowLink(page);
  await shoot('jisseki-edit');
  await page.goto(`${origin}/shukka/jisseki?bi=${EMPTY_DAY}`);
  await shoot('jisseki-empty');

  await page.goto(`${origin}/shukka/dokaju?bi=${BUSY}`);
  await shoot('dokaju-list');
  await page.locator('select[name=denpyo]').selectOption({ index: 1 });
  await page.click('form.bi-form:has(select) button');
  await page.waitForLoadState('load');
  await shoot('dokaju-new');
  await submit(page);
  await shoot('dokaju-error');
  await page.goto(`${origin}/shukka/dokaju?bi=${BUSY}`);
  await firstRowLink(page);
  await shoot('dokaju-edit');
  await page.goto(`${origin}/shukka/dokaju?bi=${EMPTY_DAY}`);
  await shoot('dokaju-empty');
}

async function reportScreens(origin: string, shoot: Shooter, page: Page): Promise<void> {
  await page.goto(`${origin}/report/tanniryo`);
  await shoot('report-joken');
  await page.fill('input[name=bi_from]', 'xxxx');
  await submit(page);
  await shoot('report-joken-error');
  await page.goto(`${origin}/report/tanniryo`);
  await submit(page);
  await page.waitForTimeout(1500); // iframe の PDF の表示を待つ
  await shoot('report-preview');
  await page.goto(`${origin}/shukka/jisseki?bi=${BUSY}`);
  await page.locator('table tbody tr td a', { hasText: '納入書' }).first().click();
  await page.waitForTimeout(1500);
  await shoot('nonyusho-preview');
}

async function generalUserScreens(browser: Browser, origin: string, outDir: string, password: string): Promise<void> {
  const context = await newContext(browser);
  const page = await context.newPage();
  const shoot = makeShooter(outDir, () => page);
  await login(page, origin, 'ippan1', password);
  await page.goto(`${origin}/master/bin`);
  await shoot('ippan-bin');
  await page.goto(`${origin}/admin/settei`);
  await shoot('ippan-settei');
  await page.request.post(`${origin}/master/bin`, { form: {}, headers: { Origin: origin } }).then(async (res) => {
    await page.setContent(await res.text()); // 403 の画面の見た目 (CSS は読み込まれないので、リンクを足して撮る)
    await page.addStyleTag({ url: `${origin}/app.css` });
    await shoot('ippan-forbidden');
  });
  await context.close();
}

async function main(args: readonly string[]): Promise<number> {
  colorScheme = args.includes('--dark') ? 'dark' : 'light';
  const themeArg = args.find((a) => a.startsWith('--theme='))?.slice('--theme='.length);
  fixedTheme = themeArg === 'light' || themeArg === 'dark' ? themeArg : null;
  const [outArg, legacyArg, ...rest] = args.filter((a) => a !== '--dark' && !a.startsWith('--theme='));
  if (outArg === undefined || rest.length > 0) {
    process.stderr.write('使い方: npm run screenshots -- <画像を置くフォルダ> [旧 DB のファイル] [--dark] [--theme=light|dark]\n');
    return 2;
  }
  const legacy = path.resolve(legacyArg ?? DEFAULT_LEGACY);
  if (!existsSync(legacy)) {
    process.stderr.write(`旧 DB がありません: ${legacy}\n`);
    return 2;
  }
  const outDir = path.resolve(outArg);
  mkdirSync(outDir, { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), 'shukka-shots-'));
  const dbFile = path.join(work, 'shots.db');
  execFileSync(process.execPath, [path.resolve('tools/migrate-legacy.ts'), legacy, dbFile], { stdio: 'ignore' });
  const db = openExistingDb(dbFile);
  const password = randomBytes(15).toString('base64url');
  for (const [loginId, role, shimei] of [['admin1', 'kanri', '管理者 太郎'], ['ippan1', 'ippan', '一般 花子']] as const) {
    const created = await createUser(db, { loginId, shimei, role, password });
    if (!created.ok) throw new Error(`利用者を作れませんでした: ${loginId}`);
  }
  const server = serve({ fetch: createApp({ db, sessionSecret: randomBytes(32).toString('hex') }).fetch, port: 0, hostname: '127.0.0.1' });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`;
  const browser = await launch();
  try {
    const context = await newContext(browser);
    const page = await context.newPage();
    page.on('dialog', (dialog) => void dialog.accept());
    const shoot = makeShooter(outDir, () => page);
    await loginScreens(origin, shoot, page);
    await login(page, origin, 'admin1', password);
    await masterScreens(origin, shoot, page, context);
    await shukkaScreens(origin, shoot, page);
    await reportScreens(origin, shoot, page);
    await context.close();
    await generalUserScreens(browser, origin, outDir, password);
  } finally {
    await browser.close();
    server.close();
    db.close();
    rmSync(work, { recursive: true, force: true });
  }
  process.stdout.write(`撮りました: ${outDir}\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
