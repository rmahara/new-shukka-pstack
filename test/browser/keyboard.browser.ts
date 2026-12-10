// データ入力画面のキーボード操作 (src/web/public/app.js) を、実サーバーと実ブラウザー (Edge か Chrome) で確かめる。
//   npm run test:browser
// 旧 DB (既定 ../legacy-shukka/publish/shukka.db。LEGACY_SHUKKA_DB で変える。読むだけ) を一時の DB に移して使う。
// 旧 DB かブラウザーがなければ、このテストは飛ばす。
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { launchBrowser, legacyDbPath, login, startSampleApp, type SampleApp } from './harness.ts';

const legacy = legacyDbPath();
const browser: Browser | null = legacy === null ? null : await launchBrowser();
const BUSY = '2026-12-04';
/** 入力のあとに、ページが動かないことを確かめるまでの待ち (送信の通信は、これより十分に短い) */
const SETTLE_MS = 400;

describe.skipIf(legacy === null || browser === null)('キーボード操作 (実ブラウザー)', () => {
  let app: SampleApp;
  let context: BrowserContext;
  let page: Page;
  /** ページ移動の要求 (フォームの送信や、リンクの移動) */
  let navigations: string[];
  /** 出た対話 (beforeunload、confirm) */
  let dialogs: string[];

  beforeAll(async () => {
    if (legacy === null || browser === null) return;
    app = await startSampleApp(legacy);
    context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const first = await context.newPage();
    await login(first, app);
    await first.close();
  });

  afterAll(async () => {
    await context?.close();
    await browser?.close();
    app?.stop();
  });

  beforeEach(async () => {
    page = await context.newPage();
    navigations = [];
    dialogs = [];
    page.on('request', (request) => { if (request.isNavigationRequest()) navigations.push(`${request.method()} ${request.url()}`); });
    page.on('dialog', (dialog) => { dialogs.push(`${dialog.type()}`); void dialog.dismiss(); });
  });

  afterEach(async () => {
    await page.close();
  });

  const go = async (path: string): Promise<void> => {
    await page.goto(`${app.origin}${path}`);
    navigations = [];
    await page.evaluate(() => { (window as unknown as Record<string, unknown>)['alive'] = true; }); // 送信して読み直されると消える目印
  };
  const focusedId = (): Promise<string> => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id || (document.activeElement as HTMLInputElement | null)?.name || document.activeElement?.tagName || '');
  const focusedName = (): Promise<string> => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name ?? '');
  const selectedAll = (): Promise<boolean> => page.evaluate(() => {
    const el = document.activeElement as HTMLInputElement;
    return el.value.length > 0 && el.selectionStart === 0 && el.selectionEnd === el.value.length;
  });
  const stillOnPage = (): Promise<boolean> => page.evaluate(() => (window as unknown as Record<string, unknown>)['alive'] === true);
  const settle = (): Promise<void> => page.waitForTimeout(SETTLE_MS);
  const expectNoSubmit = async (): Promise<void> => {
    await settle();
    expect(navigations).toEqual([]);
    expect(await stillOnPage()).toBe(true);
  };

  /** 動荷重のバッチの更新画面 (一覧の 1 行目を開く) */
  const openDokajuEdit = async (): Promise<void> => {
    await go(`/shukka/dokaju?bi=${BUSY}`);
    await Promise.all([page.waitForLoadState('load'), page.locator('table tbody tr td a').first().click()]);
    await page.evaluate(() => { (window as unknown as Record<string, unknown>)['alive'] = true; });
    navigations = [];
  };
  const openBinEdit = async (): Promise<void> => {
    await go('/master/bin');
    await Promise.all([page.waitForLoadState('load'), page.locator('table tbody tr td a').first().click()]);
    await page.evaluate(() => { (window as unknown as Record<string, unknown>)['alive'] = true; });
    navigations = [];
  };

  describe('Enter で次の欄、Shift+Enter で前の欄 (送信しない)', () => {
    it('Enter で送信せず次の欄へ移り、移った先の文字が全選択される。Shift+Enter で戻る', async () => {
      await openDokajuEdit();
      await page.focus('#f-ruikei_batch_no');
      await page.keyboard.press('Enter');
      expect(await focusedName()).toBe('keiryo_jikoku');
      expect(await selectedAll()).toBe(true);
      await page.keyboard.press('Enter');
      expect(await focusedName()).toBe('neri_ryo');
      expect(await selectedAll()).toBe(true);
      await page.keyboard.press('Shift+Enter');
      expect(await focusedName()).toBe('keiryo_jikoku');
      expect(await selectedAll()).toBe(true);
      await expectNoSubmit();
    });

    it('全選択のあとに打つと、欄の値が置き換わる (Excel のように上書きできる)', async () => {
      await openDokajuEdit();
      await page.focus('#f-ruikei_batch_no');
      await page.keyboard.press('Enter');
      await page.keyboard.type('09:09');
      expect(await page.inputValue('#f-keiryo_jikoku')).toBe('09:09');
    });

    it('最初の欄の Shift+Enter と、最後の欄の Enter は、何もしない (送信もしない)', async () => {
      await openDokajuEdit();
      await page.focus('#f-ruikei_batch_no');
      await page.keyboard.press('Shift+Enter');
      expect(await focusedName()).toBe('ruikei_batch_no');
      await page.locator('table.meisai input[type=text]').last().focus();
      const last = await focusedName();
      await page.keyboard.press('Enter');
      expect(await focusedName()).toBe(last);
      await expectNoSubmit();
    });
  });

  describe('表 (動荷重の入力表、配合の単位量) は Excel のように動く', () => {
    it('動荷重: 設定値 → 計量値 → 表面水率の次は、下の行の先頭。表面水率のない行は飛ばし、最後のセルでは何もしない', async () => {
      await openDokajuEdit();
      // 行ごとの欄の名前 (見た目の順)。骨材以外の行には表面水率の欄がない
      const rows = await page.locator('table.meisai tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('input')].map((i) => i.name)));
      expect(rows.length).toBeGreaterThan(3);
      expect(new Set(rows.map((r) => r.length))).toEqual(new Set([2, 3])); // 欄が欠けた行がある
      const expected = rows.flat();
      await page.focus('#f-neri_ryo');
      await page.keyboard.press('Enter');
      const walked: string[] = [await focusedName()];
      for (let i = 1; i < expected.length; i += 1) {
        await page.keyboard.press('Enter');
        walked.push(await focusedName());
      }
      expect(walked).toEqual(expected);
      await page.keyboard.press('Enter'); // 最後のセル
      expect(await focusedName()).toBe(expected.at(-1));
      await expectNoSubmit();
      // Shift+Enter で逆にたどる
      await page.keyboard.press('Shift+Enter');
      expect(await focusedName()).toBe(expected.at(-2));
    });

    it('配合: 比率 → 配合量の次は、下の行の比率 (読み取り専用の配合表単位量の欄は飛ばす)', async () => {
      await go('/master/haigo');
      await Promise.all([page.waitForLoadState('load'), page.locator('table tbody tr td a').first().click()]);
      const rows = await page.locator('table.tanni tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('input')].filter((i) => !i.readOnly).map((i) => i.name)));
      expect(await page.locator('table.tanni input[readonly]').count()).toBeGreaterThan(0);
      const expected = rows.flat();
      await page.focus(`input[name="${expected[0]}"]`);
      const walked = [await focusedName()];
      for (let i = 1; i < expected.length; i += 1) {
        await page.keyboard.press('Enter');
        walked.push(await focusedName());
      }
      expect(walked).toEqual(expected);
    });
  });

  describe('飛ばす欄', () => {
    it('読み取り専用、無効、非表示 (hidden 属性、display:none、visibility:hidden、親が隠れている) の欄は飛ばす', async () => {
      await openDokajuEdit();
      await page.evaluate(() => {
        const field = (name: string): HTMLInputElement => document.querySelector(`input[name="${name}"]`) as HTMLInputElement;
        const hide = (name: string, how: (el: HTMLInputElement) => void): void => how(field(name));
        hide('ruikei_batch_no', () => undefined); // 先頭は動かさない
        hide('keiryo_jikoku', (el) => { el.readOnly = true; });
        hide('neri_ryo', (el) => { el.disabled = true; });
        const first = document.querySelector('table.meisai input') as HTMLInputElement;
        const all = [...document.querySelectorAll<HTMLInputElement>('table.meisai input')];
        first.hidden = true;
        (all[1] as HTMLInputElement).style.display = 'none';
        (all[2] as HTMLInputElement).style.visibility = 'hidden';
        ((all[3] as HTMLInputElement).closest('td') as HTMLElement).style.display = 'none';
        document.querySelector('form.form')?.insertAdjacentHTML('afterbegin', '<input type="hidden" name="x-hidden" value="1">');
      });
      await page.focus('#f-ruikei_batch_no');
      await page.keyboard.press('Enter');
      const target = await page.evaluate(() => {
        const all = [...document.querySelectorAll<HTMLInputElement>('table.meisai input')];
        return all[4]?.name ?? '';
      });
      expect(await focusedName()).toBe(target); // ここまでの欄はすべて飛ばされ、5 番目の欄へ行く
      await expectNoSubmit();
    });

    it('チェックボックスは Space で操作し、Enter では操作せず次へ移る。select は Enter で次へ移る', async () => {
      await openBinEdit();
      const names = await page.locator('form.form input[type=text]:not([readonly]), form.form select, form.form input[type=checkbox]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).name));
      const select = await page.locator('form.form select').first().evaluate((el) => (el as HTMLSelectElement).name);
      const next = names[names.indexOf(select) + 1] ?? '';
      await page.focus(`select[name="${select}"]`);
      await page.keyboard.press('Enter');
      expect(await focusedName()).toBe(next);
      await expectNoSubmit();

      const box = page.locator('form.form input[type=checkbox]').first();
      const before = await box.isChecked();
      await box.focus();
      await page.keyboard.press('Space');
      expect(await box.isChecked()).toBe(!before);
      await page.keyboard.press('Enter');
      expect(await box.isChecked()).toBe(!before); // Enter では変わらない
      expect(await focusedName()).not.toBe('yuko');
      await expectNoSubmit();
    });
  });

  describe('IME の変換確定の Enter では移動しない', () => {
    it('変換中 (isComposing / keyCode 229) の Enter は何もしない。確定後の Enter で移る (CDP の IME)', async () => {
      await openDokajuEdit();
      await page.focus('#f-keiryo_jikoku');
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 });
      await page.keyboard.press('Enter'); // 変換の確定の Enter
      expect(await focusedName()).toBe('keiryo_jikoku');
      await cdp.send('Input.insertText', { text: 'にほん' }); // 確定
      await expectNoSubmit();
      await page.keyboard.press('Enter'); // 確定後の Enter
      expect(await focusedName()).toBe('neri_ryo');
      await cdp.detach();
    });

    it.each([
      ['isComposing が true (Chrome の確定)', { isComposing: true, keyCode: 229 }],
      ['isComposing が false で keyCode 229 (Safari の確定)', { isComposing: false, keyCode: 229 }],
      ['keyCode が 13 で isComposing が true', { isComposing: true, keyCode: 13 }],
    ])('合成した Enter の keydown (%s) は、既定の動作も止めず、移動もしない', async (_label, init) => {
      await openDokajuEdit();
      await page.focus('#f-keiryo_jikoku');
      const notPrevented = await page.evaluate((i) => (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...i })), init);
      expect(notPrevented).toBe(true); // preventDefault が呼ばれていない (IME の確定を邪魔しない)
      expect(await focusedName()).toBe('keiryo_jikoku');
      await expectNoSubmit();
    });
  });

  describe('textarea は Enter が改行のまま', () => {
    it('Enter で改行が入り、移動も送信もしない (画面に textarea はまだないので、足して確かめる)', async () => {
      await openDokajuEdit();
      await page.evaluate(() => { document.querySelector('#f-neri_ryo')?.closest('.row')?.insertAdjacentHTML('afterend', '<div class="row"><textarea id="f-memo" name="memo"></textarea></div>'); });
      await page.focus('#f-memo');
      await page.keyboard.type('一行目');
      await page.keyboard.press('Enter');
      await page.keyboard.type('二行目');
      expect(await page.inputValue('#f-memo')).toBe('一行目\n二行目');
      expect(await focusedId()).toBe('f-memo');
      await expectNoSubmit();
    });
  });

  describe('ボタンは Space で決定し、Enter では押せない', () => {
    it('登録ボタンにフォーカスがあるとき、Enter では送信されず、Space で送信される', async () => {
      await openDokajuEdit();
      const submit = page.locator('form.form .actions button[type=submit]');
      await submit.focus();
      await page.keyboard.press('Enter');
      await expectNoSubmit();
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
      const sent = page.waitForRequest((request) => request.method() === 'POST');
      await page.keyboard.press('Space');
      expect((await sent).url()).toContain('/shukka/dokaju/');
    });

    it('input[type=button] と input[type=submit] も、Enter では押せず、Space では押せる', async () => {
      await openDokajuEdit();
      await page.evaluate(() => {
        const w = window as unknown as Record<string, number>;
        w['clicks'] = 0;
        document.querySelector('form.form .actions')?.insertAdjacentHTML('beforeend', '<input type="button" id="x-btn" value="x"><input type="submit" id="x-sub" value="y">');
        document.getElementById('x-btn')?.addEventListener('click', () => { w['clicks'] = (w['clicks'] ?? 0) + 1; });
      });
      await page.focus('#x-btn');
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => (window as unknown as Record<string, number>)['clicks'])).toBe(0);
      await page.keyboard.press('Space');
      expect(await page.evaluate(() => (window as unknown as Record<string, number>)['clicks'])).toBe(1);

      await page.focus('#x-sub');
      await page.keyboard.press('Enter');
      await expectNoSubmit();
      const sent = page.waitForRequest((request) => request.method() === 'POST');
      await page.keyboard.press('Space');
      await sent;
    });
  });

  describe('対象外のフォーム (Enter の送信を今までどおり残す)', () => {
    it('ログインのフォームは、Enter で送信される', async () => {
      const guest = await browser?.newContext();
      const guestPage = await guest?.newPage();
      if (guestPage === undefined) throw new Error('ブラウザーがありません');
      await guestPage.goto(`${app.origin}/login`);
      await guestPage.fill('input[name=login_id]', 'nobody');
      await guestPage.fill('input[name=password]', 'wrong-password');
      const sent = guestPage.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith('/login'));
      await guestPage.focus('input[name=password]');
      await guestPage.keyboard.press('Enter');
      await sent;
      await guest?.close();
    });

    it('出荷日を選ぶ「表示」のフォームは、Enter で送信される', async () => {
      await go(`/shukka/dokaju?bi=${BUSY}`);
      await page.fill('#f-bi', '2026-12-01');
      const sent = page.waitForRequest((request) => request.isNavigationRequest() && request.url().includes('bi=2026-12-01'));
      await page.focus('#f-bi');
      await page.keyboard.press('Enter');
      await sent;
    });
  });

  describe('既存の挙動 (未保存の警告、確認) は変わらない', () => {
    it('入力を変えて別のページへ移ろうとすると警告が出る。登録を送ると警告が解ける', async () => {
      await openDokajuEdit();
      await page.click('#f-keiryo_jikoku');
      await page.keyboard.press('Control+A'); // 欄は桁数の上限まで入っているので、全選択してから打つ
      await page.keyboard.type('1');
      await page.click('.actions a'); // 一覧へ
      await settle();
      expect(dialogs).toContain('beforeunload');
      dialogs.length = 0;
      await Promise.all([page.waitForRequest((r) => r.method() === 'POST'), page.locator('form.form .actions button[type=submit]').click()]);
      await page.waitForLoadState('load');
      expect(dialogs).not.toContain('beforeunload'); // 警告が残っていると、この送信が止まる (対話を閉じると送信が取り消される)
    });

    it('Enter で欄を移っても、未保存の警告は残る', async () => {
      await openDokajuEdit();
      await page.click('#f-keiryo_jikoku');
      await page.keyboard.press('Control+A');
      await page.keyboard.type('1');
      await page.keyboard.press('Enter');
      await page.click('.actions a');
      await settle();
      expect(dialogs).toContain('beforeunload');
    });

    it('削除のボタンは data-confirm の確認を出し、取り消すと送信されない', async () => {
      await openDokajuEdit();
      await page.locator('form[data-confirm] button').click();
      expect(dialogs).toContain('confirm');
      await expectNoSubmit();
    });
  });
});
