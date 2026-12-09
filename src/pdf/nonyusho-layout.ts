// レディーミクストコンクリート納入書の紙面の組み立て (03 §2.2)。A5 横、1 伝票 1 ページ。DB も pdfkit も触らない純粋な関数。
// 単位は 1/100 インチ、文字の大きさはポイント。紙面の並び (上から): タイトル → 宛先と No.・納入年月日 → 表 → 荷受職員認印・出荷係の枠。
import type { NonyushoData } from '../domain/nonyusho/kumitate.ts';
import { line, PAPER, rect, text, type Align, type Op, type PdfDocumentOps } from './ops.ts';

const PAPER_SIZE = PAPER['a5-landscape'];
const YOHAKU_YOKO = 35;
const YOHAKU_TATE = 30;
const SERU_YOHAKU = 3;

const FONT = { title: 14, atesaki: 12, komoku: 8, midashi: 7, atai: 9 } as const;
type Moji = keyof typeof FONT;
const FONT_SIZE_MIN = 5;

const TITLE_TAKASA = 36;
const UE_GYO_TAKASA = 22;
const TITLE_ATO_SUKIMA = 4;
const HYO_MAE_SUKIMA = 8;
const GYO_TAKASA = 28;
const MIDASHI_GYO_TAKASA = 22;
const BIKO_TAKASA = 40;
const INKAN_MAE_SUKIMA = 10;
const INKAN_MIDASHI_TAKASA = 18;
const INKAN_TAKASA = 50;

const KOMOKU_HABA = 120;
const UE_KOMOKU_HABA = 90;
const UE_ATAI_HABA = 170;
const ATESAKI_SUKIMA = 20;
const ATAI_HABA = 150;
const KOMOKU2_HABA = 90;
const HATSU_CHAKU_HABA = 30;
const HATSU_JIKOKU_HABA = 90;
/** 呼び方の 5 つの列の幅の割合 (コンクリートの種類、呼び強度、スランプ、粗骨材の最大寸法、セメントの種類) */
const YOBIKATA_WARIAI = [150, 100, 100, 137, 150] as const;
const INKAN_HABA = 110;

/** 罫線の太さ。枠と、表の外枠・右上の枠 (太線) */
const KEISEN_HABA = 0.7;
const FUTOSEN_HABA = 1.6;

export const NONYUSHO_TITLE = 'レディーミクストコンクリート納入書';
const YOBIKATA_MIDASHI = ['コンクリートの種類による記号', '呼び強度', 'スランプ(cm)', '粗骨材の最大寸法(mm)', 'セメントの種類による記号'] as const;

type Seru = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };

/** 枠 (罫線あり) と、その中に書く文字。文字は左右に SERU_YOHAKU 空ける */
function waku(seru: Seru, moji: string, kind: Moji, align: Align): Op[] {
  const w = seru.right - seru.left;
  const h = seru.bottom - seru.top;
  const ops: Op[] = [rect(seru.left, seru.top, w, h, KEISEN_HABA)];
  if (moji !== '') ops.push(text({ text: moji, x: seru.left + SERU_YOHAKU, y: seru.top, w: w - SERU_YOHAKU * 2, h, align, size: FONT[kind], minSize: FONT_SIZE_MIN }));
  return ops;
}

/** 枠のない文字 */
function mojiOnly(seru: Seru, moji: string, kind: Moji, align: Align): Op[] {
  if (moji === '') return [];
  const w = seru.right - seru.left;
  return [text({ text: moji, x: seru.left + SERU_YOHAKU, y: seru.top, w: w - SERU_YOHAKU * 2, h: seru.bottom - seru.top, align, size: FONT[kind], minSize: FONT_SIZE_MIN })];
}

const box = (left: number, top: number, right: number, bottom: number): Seru => ({ left, top, right, bottom });
const joinKaisha = (kaishaMei: string, kojoMei: string): string => [kaishaMei, kojoMei].filter((s) => s !== '').join('　');

/** 項目名の枠と、右端までの値の枠 */
function komokuAtai(left: number, top: number, takasa: number, komokuHaba: number, right: number, komoku: string, atai: string): Op[] {
  return [
    ...waku(box(left, top, left + komokuHaba, top + takasa), komoku, 'komoku', 'near'),
    ...waku(box(left + komokuHaba, top, right, top + takasa), atai, 'atai', 'near'),
  ];
}

