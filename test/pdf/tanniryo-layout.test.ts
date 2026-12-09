import { describe, expect, it } from 'vitest';
import { dec } from '../../src/domain/decimal.ts';
import { KEISAN_SHIKI } from '../../src/pdf/keisan-shiki.ts';
import type { LineOp, TextOp } from '../../src/pdf/ops.ts';
import { tanniryoGyo, type Shubetsu } from '../../src/pdf/tanniryo-gyo.ts';
import { planTanniryo, tanniryoDocument, type TanniryoPlan } from '../../src/pdf/tanniryo-layout.ts';
import { HANTEI_KIJUN, SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';
import { sampleDenpyo, sampleHeader, withBatches } from './sample.ts';

const planOf = (batchCount: number, kijunInji = true): TanniryoPlan => {
  const { gyo, retsu } = tanniryoGyo(sampleDenpyo(withBatches(batchCount)), { saKeta: 0, kijunInji });
  return planTanniryo(gyo, retsu, KEISAN_SHIKI.length);
};
const near = (a: number, b: number): void => expect(a).toBeCloseTo(b, 6);

describe('紙面の組み立て: 紙と大枠 (03 §1.5)', () => {
  const plan = planOf(2);

  it('A4 縦 827 × 1169、左右 40、上下 35。紙面の中は x 40〜787、y 35〜1134', () => {
    expect(plan.naka).toMatchObject({ left: 40, top: 35, right: 787, bottom: 1134 });
  });

  it('タイトル帯 y 35〜71、ヘッダー y 71〜135 (16 × 4 行)、列見出し y 141〜171 (ヘッダーの後に 6 空けて高さ 30)', () => {
    expect([plan.titleRect.top, plan.titleRect.bottom]).toEqual([35, 71]);
    expect([plan.headerRect.top, plan.headerRect.bottom]).toEqual([71, 135]);
    expect([plan.midashiRect.top, plan.midashiRect.bottom]).toEqual([141, 171]);
  });

  it('左の 3 欄は材料 x 40〜200、単位 200〜234、バッチ 234〜252。材料の列は x 252 から', () => {
    expect([plan.tanniX, plan.batchX, plan.retsuX[0]]).toEqual([200, 234, 252]);
  });

  it('列の幅は min(72, 535 ÷ 列数)。全列同じ。7 列以下なら 72 で、表の右端は紙面の右端に届かない', () => {
    near(plan.retsuHaba, 535 / 9);
    near(plan.hyoRight, 787);
    const few = planTanniryo(
      tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true }).gyo, tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true }).retsu.slice(0, 7), 0,
    );
    expect(few.retsuHaba).toBe(72);
    expect(few.hyoRight).toBe(252 + 72 * 7);
  });
});

