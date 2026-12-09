import { describe, expect, it } from 'vitest';
import { KEISAN_SHIKI } from '../../src/pdf/keisan-shiki.ts';
import { nonyushoDocument } from '../../src/pdf/nonyusho-layout.ts';
import { renderPdf } from '../../src/pdf/render.ts';
import { tanniryoDocument } from '../../src/pdf/tanniryo-layout.ts';
import { extractPdfText } from './pdf-text.ts';
import { sampleDenpyo, sampleNonyushoData, withBatches } from './sample.ts';

const OPTIONS = { kaishaMei: '架空生コンクリート株式会社', saKeta: 0, kijunInji: true } as const;

describe('PDF の生成 (pdfkit + IPAゴシック)', () => {
  it('単位量計量印字記録: %PDF で始まり、1 ページ。日本語と数字を取り出せる', async () => {
    const bytes = await renderPdf(tanniryoDocument([sampleDenpyo()], OPTIONS), '単位量計量印字記録');
    expect(Buffer.from(bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    const { pageCount, pages } = await extractPdfText(bytes);
    expect(pageCount).toBe(1);
    const t = pages[0] ?? '';
    for (const s of ['単位量計量印字記録', '架空建設', '市民ホール新築', 'A04163', '302.4', '136.72', '868.3', '±3%', '合格', 'kg/m3', '08:12', '08:16', KEISAN_SHIKI[0] ?? '']) {
      expect(t, s).toContain(s);
    }
  });

  it('バッチ 4 つなら計算式の説明が次のページで、2 ページ', async () => {
    const bytes = await renderPdf(tanniryoDocument([sampleDenpyo(withBatches(4))], OPTIONS), '単位量計量印字記録');
    const { pageCount, pages } = await extractPdfText(bytes);
    expect(pageCount).toBe(2);
    expect(pages[1]).toContain('（つづき）');
    expect(pages[1]).toContain(KEISAN_SHIKI[21] ?? '');
  });

  it('納入書: 1 ページ。殿、m³ (U+00B3)、配合表の値を取り出せる', async () => {
    const bytes = await renderPdf(nonyushoDocument(sampleNonyushoData()), '納入書');
    expect(Buffer.from(bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    const { pageCount, pages } = await extractPdfText(bytes);
    expect(pageCount).toBe(1);
    const t = pages[0] ?? '';
    for (const s of ['レディーミクストコンクリート納入書', '架空建設株式会社 殿', '3.75 m³', '配合表(kg/m³)', '302', '172.0', '57.0', '荷受職員認印']) {
      expect(t, s).toContain(s);
    }
  });

  it('ページのない表示リストは作らない', async () => {
    await expect(renderPdf({ paper: 'a4-portrait', pages: [] }, 'x')).rejects.toThrow();
  });
});
