import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openSync } from 'fontkit';
import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { extractPdfText } from './pdf-text.ts';

const FONT_FILE = new URL('../../assets/fonts/ipag.ttf', import.meta.url);
const FONT_PATH = fileURLToPath(FONT_FILE);
const LICENSE_FILE = new URL('../../assets/fonts/IPA_Font_License_Agreement_v1.0.txt', import.meta.url);

// NOTICE に書いた SHA-256。フォントを差し替える・書き換えると、このテストが落ちる (IPA ライセンス 3 条 2 項: 改変なしで再配布)
const IPAG_SHA256 = '503af4a8b84d1079b8e2e358dc7f7a7fb8cb7a1f212f35eaef6782dbfc75a55e';
const LICENSE_SHA256 = '4c84dd528ec3044638ec346fc1ee27cd1eb95dfc04cbc6a881b3ca7a7f517e54';

const sha256 = (file: URL): string => createHash('sha256').update(readFileSync(file)).digest('hex');

// 帳票に出す記号 (設計書 9 章 P7、6.5 節)
const SYMBOLS = '①②③m³〔〕±÷×％';
const SAMPLE = '単位量計量印字記録 レディーミクストコンクリート納入書 合格 不合格 殿 施工者名 現場名 配合番号 容積割増';

describe('同梱した IPAゴシック (assets/fonts/ipag.ttf)', () => {
  it('IPA 配布物のままで、改変されていない (SHA-256)', () => {
    expect(sha256(FONT_FILE)).toBe(IPAG_SHA256);
    expect(sha256(LICENSE_FILE)).toBe(LICENSE_SHA256);
  });

  it('IPAGothic 003.03 である', () => {
    const font = openSync(FONT_PATH);
    expect(font.familyName).toBe('IPAGothic');
    expect(font.version).toContain('003.03');
  });

  it('丸数字、m³、〔〕、±、帳票で使う日本語の字形がある', () => {
    const font = openSync(FONT_PATH);
    const missing = [...new Set([...SYMBOLS, ...SAMPLE])].filter((c) => c !== ' ' && !font.hasGlyphForCodePoint(c.codePointAt(0) ?? 0));
    expect(missing).toEqual([]);
  });

  it('pdfkit で日本語と記号を描いた PDF から、同じ文字を取り出せる', async () => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({ size: 'A4', margin: 0 });
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const done = new Promise<void>((resolve) => doc.on('end', resolve));
    doc.registerFont('ipag', FONT_PATH);
    doc.font('ipag').fontSize(10).text(SYMBOLS, 40, 40, { lineBreak: false }).text(SAMPLE, 40, 60, { lineBreak: false });
    doc.end();
    await done;

    const bytes = Buffer.concat(chunks);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const { pageCount, pages } = await extractPdfText(bytes);
    expect(pageCount).toBe(1);
    expect(pages[0]).toContain(SYMBOLS);
    expect(pages[0]).toContain(SAMPLE);
  });
});