describe('紙面の組み立て: 改ページと縮小 (03 §1.5、設計書 5.4)', () => {
  it('表の行は y 171 から 13.5 ずつ。標準の大きさで 71 行入る', () => {
    const synthetic = (rows: number): TanniryoPlan => planTanniryo(
      Array.from({ length: rows }, (_, i) => ({ shubetsu: (i % 2 === 0 ? 'keikaku' : 'shiji') as Shubetsu })), [], 0,
    );
    expect(synthetic(71).tateBairitsu).toBe(1);
    near(synthetic(71).gyo[70]?.bottom ?? 0, 171 + 71 * 13.5);
    expect(synthetic(72).tateBairitsu).toBeLessThan(1);
  });

  it('バッチ 4 つ (69 行) は標準の大きさで 1 ページ', () => {
    const plan = planOf(4);
    expect(plan.gyo).toHaveLength(69);
    expect([plan.tateBairitsu, plan.hyoPageSu, plan.honbunFontSize]).toEqual([1, 1, 8]);
    expect(plan.gyo[0]).toMatchObject({ top: 171, takasa: 13.5, pageNo: 0 });
  });

  it('バッチ 5 つ (84 行) は縮めて 1 ページ。倍率は下限 0.8 以上 1 未満 (紙面の残り 963 ÷ 84 行分)', () => {
    const plan = planOf(5);
    expect(plan.hyoPageSu).toBe(1);
    near(plan.tateBairitsu, 963 / (84 * 13.5));
    expect(plan.tateBairitsu).toBeGreaterThanOrEqual(0.8);
    near(plan.honbunFontSize, 8 * plan.tateBairitsu);
    expect(plan.gyo.at(-1)?.bottom ?? 0).toBeLessThanOrEqual(1134 + 0.01);
  });

  it('バッチ 6 つ (99 行) は 0.8 倍のまま、ブロックの境目で次のページに送る (2 ページ)', () => {
    const plan = planOf(6);
    expect(plan.tateBairitsu).toBe(0.8);
    expect(plan.hyoPageSu).toBe(2);
    const page0 = plan.gyo.filter((g) => g.pageNo === 0);
    const page1 = plan.gyo.filter((g) => g.pageNo === 1);
    expect(page0.length + page1.length).toBe(99);
    // ページの切れ目はブロックの切れ目。同じブロックが 2 ページにまたがらない
    const blocksOn = (rows: typeof page0): Set<number> => new Set(rows.map((g) => g.blockNo));
    expect([...blocksOn(page0)].filter((b) => blocksOn(page1).has(b))).toEqual([]);
    // 続きのページも列見出しの下 (y 171) から始まる
    expect(page1[0]?.top).toBe(171);
    expect(plan.hyoBottom).toHaveLength(2);
  });

  it('1 ページに入らないほど大きいブロックだけは、ブロックの途中で次のページに送る', () => {
    const plan = planTanniryo(Array.from({ length: 200 }, () => ({ shubetsu: 'keiryo' as Shubetsu })), [], 0);
    expect(plan.hyoPageSu).toBeGreaterThanOrEqual(2);
    expect(plan.gyo.filter((g) => g.pageNo === 0).length).toBeGreaterThan(0);
    expect(plan.gyo.every((g) => g.top + g.takasa <= 1134 + 0.01)).toBe(true);
  });

  it('差・合否判定基準・合否判定の 3 行は 1 つのブロック。バッチごとの行も 1 ブロック', () => {
    const { gyo, retsu } = tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true });
    const plan = planTanniryo(gyo, retsu, 0);
    const blockOf = (s: Shubetsu): number | undefined => plan.gyo[gyo.findIndex((g) => g.shubetsu === s)]?.blockNo;
    expect(new Set([blockOf('sa'), blockOf('kijun'), blockOf('hantei')]).size).toBe(1);
    expect(plan.gyo.filter((g) => g.blockNo === blockOf('settei')).length).toBe(2);
  });

  it('計算式の説明は、表の下に入れば同じページ (3 バッチまで)。入らなければ次のページの列見出しの位置から。ページ数に数える (03 §1.5)', () => {
    const three = planOf(3);
    expect([three.hyoPageSu, three.shikiPageNo, three.pageSu]).toEqual([1, 0, 1]);
    expect(three.shikiRect.top).toBeGreaterThan(three.hyoBottom[0] ?? 0);
    const four = planOf(4);
    expect([four.hyoPageSu, four.shikiPageNo, four.pageSu]).toEqual([1, 1, 2]);
    expect(four.shikiRect.top).toBe(141);
    expect(four.shikiRect.height).toBe(14 + 11 * 11);
  });

  it('列が多くて文字が列に入らないときは、文字を 5pt を下限に縮める。列見出しは下限なし (03 §1.5)', () => {
    const { gyo, retsu } = tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true });
    const wide = gyo.map((g, i) => (i === 0 ? { ...g, atai: g.atai.map(() => '123456789012345678') } : g));
    const longMidashi = retsu.map((r, i) => (i === 0 ? { ...r, midashi: 'セメントの種類による記号' } : r));
    const plan = planTanniryo(wide, longMidashi, 0);
    expect(plan.honbunFontSize).toBe(5);
    expect(plan.retsuMidashiFontSize).toBeLessThan(8);
  });
});

