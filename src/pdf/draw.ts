// 表示リスト (ops.ts) を pdfkit で描く薄い層。レイアウトの計算はここに置かない (純粋な layout の関数が作った座標をそのまま描く)。
// 表示リストの単位 (1/100 インチ) をポイントに直して描く。
import type { LineOp, Op, RectOp, TextOp } from './ops.ts';

/** 1/100 インチ → ポイント */
const PT = 0.72;
/** 太字は、文字を同じ色の線でなぞって太くする (IPAゴシックに太字がないため)。線の太さはポイント */
const BOLD_STROKE = 0.35;
/** 文字を囲む枠 (不合格)。文字との間 1.5、線の太さ 1 (1/100 インチ。03 §1.5) */
const BOX_GAP = 1.5;
const BOX_LINE = 1;
const DASH = [2, 2] as const;

export const FONT_NAME = 'ipag';

function drawLine(doc: PDFKit.PDFDocument, o: LineOp): void {
  doc.save().lineWidth(o.width * PT).strokeColor('black');
  if (o.dashed) doc.dash(DASH[0] * PT, { space: DASH[1] * PT });
  doc.moveTo(o.x1 * PT, o.y1 * PT).lineTo(o.x2 * PT, o.y2 * PT).stroke().restore();
}

function drawRect(doc: PDFKit.PDFDocument, o: RectOp): void {
  doc.save().lineWidth(o.width * PT).strokeColor('black').rect(o.x * PT, o.y * PT, o.w * PT, o.h * PT).stroke().restore();
}

/** 幅 (ポイント) に入る文字の大きさ。入らなければ縮める。minSize が 0 なら下限なし */
function fitSize(doc: PDFKit.PDFDocument, o: TextOp, width: number): number {
  doc.fontSize(o.size);
  const haba = doc.widthOfString(o.text);
  if (haba <= width || haba <= 0) return o.size;
  const shrunk = (o.size * width) / haba;
  return o.minSize > 0 ? Math.max(o.minSize, shrunk) : shrunk;
}

function drawText(doc: PDFKit.PDFDocument, o: TextOp): void {
  const w = o.w * PT;
  const size = fitSize(doc, o, w);
  doc.fontSize(size);
  const haba = doc.widthOfString(o.text);
  const takasa = doc.currentLineHeight(false);
  const x = o.x * PT + (o.align === 'near' ? 0 : o.align === 'center' ? (w - haba) / 2 : w - haba);
  const y = o.y * PT + (o.h * PT - takasa) / 2;
  doc.save().fillColor('black');
  if (o.bold) {
    doc.strokeColor('black').lineWidth(BOLD_STROKE).text(o.text, x, y, { lineBreak: false, fill: true, stroke: true });
  } else {
    doc.text(o.text, x, y, { lineBreak: false });
  }
  doc.restore();
  if (o.box) {
    const gap = BOX_GAP * PT;
    doc.save().lineWidth(BOX_LINE * PT).strokeColor('black').rect(x - gap, y - gap, haba + gap * 2, takasa + gap * 2).stroke().restore();
  }
}

export function drawOp(doc: PDFKit.PDFDocument, op: Op): void {
  if (op.kind === 'line') drawLine(doc, op);
  else if (op.kind === 'rect') drawRect(doc, op);
  else drawText(doc, op);
}

