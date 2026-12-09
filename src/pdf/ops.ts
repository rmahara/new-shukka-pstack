// 紙面の組み立ての結果 (表示リスト)。純粋なレイアウト関数が作り、描画 (draw.ts) が pdfkit で描く。
// 座標と線の太さは 1/100 インチ (旧の PrintDocument の単位。設計書 6.5)、文字の大きさはポイント。

export type Align = 'near' | 'center' | 'far';

/** 矩形の中に 1 行で書く (縦は中央)。幅に入らなければ minSize まで小さくして入れる (03 §3) */
export type TextOp = {
  readonly kind: 'text';
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly align: Align;
  readonly size: number;
  readonly minSize: number;
  /** 太字 (IPAゴシックに太字がないので、描くときに縁取りで太くする) */
  readonly bold: boolean;
  /** 書いた文字を枠で囲む (不合格。03 §1.5) */
  readonly box: boolean;
};

export type LineOp = {
  readonly kind: 'line';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly width: number;
  /** 点線 (破線パターン 2・2。03 §1.5) */
  readonly dashed: boolean;
};

export type RectOp = {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly width: number;
};

export type Op = TextOp | LineOp | RectOp;

/** 1 ページ分の表示リスト。描く順 */
export type PageOps = readonly Op[];

/** 用紙。A4 縦 (827 × 1169) と A5 横 (827 × 583)。1/100 インチ */
export const PAPER = {
  'a4-portrait': { width: 827, height: 1169 },
  'a5-landscape': { width: 827, height: 583 },
} as const;

export type Paper = keyof typeof PAPER;

export type PdfDocumentOps = { readonly paper: Paper; readonly pages: readonly PageOps[] };

export const text = (o: Pick<TextOp, 'text' | 'x' | 'y' | 'w' | 'h' | 'align' | 'size'> & Partial<Pick<TextOp, 'minSize' | 'bold' | 'box'>>): TextOp => ({
  kind: 'text', minSize: 5, bold: false, box: false, ...o,
});

export const line = (x1: number, y1: number, x2: number, y2: number, width: number, dashed = false): LineOp => ({ kind: 'line', x1, y1, x2, y2, width, dashed });

export const rect = (x: number, y: number, w: number, h: number, width: number): RectOp => ({ kind: 'rect', x, y, w, h, width });

/**
 * 文字の幅の見積り (1/100 インチ)。旧と同じ「半角 0.5 文字、それ以外 1 文字」(03 §1.5、設計書 6.5)。
 * 半角は ' '〜'~' と半角カナ。実測は描くときに行う。
 */
export function suiteiHaba(moji: string, fontSize: number): number {
  const mojiSu = [...moji].reduce((sum, c) => sum + (isHankaku(c) ? 0.5 : 1), 0);
  return (mojiSu * fontSize) / 72 * 100;
}

function isHankaku(c: string): boolean {
  return (c >= ' ' && c <= '~') || (c >= '｡' && c <= 'ﾟ');
}