describe('PDF の表示リスト: 1 伝票 (03 §1.5)', () => {
  const doc = (batchCount = 2, kijunInji = true, kaishaMei = '架空生コン'): ReturnType<typeof tanniryoDocument> =>
    tanniryoDocument([sampleDenpyo(batchCount === 2 ? SAMPLE_INPUT : withBatches(batchCount))], { kaishaMei, saKeta: 0, kijunInji });
  const texts = (page: readonly { kind: string }[]): TextOp[] => page.filter((o): o is TextOp => o.kind === 'text');
  const lines = (page: readonly { kind: string }[]): LineOp[] => page.filter((o): o is LineOp => o.kind === 'line');

  it('A4 縦で、バッチ 2 つなら 1 ページ。計算式の説明はそのページの表の下', () => {
    const d = doc();
    expect(d.paper).toBe('a4-portrait');
    expect(d.pages).toHaveLength(1);
    const t = texts(d.pages[0] ?? []).map((o) => o.text);
    expect(t).toContain('計算式');
    expect(t).toContain(KEISAN_SHIKI[0]);
    expect(t).toContain(KEISAN_SHIKI[21]);
  });

  it('タイトルは中央に 14pt。右上に「P. 1」と会社名 (9pt、右寄せ)', () => {
    const t = texts(doc().pages[0] ?? []);
    expect(t.find((o) => o.text === '単位量計量印字記録')).toMatchObject({ align: 'center', size: 14, x: 40, y: 35, w: 747, h: 36 });
    expect(t.find((o) => o.text === 'P. 1')).toMatchObject({ align: 'far', size: 9, y: 35, h: 18 });
    expect(t.find((o) => o.text === '架空生コン')).toMatchObject({ align: 'far', size: 9, y: 53, h: 18 });
  });

  it('ヘッダーは 9pt。項目名の幅 56、その右に値', () => {
    const t = texts(doc().pages[0] ?? []);
    expect(t.find((o) => o.text === '出荷日付')).toMatchObject({ x: 40, y: 71, w: 56, h: 16, size: 9, align: 'near' });
    expect(t.find((o) => o.text === '2026/12/01')).toMatchObject({ x: 96, y: 71, size: 9 });
    expect(t.find((o) => o.text === '08:12  08:16')).toMatchObject({ y: 119, size: 9 });
  });

  it('列見出しは 2 段。上に配合表の列の名前、下にビン記号。左の欄は「材料」「単位」「ﾊﾞｯﾁ」', () => {
    const t = texts(doc().pages[0] ?? []);
    expect(t.find((o) => o.text === '細骨材①')).toMatchObject({ y: 141, h: 15, align: 'center', minSize: 0 });
    expect(t.find((o) => o.text === 'S1')).toMatchObject({ y: 156, h: 15, align: 'center' });
    expect(t.find((o) => o.text === '材料')).toMatchObject({ x: 40, w: 160, align: 'center' });
    expect(t.find((o) => o.text === '単位')).toMatchObject({ x: 200, w: 34, minSize: 0 });
    expect(t.find((o) => o.text === 'ﾊﾞｯﾁ')).toMatchObject({ x: 234 });
  });

  it('値のセルは右寄せ。結合する行の骨材は、結合した幅の中央に 1 つだけ書く (03 R-T13)', () => {
    const page = doc().pages[0] ?? [];
    const t = texts(page);
    const retsuHaba = 535 / 9;
    const a = t.filter((o) => o.text === '868.3');
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ align: 'center' });
    near(a[0]?.x ?? 0, 252 + retsuHaba * 2 + 3);
    near(a[0]?.w ?? 0, retsuHaba * 3 - 6);
    expect(t.find((o) => o.text === '302.4')).toMatchObject({ align: 'far' });
  });

  it('見出しは前の行と違うときとブロックの先頭だけ書く。バッチごとの行は最初のバッチの行にだけ。単位とバッチはすべての行に', () => {
    const t = texts(doc().pages[0] ?? []);
    expect(t.filter((o) => o.text === 'e 容積保証（1.015）')).toHaveLength(1);
    expect(t.filter((o) => o.text === 'j 容量変更')).toHaveLength(1);
    expect(t.filter((o) => o.text === '(2.00m3)' || o.text === '(1.75m3)')).toHaveLength(4);
    expect(t.filter((o) => o.text === '差（B－A）÷A×100')).toHaveLength(1);
    expect(t.filter((o) => o.text === 'kg/m3').length).toBeGreaterThan(10);
  });

  it('基準を印字しないときは、合否判定基準の行がない', () => {
    expect(texts(doc(2, false).pages[0] ?? []).some((o) => o.text === '合否判定基準')).toBe(false);
    expect(texts(doc(2, true).pages[0] ?? []).some((o) => o.text === '合否判定基準')).toBe(true);
  });

  it('罫線は太線 1.2 (外枠、列見出しの下、〔A〕の上、q の上)、細線 0.6、点線 0.4 (03 §1.5)', () => {
    const l = lines(doc().pages[0] ?? []);
    const widths = new Set(l.map((o) => o.width));
    expect([...widths].toSorted()).toEqual([0.4, 0.6, 1.2]);
    expect(l.filter((o) => o.dashed).every((o) => o.width === 0.4)).toBe(true);
    // 列見出しの下の太線
    expect(l.some((o) => o.width === 1.2 && o.y1 === 171 && o.y2 === 171)).toBe(true);
  });

  it('結合したセルの中には縦線を引かない', () => {
    const d = tanniryoDocument([sampleDenpyo()], { kaishaMei: '', saKeta: 0, kijunInji: true });
    const { gyo, retsu } = tanniryoGyo(sampleDenpyo(), { saKeta: 0, kijunInji: true });
    const plan = planTanniryo(gyo, retsu, KEISAN_SHIKI.length);
    const rowA = plan.gyo[gyo.findIndex((g) => g.shubetsu === 'tanniA')];
    const rowKeiryo = plan.gyo[gyo.findIndex((g) => g.shubetsu === 'keiryo')];
    if (rowA === undefined || rowKeiryo === undefined) throw new Error('行がありません');
    const verticalAt = (x: number, row: { top: number; takasa: number }): boolean =>
      lines(d.pages[0] ?? []).some((o) => o.x1 === o.x2 && Math.abs(o.x1 - x) < 1e-6 && o.y1 <= row.top + 1e-6 && o.y2 >= row.top + row.takasa - 1e-6);
    // 細骨材の結合範囲の内側 (S2、S3 の左端) は〔A〕の行で線がなく、計量値の行では線がある
    for (const i of [3, 4]) {
      expect(verticalAt(plan.retsuX[i] ?? 0, rowA), `〔A〕の行の列 ${i}`).toBe(false);
      expect(verticalAt(plan.retsuX[i] ?? 0, rowKeiryo), `計量値の行の列 ${i}`).toBe(true);
    }
    // 結合の範囲の外 (S1 の左端) は〔A〕の行にも線がある
    expect(verticalAt(plan.retsuX[2] ?? 0, rowA)).toBe(true);
  });

  it('不合格は太字にして枠で囲む。合格は通常の字 (03 §1.5、設計書 6.5)', () => {
    const fail = tanniryoDocument([sampleDenpyo({ ...SAMPLE_INPUT, hanteiKijun: { ...HANTEI_KIJUN, 3: dec('0') } })], { kaishaMei: '', saKeta: 0, kijunInji: true });
    const t = texts(fail.pages[0] ?? []);
    expect(t.filter((o) => o.text === '不合格')).toHaveLength(1);
    expect(t.find((o) => o.text === '不合格')).toMatchObject({ bold: true, box: true });
    expect(t.find((o) => o.text === '合格')).toMatchObject({ bold: false, box: false });
  });

  it('バッチが 4 つなら 2 ページ目は計算式の説明だけ。タイトルは「（つづき）」、表は描かない', () => {
    const d = doc(4);
    expect(d.pages).toHaveLength(2);
    const t = texts(d.pages[1] ?? []).map((o) => o.text);
    expect(t).toContain('単位量計量印字記録（つづき）');
    expect(t).toContain('P. 2');
    expect(t).toContain('出荷日付');
    expect(t).toContain('計算式');
    expect(t).not.toContain('材料');
    expect(lines(d.pages[1] ?? [])).toEqual([]);
  });

  it('バッチが 6 つなら表が 2 ページ。2 ページ目にも列見出しとヘッダーがある', () => {
    const d = doc(6);
    expect(d.pages.length).toBeGreaterThanOrEqual(2);
    const t = texts(d.pages[1] ?? []).map((o) => o.text);
    expect(t).toContain('材料');
    expect(t).toContain('S1');
  });

  it('ページ番号は、出力した全伝票を通した番号 (03 §4.5)', () => {
    const two = tanniryoDocument(
      [sampleDenpyo(withBatches(4)), sampleDenpyo(SAMPLE_INPUT, sampleHeader())], { kaishaMei: '', saKeta: 0, kijunInji: true },
    );
    expect(two.pages).toHaveLength(3);
    const pageLabel = (i: number): string | undefined => texts(two.pages[i] ?? []).find((o) => /^P\. \d+$/.test(o.text))?.text;
    expect([pageLabel(0), pageLabel(1), pageLabel(2)]).toEqual(['P. 1', 'P. 2', 'P. 3']);
    const titles = [0, 1, 2].map((i) => texts(two.pages[i] ?? []).find((o) => o.text.startsWith('単位量計量印字記録'))?.text);
    expect(titles).toEqual(['単位量計量印字記録', '単位量計量印字記録（つづき）', '単位量計量印字記録']);
  });
});
