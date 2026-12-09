// 表示リストから PDF のバイト列を作る。フォントは同梱の IPAゴシック (assets/fonts/ipag.ttf。NOTICE 参照)。
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { drawOp, FONT_NAME } from './draw.ts';
import { PAPER, type PdfDocumentOps } from './ops.ts';

const FONT_PATH = fileURLToPath(new URL('../../assets/fonts/ipag.ttf', import.meta.url));
const PT = 0.72;

/** PDF のバイト列を作る。ページがなければ作らない (呼ぶ側が先に 0 件を扱う) */
export function renderPdf(ops: PdfDocumentOps, title: string): Promise<Uint8Array> {
  if (ops.pages.length === 0) return Promise.reject(new Error('PDF のページがありません'));
  const paper = PAPER[ops.paper];
  const doc = new PDFDocument({
    size: [paper.width * PT, paper.height * PT], margin: 0, autoFirstPage: false, compress: true, info: { Title: title, Producer: 'new-shukka' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  doc.registerFont(FONT_NAME, FONT_PATH);
  for (const page of ops.pages) {
    doc.addPage();
    doc.font(FONT_NAME);
    for (const op of page) drawOp(doc, op);
  }
  doc.end();
  return done;
}
