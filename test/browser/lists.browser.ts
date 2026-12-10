// 一覧の表 (src/web/public/app.css の .table-wrap) で、最後の行が内側のスクロールに隠れないことを、実ブラウザーで確かめる。
//   npm run test:browser
// 旧 DB かブラウザーがなければ、このテストは飛ばす。
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser, legacyDbPath, login, startSampleApp, type SampleApp } from './harness.ts';

const legacy = legacyDbPath();
const browser: Browser | null = legacy === null ? null : await launchBrowser();
const WIDTHS = [1280, 1024] as const;
const HEIGHT = 800;
/** 動荷重が 15 バッチある日 (移行済みのサンプル DB) */
const BUSY = '2026-12-04';
const LISTS = [
  ['動荷重', `/shukka/dokaju?bi=${BUSY}`],
  ['出荷実績', `/shukka/jisseki?bi=${BUSY}`],
  ['出荷予定', `/shukka/yotei?bi=${BUSY}`],
  ['ビン', '/master/bin'],
  ['契約', '/master/keiyaku'],
  ['配合', '/master/haigo'],
] as const;

type Fit = { readonly rows: number; readonly hiddenRows: number; readonly scrollsInside: boolean; readonly cue: string };

/** 一覧の表の行のうち、表の枠の下端より下 (内側のスクロールの先) にある行の数 */
const measure = (page: Page, extraRows: number): Promise<Fit> => page.evaluate((extra) => {
  const wrap = document.querySelector('.table-wrap') as HTMLElement;
  const body = wrap.querySelector('tbody') as HTMLElement;
  const template = body.querySelector('tr') as HTMLElement;
  for (let i = 0; i < extra; i += 1) body.append(template.cloneNode(true));
  const visibleBottom = wrap.getBoundingClientRect().top + wrap.clientHeight;
  const rows = [...body.querySelectorAll('tr')];
  return {
    rows: rows.length,
    hiddenRows: rows.filter((row) => row.getBoundingClientRect().bottom > visibleBottom + 1).length,
    scrollsInside: wrap.scrollHeight > wrap.clientHeight + 1,
    cue: getComputedStyle(wrap, '::after').content,
  };
}, extraRows);

describe.skipIf(legacy === null || browser === null)('一覧の表の行 (実ブラウザー)', () => {
  let app: SampleApp;
  let context: BrowserContext;
  let page: Page;

  beforeAll(async () => {
    if (legacy === null || browser === null) return;
    app = await startSampleApp(legacy);
    context = await browser.newContext();
    page = await context.newPage();
    await login(page, app);
  });

  afterAll(async () => {
    await context?.close();
    await browser?.close();
    app?.stop();
  });

  describe.each(WIDTHS)('画面の幅 %i', (width) => {
    it.each(LISTS)('%s の一覧は、全行が見える (内側のスクロールに隠れる行がない)', async (_name, url) => {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto(`${app.origin}${url}`);
      const fit = await measure(page, 0);
      expect(fit.rows).toBeGreaterThan(0);
      expect(fit.hiddenRows).toBe(0);
    });

    it('動荷重の一覧は、サンプルの 15 バッチがすべて見える', async () => {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto(`${app.origin}/shukka/dokaju?bi=${BUSY}`);
      const fit = await measure(page, 0);
      expect(fit.rows).toBe(15);
      expect(fit.hiddenRows).toBe(0);
    });

    it('行がとても多いときだけ内側でスクロールし、スクロールできる案内を出す', async () => {
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto(`${app.origin}/shukka/dokaju?bi=${BUSY}`);
      const fit = await measure(page, 40);
      expect(fit.rows).toBe(55);
      expect(fit.scrollsInside).toBe(true);
      expect(fit.cue).toContain('スクロール');
    });
  });
});