function unpanNonyuJikoku(left: number, y: number, right: number, d: NonyushoData): Op[] {
  const cells: readonly (readonly [number, string, Moji, Align])[] = [
    [KOMOKU_HABA, '運搬車番号', 'komoku', 'near'], [ATAI_HABA, d.shaBan, 'atai', 'near'], [KOMOKU2_HABA, '納入時刻', 'komoku', 'near'],
    [HATSU_CHAKU_HABA, '発', 'komoku', 'center'], [HATSU_JIKOKU_HABA, d.hatsuJikoku, 'atai', 'center'], [HATSU_CHAKU_HABA, '着', 'komoku', 'center'],
    [Number.POSITIVE_INFINITY, d.chakuJikoku, 'atai', 'center'],
  ];
  let x = left;
  return cells.flatMap(([haba, moji, kind, align]) => {
    const r = Number.isFinite(haba) ? x + haba : right;
    const ops = waku(box(x, y, r, y + GYO_TAKASA), moji, kind, align);
    x = r;
    return ops;
  });
}

function nonyuYoseki(left: number, y: number, right: number, d: NonyushoData): Op[] {
  const x2 = left + KOMOKU_HABA + ATAI_HABA;
  return [
    ...waku(box(left, y, left + KOMOKU_HABA, y + GYO_TAKASA), '納入容積', 'komoku', 'near'),
    ...waku(box(left + KOMOKU_HABA, y, x2, y + GYO_TAKASA), d.nonyuYoseki, 'atai', 'near'),
    ...waku(box(x2, y, x2 + KOMOKU2_HABA, y + GYO_TAKASA), '累計', 'komoku', 'near'),
    ...waku(box(x2 + KOMOKU2_HABA, y, right, y + GYO_TAKASA), d.ruikei, 'atai', 'near'),
  ];
}

/** 項目名 (高さいっぱい) と、右に並べる列 (見出しと値の 2 段) */
function nidanHyo(left: number, y: number, right: number, komoku: string, retsu: readonly { midashi: string; atai: string; haba: number }[], atai: Align): Op[] {
  const takasa = MIDASHI_GYO_TAKASA + GYO_TAKASA;
  const total = retsu.reduce((sum, r) => sum + r.haba, 0);
  const area = right - left - KOMOKU_HABA;
  let x = left + KOMOKU_HABA;
  const ops = waku(box(left, y, left + KOMOKU_HABA, y + takasa), komoku, 'komoku', 'near');
  retsu.forEach((r, i) => {
    // 最後の列は右端まで (割合の足し算の誤差で右端からずれないように)
    const rr = i === retsu.length - 1 ? right : x + (area * r.haba) / total;
    ops.push(...waku(box(x, y, rr, y + MIDASHI_GYO_TAKASA), r.midashi, 'midashi', 'center'));
    ops.push(...waku(box(x, y + MIDASHI_GYO_TAKASA, rr, y + takasa), r.atai, 'atai', atai));
    x = rr;
  });
  return ops;
}

function yobikata(left: number, y: number, right: number, d: NonyushoData): Op[] {
  const atai = [d.yobikataKigo, d.yobiKyodo, d.slump, d.saidaiSunpo, d.cementKigo];
  return nidanHyo(left, y, right, '呼び方', YOBIKATA_MIDASHI.map((midashi, i) => ({ midashi, atai: atai[i] ?? '', haba: YOBIKATA_WARIAI[i] ?? 1 })), 'center');
}

function haigoHyo(left: number, y: number, right: number, d: NonyushoData): Op[] {
  return nidanHyo(left, y, right, '配合表(kg/m³)', d.haigoRetsu.map((r) => ({ midashi: r.midashi, atai: r.atai, haba: 1 })), 'far');
}

function hi(left: number, y: number, right: number, d: NonyushoData): Op[] {
  const kumi = [
    ['水セメント比(%)', d.mizuCementHi], ['水結合材比(%)', d.mizuKetsugozaiHi], ['細骨材率(%)', d.saikotsuzaiRitsu], ['スラッジ固形分率(%)', d.sludgeKokeibunRitsu],
  ] as const;
  const haba = (right - left) / kumi.length;
  return kumi.flatMap(([komoku, atai], i) => {
    const x = left + haba * i;
    const r = i === kumi.length - 1 ? right : left + haba * (i + 1);
    return [
      ...waku(box(x, y, x + KOMOKU_HABA, y + GYO_TAKASA), komoku, 'komoku', 'near'),
      ...waku(box(x + KOMOKU_HABA, y, r, y + GYO_TAKASA), atai, 'atai', 'far'),
    ];
  });
}

