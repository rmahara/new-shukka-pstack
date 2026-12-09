// テスト専用: PDF から文字を取り出す (pdfjs-dist)。ページごとの文字と、ページ数を返す。
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export type PdfText = { readonly pageCount: number; readonly pages: readonly string[] };

export async function extractPdfText(bytes: Uint8Array): Promise<PdfText> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join('\n'));
  }
  const pageCount = doc.numPages;
  await task.destroy();
  return { pageCount, pages };
}
