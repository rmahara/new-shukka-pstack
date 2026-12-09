import { describe, expect, it } from 'vitest';
import type { LineOp, RectOp, TextOp } from '../../src/pdf/ops.ts';
import { nonyushoDocument } from '../../src/pdf/nonyusho-layout.ts';
import { sampleNonyushoData } from './sample.ts';

const page = (data = sampleNonyushoData()) => nonyushoDocument(data).pages[0] ?? [];
const texts = (ops: readonly { kind: string }[]): TextOp[] => ops.filter((o): o is TextOp => o.kind === 'text');
const rects = (ops: readonly { kind: string }[]): RectOp[] => ops.filter((o): o is RectOp => o.kind === 'rect');
const textOf = (ops: readonly { kind: string }[], t: string): TextOp => {
  const found = texts(ops).find((o) => o.text === t);
  if (found === undefined) throw new Error(`文字がありません: ${t}`);
  return found;
};

describe('納入書の紙面 (03 §2.2)', () => {
  it('A5 横 1 ページ', () => {
    const d = nonyushoDocument(sampleNonyushoData());
    expect(d.paper).toBe('a5-landscape');
    expect(d.pages).toHaveLength(1);
  });

  it('タイトルは x 35〜792、y 30〜66 の中央、14pt', () => {
    expect(textOf(page(), 'レディーミクストコンクリート納入書')).toMatchObject({ x: 35, y: 30, w: 757, h: 36, align: 'center', size: 14 });
  });

  it('宛先は y 70〜114、12pt、左寄せ。幅は右上の枠の手前 (x 512) まで。「殿」の前に空白 (R-N08)', () => {
    expect(textOf(page(), '架空建設株式会社 殿')).toMatchObject({ x: 38, y: 70, w: 471, h: 44, align: 'near', size: 12 });
  });

  it('右上の枠 x 532〜792、y 70〜114。項目名 90 と値 170。No. と納入年月日 (R-N09、R-N13)', () => {
    const p = page();
    expect(textOf(p, 'No.')).toMatchObject({ x: 535, y: 70, w: 84, h: 22, size: 8 });
    expect(textOf(p, '1')).toMatchObject({ x: 625, y: 70, w: 164, h: 22, align: 'near', size: 9 });
    expect(textOf(p, '2026年12月1日')).toMatchObject({ y: 92, size: 9 });
    expect(rects(p)).toContainEqual({ kind: 'rect', x: 532, y: 70, w: 260, h: 44, width: 1.6 });
  });

  it('表の外枠は x 35〜792、y 122〜402 の太線 1.6。枠の罫線は 0.7', () => {
    const r = rects(page());
    expect(r).toContainEqual({ kind: 'rect', x: 35, y: 122, w: 757, h: 280, width: 1.6 });
    expect(r.filter((o) => o.width === 0.7).length).toBeGreaterThan(40);
  });

  it('宛先の下端 y 114 に下線', () => {
    const l = page().filter((o): o is LineOp => o.kind === 'line');
    expect(l).toEqual([{ kind: 'line', x1: 35, y1: 114, x2: 512, y2: 114, width: 0.7, dashed: false }]);
  });

  it('製造会社名・工場名は全角空白でつなぐ。納入場所、運搬車番号 (y 178〜206)', () => {
    const p = page();
    expect(textOf(p, '製造会社名・工場名')).toMatchObject({ x: 38, y: 122, w: 114, h: 28, size: 8 });
    expect(textOf(p, '架空生コンクリート株式会社　架空工場')).toMatchObject({ x: 158, y: 122, h: 28, size: 9 });
    expect(textOf(p, '架空市民ホール新築工事')).toMatchObject({ y: 150 });
    expect(textOf(p, '運搬車番号')).toMatchObject({ y: 178 });
    expect(textOf(p, '318')).toMatchObject({ x: 158, y: 178, w: 144 });
  });

  it('納入時刻は 発 と 着。発時刻は中央。着は空欄で文字を描かない (R-N12)', () => {
    const p = page();
    expect(textOf(p, '発')).toMatchObject({ x: 398, align: 'center', y: 178 });
    expect(textOf(p, '08:20')).toMatchObject({ x: 428, w: 84, align: 'center' });
    expect(textOf(p, '着')).toMatchObject({ x: 518, align: 'center' });
    // 着の値の枠 (x 545〜792) には文字がない
    expect(texts(p).some((o) => o.y === 178 && o.x === 548)).toBe(false);
    expect(rects(p)).toContainEqual({ kind: 'rect', x: 545, y: 178, w: 247, h: 28, width: 0.7 });
  });

  it('納入容積と累計は、組み立てた文字 (m³ (U+00B3) 付き) をそのまま書く (R-N10、R-N03)', () => {
    const p = page();
    expect(textOf(p, '3.75 m³')).toMatchObject({ x: 158, y: 206 });
    expect(texts(p).filter((o) => o.y === 206 && o.text.endsWith(' m³'))).toHaveLength(2);
  });

  it('呼び方は 5 列。見出し 7pt (y 234〜256)、値は中央 (y 256〜284)。幅は 150:100:100:137:150 (R-N06、R-N07)', () => {
    const p = page();
    expect(textOf(p, 'コンクリートの種類による記号')).toMatchObject({ y: 234, h: 22, size: 7, align: 'center', x: 158, w: 144 });
    expect(textOf(p, '呼び強度').x).toBeCloseTo(155 + 3 + 637 * (150 / 637), 6);
    expect(textOf(p, '普通')).toMatchObject({ y: 256, h: 28, align: 'center', size: 9 });
    expect(textOf(p, 'N')).toMatchObject({ align: 'center', y: 256 });
    expect(textOf(p, '21')).toMatchObject({ y: 256 });
  });

  it('配合表は 13 列、幅 49 ずつ。見出しは中央 7pt、値は右寄せ (R-N01、R-N02)', () => {
    const p = page();
    expect(texts(p).filter((o) => o.y === 284 && o.size === 7)).toHaveLength(13);
    expect(textOf(p, '配合表(kg/m³)')).toMatchObject({ x: 38, y: 284, h: 50 });
    expect(texts(p).find((o) => o.y === 306 && o.text === '302')).toMatchObject({ align: 'far', x: 158, w: 43 });
    expect(texts(p).find((o) => o.y === 306 && o.text === '172.0')).toBeDefined();
  });

  it('比の行 (y 334〜362)。水セメント比 57.0、細骨材率 47.0。右寄せ (R-N04、R-N12)', () => {
    const p = page();
    expect(textOf(p, '水セメント比(%)')).toMatchObject({ x: 38, y: 334, w: 114 });
    expect(textOf(p, '57.0')).toMatchObject({ y: 334, align: 'far' });
    expect(textOf(p, '47.0')).toMatchObject({ align: 'far' });
    expect(textOf(p, 'スラッジ固形分率(%)')).toMatchObject({ y: 334 });
  });

  it('備考は 2 行 (各 20)。1 行目は固定文、2 行目は配合の備考 (R-N11)', () => {
    const p = page();
    expect(textOf(p, '備考')).toMatchObject({ y: 362, h: 40 });
    expect(textOf(p, '配合の種別: 標準配合')).toMatchObject({ x: 158, y: 362, h: 20, align: 'near' });
    expect(textOf(p, '基礎')).toMatchObject({ y: 382, h: 20 });
  });

  it('荷受職員認印と出荷係の枠 (x 572〜682 と 682〜792、y 412〜480)', () => {
    const p = page();
    expect(textOf(p, '荷受職員認印')).toMatchObject({ x: 575, y: 412, w: 104, h: 18, align: 'center' });
    expect(textOf(p, '出荷係')).toMatchObject({ x: 685, y: 412 });
    expect(rects(p)).toContainEqual({ kind: 'rect', x: 572, y: 430, w: 110, h: 50, width: 0.7 });
    expect(rects(p)).toContainEqual({ kind: 'rect', x: 682, y: 430, w: 110, h: 50, width: 0.7 });
  });

  it('文字は 5pt まで縮める (入らない文字を小さくする下限)', () => {
    for (const t of texts(page())) expect(t.minSize).toBe(5);
  });

  it('施工者名が空でも「 殿」が出る (R-N08)', () => {
    expect(texts(page(sampleNonyushoData({ sekoshaMei: '' }))).some((o) => o.text === ' 殿')).toBe(true);
  });
});