function biko(left: number, y: number, right: number, d: NonyushoData): Op[] {
  const gyoTakasa = BIKO_TAKASA / Math.max(1, d.biko.length);
  return [
    ...waku(box(left, y, left + KOMOKU_HABA, y + BIKO_TAKASA), '備考', 'komoku', 'near'),
    ...waku(box(left + KOMOKU_HABA, y, right, y + BIKO_TAKASA), '', 'atai', 'near'),
    ...d.biko.flatMap((b, i) => mojiOnly(box(left + KOMOKU_HABA, y + gyoTakasa * i, right, y + gyoTakasa * (i + 1)), b, 'atai', 'near')),
  ];
}

function inkan(left: number, top: number, midashi: string): Op[] {
  return [
    ...waku(box(left, top, left + INKAN_HABA, top + INKAN_MIDASHI_TAKASA), midashi, 'komoku', 'center'),
    ...waku(box(left + INKAN_HABA * 0, top + INKAN_MIDASHI_TAKASA, left + INKAN_HABA, top + INKAN_MIDASHI_TAKASA + INKAN_TAKASA), '', 'atai', 'center'),
  ];
}

/** 1 伝票分の納入書。A5 横 1 ページ */
export function nonyushoDocument(d: NonyushoData): PdfDocumentOps {
  const left = YOHAKU_YOKO;
  const right = PAPER_SIZE.width - YOHAKU_YOKO;
  const top = YOHAKU_TATE;
  const titleBottom = top + TITLE_TAKASA;

  const ueTop = titleBottom + TITLE_ATO_SUKIMA;
  const ueLeft = right - UE_KOMOKU_HABA - UE_ATAI_HABA;
  const ueBottom = ueTop + UE_GYO_TAKASA * 2;
  const atesaki = box(left, ueTop, ueLeft - ATESAKI_SUKIMA, ueBottom);

  const hyoTop = ueBottom + HYO_MAE_SUKIMA;
  const row = (n: number): number => hyoTop + GYO_TAKASA * n;
  const yobikataTop = row(4);
  const haigoTop = yobikataTop + MIDASHI_GYO_TAKASA + GYO_TAKASA;
  const hiTop = haigoTop + MIDASHI_GYO_TAKASA + GYO_TAKASA;
  const bikoTop = hiTop + GYO_TAKASA;
  const hyoBottom = bikoTop + BIKO_TAKASA;
  const inkanTop = hyoBottom + INKAN_MAE_SUKIMA;

  const ops: Op[] = [
    ...mojiOnly(box(left, top, right, titleBottom), NONYUSHO_TITLE, 'title', 'center').map((o) => (o.kind === 'text' ? { ...o, x: left, w: right - left } : o)),
    ...komokuAtai(ueLeft, ueTop, UE_GYO_TAKASA, UE_KOMOKU_HABA, right, 'No.', d.denpyoNo),
    ...komokuAtai(ueLeft, ueTop + UE_GYO_TAKASA, UE_GYO_TAKASA, UE_KOMOKU_HABA, right, '納入年月日', d.nonyuBi),
    ...mojiOnly(atesaki, d.atesaki, 'atesaki', 'near'),
    ...komokuAtai(left, hyoTop, GYO_TAKASA, KOMOKU_HABA, right, '製造会社名・工場名', joinKaisha(d.kaishaMei, d.kojoMei)),
    ...komokuAtai(left, row(1), GYO_TAKASA, KOMOKU_HABA, right, '納入場所', d.nonyuBasho),
    ...unpanNonyuJikoku(left, row(2), right, d),
    ...nonyuYoseki(left, row(3), right, d),
    ...yobikata(left, yobikataTop, right, d),
    ...haigoHyo(left, haigoTop, right, d),
    ...hi(left, hiTop, right, d),
    ...biko(left, bikoTop, right, d),
    ...inkan(right - INKAN_HABA * 2, inkanTop, '荷受職員認印'),
    ...inkan(right - INKAN_HABA, inkanTop, '出荷係'),
    // 表と右上の枠は太線で囲む。宛先には下線を引く
    rect(left, hyoTop, right - left, hyoBottom - hyoTop, FUTOSEN_HABA),
    rect(ueLeft, ueTop, right - ueLeft, ueBottom - ueTop, FUTOSEN_HABA),
    line(atesaki.left, atesaki.bottom, atesaki.right, atesaki.bottom, KEISEN_HABA),
  ];
  return { paper: 'a5-landscape', pages: [ops] };
}
