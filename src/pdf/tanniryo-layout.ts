// 単位量計量印字記録の紙面の組み立て (03 §1.5)。A4 縦。DB も pdfkit も触らない純粋な関数。
// 単位はすべて 1/100 インチ (旧の PrintDocument の単位。設計書 6.5)、文字の大きさはポイント。
// 紙面の並び (上から): タイトル → ヘッダー (4 行) → 列見出し (材料の名前とビン記号の 2 段) → 表の行 → 計算式の説明。
// 行が多いときは行の高さと文字を TATE_BAIRITSU_MIN まで縮め、それでも入らないときはブロックの切れ目で次のページに送る
// (1 ページに入らないほど大きいブロックだけは、ブロックの途中で送る)。
import type { SaKeta } from '../domain/primitives.ts';
import type { TanniryoDenpyo } from '../domain/tanniryo/denpyo.ts';
import { KEISAN_SHIKI } from './keisan-shiki.ts';
import { line, PAPER, rect, suiteiHaba, text, type Op, type PageOps, type PdfDocumentOps } from './ops.ts';
import { tanniryoGyo, tanniryoHeaderKomoku, TITLE, type InjiGyo, type Ketsugo, type Retsu, type Shubetsu } from './tanniryo-gyo.ts';

export const A4 = PAPER['a4-portrait'];
const YOHAKU_YOKO = 40;
const YOHAKU_TATE = 35;

const TITLE_FONT_SIZE = 14;
const HEADER_FONT_SIZE = 9;
const HONBUN_FONT_SIZE = 8;
const HONBUN_FONT_SIZE_MIN = 5;
const SHIKI_FONT_SIZE = 7;

const TITLE_TAKASA = 36;
const HEADER_GYO_TAKASA = 16;
const HEADER_GYO_SU = 4;
const HEADER_ATO_SUKIMA = 6;
const MIDASHI_TAKASA = 30;
const GYO_TAKASA = 13.5;
/** 行が多いとき、行の高さと文字をこの割合まで縮める */
const TATE_BAIRITSU_MIN = 0.8;

const ZAIRYO_HABA = 160;
const TANNI_HABA = 34;
const BATCH_HABA = 18;
const RETSU_HABA_MAX = 72;
const SERU_YOHAKU = 3;
const HEADER_KOMOKU_HABA = 56;

const SHIKI_GYO_TAKASA = 11;
const SHIKI_MIDASHI_TAKASA = 14;
const SHIKI_ATO_SUKIMA = 8;
const SHIKI_RETSU_SU = 2;

/** 罫線の太さ。外枠と列見出しの下、ブロックと欄の区切り、ブロックの中の行の区切り (点線) */
const WAKU_HABA = 1.2;
const SEN_HABA = 0.6;
const TENSEN_HABA = 0.4;
const FUGOKAKU = '不合格';
const TSUZUKI = '（つづき）';
const GOSA = 0.01;

export type Rect = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number; readonly width: number; readonly height: number };

const rectOf = (left: number, top: number, width: number, height: number): Rect => ({ left, top, right: left + width, bottom: top + height, width, height });

/** 表の 1 行の位置 */
export type GyoIchi = {
  readonly gyoNo: number;
  readonly blockNo: number;
  readonly blockNaiNo: number;
  /** その伝票の中のページ (0 始まり) */
  readonly pageNo: number;
  readonly top: number;
  readonly takasa: number;
  readonly bottom: number;
};

export type TanniryoPlan = {
  readonly naka: Rect;
  readonly titleRect: Rect;
  readonly headerRect: Rect;
  readonly midashiRect: Rect;
  readonly tanniX: number;
  readonly batchX: number;
  readonly retsuX: readonly number[];
  readonly retsuHaba: number;
  readonly hyoRight: number;
  readonly retsuMidashiFontSize: number;
  readonly honbunFontSize: number;
  readonly tateBairitsu: number;
  readonly gyo: readonly GyoIchi[];
  /** 計算式の説明だけのページも含む */
  readonly pageSu: number;
  readonly hyoPageSu: number;
  /** 計算式の説明を置くページ (0 始まり)。置かなければ -1 */
  readonly shikiPageNo: number;
  readonly shikiRect: Rect;
  readonly hyoBottom: readonly number[];
  readonly blockSu: number;
};

/** ブロックの判別。差・合否判定基準・合否判定の 3 行は同じブロック */
const blockKey = (s: Shubetsu): Shubetsu => (s === 'kijun' || s === 'hantei' ? 'sa' : s);

function makeBlockNo(gyo: readonly { readonly shubetsu: Shubetsu }[]): readonly number[] {
  const no: number[] = [];
  gyo.forEach((g, i) => {
    const prev = gyo[i - 1];
    no.push(prev === undefined ? 0 : (no[i - 1] ?? 0) + (blockKey(prev.shubetsu) === blockKey(g.shubetsu) ? 0 : 1));
  });
  return no;
}

/** 行の位置。ブロックがページの残りに入らないときは次のページの先頭から置く。大きすぎるブロックはページの下端まで置いて続ける */
function makeGyoIchi(blockNo: readonly number[], top: number, bottom: number, takasa: number): { gyo: readonly GyoIchi[]; hyoBottom: readonly number[] } {
  const gyo: GyoIchi[] = [];
  const hyoBottom: number[] = [];
  let y = top;
  let page = 0;
  let i = 0;
  const nextPage = (): void => {
    hyoBottom.push(y);
    page += 1;
    y = top;
  };
  while (i < blockNo.length) {
    const first = blockNo[i];
    let blockSu = 0;
    while (blockNo[i + blockSu] === first) blockSu += 1;
    if (y > top && y + blockSu * takasa > bottom + GOSA) nextPage();
    for (let j = 0; j < blockSu; j++, i++) {
      if (y > top && y + takasa > bottom + GOSA) nextPage();
      gyo.push({ gyoNo: i, blockNo: first ?? 0, blockNaiNo: j, pageNo: page, top: y, takasa, bottom: y + takasa });
      y += takasa;
    }
  }
  if (gyo.length > 0) hyoBottom.push(y);
  return { gyo, hyoBottom };
}

/** 文字が列の幅に入るための倍率 (1 以下) */
function yokoBairitsu(moji: readonly string[], retsuHaba: number): number {
  const haba = retsuHaba - SERU_YOHAKU * 2;
  const saidai = Math.max(0, ...moji.map((s) => suiteiHaba(s, HONBUN_FONT_SIZE)));
  return saidai <= haba || saidai <= 0 ? 1 : haba / saidai;
}

/** 計算式の説明の位置。表の最後のページの表の下に入ればそこに、入らなければ次のページの列見出しの位置から置く */
function makeShiki(naka: Rect, pageTop: number, hyoBottom: number, hyoPageSu: number, shikiSu: number): { pageNo: number; rect: Rect } {
  if (shikiSu <= 0) return { pageNo: -1, rect: rectOf(0, 0, 0, 0) };
  const takasa = SHIKI_MIDASHI_TAKASA + Math.ceil(shikiSu / SHIKI_RETSU_SU) * SHIKI_GYO_TAKASA;
  const top = hyoBottom + SHIKI_ATO_SUKIMA;
  return top + takasa <= naka.bottom + GOSA
    ? { pageNo: hyoPageSu - 1, rect: rectOf(naka.left, top, naka.width, takasa) }
    : { pageNo: hyoPageSu, rect: rectOf(naka.left, pageTop, naka.width, takasa) };
}

/** A4 縦で、伝票 1 つ分の紙面の位置を計算する */
export function planTanniryo(gyo: readonly { readonly shubetsu: Shubetsu; readonly atai?: readonly string[] }[], retsu: readonly Pick<Retsu, 'midashi' | 'kigo'>[], shikiSu: number): TanniryoPlan {
  const naka = rectOf(YOHAKU_YOKO, YOHAKU_TATE, A4.width - YOHAKU_YOKO * 2, A4.height - YOHAKU_TATE * 2);
  const titleRect = rectOf(naka.left, naka.top, naka.width, TITLE_TAKASA);
  const headerRect = rectOf(naka.left, titleRect.bottom, naka.width, HEADER_GYO_TAKASA * HEADER_GYO_SU);

  const retsuLeft = naka.left + ZAIRYO_HABA + TANNI_HABA + BATCH_HABA;
  const retsuHaba = retsu.length === 0 ? RETSU_HABA_MAX : Math.min(RETSU_HABA_MAX, (naka.right - retsuLeft) / retsu.length);
  const retsuX = retsu.map((_, i) => retsuLeft + retsuHaba * i);
  const hyoRight = retsuLeft + retsuHaba * retsu.length;
  const midashiTop = headerRect.bottom + HEADER_ATO_SUKIMA;
  const midashiRect = rectOf(naka.left, midashiTop, hyoRight - naka.left, MIDASHI_TAKASA);

  const blockNo = makeBlockNo(gyo);
  const aki = naka.bottom - midashiRect.bottom;
  const hitsuyo = gyo.length * GYO_TAKASA;
  const tateBairitsu = hitsuyo <= aki ? 1 : Math.max(TATE_BAIRITSU_MIN, aki / hitsuyo);
  const yoko = yokoBairitsu(gyo.flatMap((g) => g.atai ?? []), retsuHaba);
  const { gyo: gyoIchi, hyoBottom } = makeGyoIchi(blockNo, midashiRect.bottom, naka.bottom, GYO_TAKASA * tateBairitsu);
  const hyoPageSu = Math.max(1, hyoBottom.length);
  const saigo = hyoBottom.at(-1) ?? midashiRect.bottom;
  const shiki = makeShiki(naka, midashiRect.top, saigo, hyoPageSu, shikiSu);

  return {
    naka, titleRect, headerRect, midashiRect,
    tanniX: naka.left + ZAIRYO_HABA, batchX: naka.left + ZAIRYO_HABA + TANNI_HABA,
    retsuX, retsuHaba, hyoRight,
    retsuMidashiFontSize: HONBUN_FONT_SIZE * yokoBairitsu(retsu.flatMap((r) => [r.midashi, r.kigo]), retsuHaba),
    honbunFontSize: Math.max(HONBUN_FONT_SIZE_MIN, HONBUN_FONT_SIZE * Math.min(tateBairitsu, yoko)),
    tateBairitsu, gyo: gyoIchi,
    pageSu: Math.max(hyoPageSu, shiki.pageNo + 1), hyoPageSu, shikiPageNo: shiki.pageNo, shikiRect: shiki.rect,
    hyoBottom: hyoBottom.length === 0 ? [midashiRect.bottom] : hyoBottom,
    blockSu: blockNo.length === 0 ? 0 : (blockNo.at(-1) ?? 0) + 1,
  };
}

export type TanniryoDocumentOptions = {
  /** 右上に印字する会社名 (設定の会社名) */
  readonly kaishaMei: string;
  readonly saKeta: SaKeta;
  /** false なら「合否判定基準」の行を印字しない */
  readonly kijunInji: boolean;
};

type Page = { readonly denpyo: TanniryoDenpyo; readonly pageNo: number; readonly kekkaPage: number };

function titleOps(plan: TanniryoPlan, kaishaMei: string, page: Page): Op[] {
  const r = plan.titleRect;
  const han = r.height / 2;
  return [
    text({ text: TITLE + (page.kekkaPage > 0 ? TSUZUKI : ''), x: r.left, y: r.top, w: r.width, h: r.height, align: 'center', size: TITLE_FONT_SIZE }),
    text({ text: `P. ${page.pageNo}`, x: r.left, y: r.top, w: r.width, h: han, align: 'far', size: HEADER_FONT_SIZE }),
    text({ text: kaishaMei, x: r.left, y: r.top + han, w: r.width, h: han, align: 'far', size: HEADER_FONT_SIZE }),
  ].filter((o) => o.text !== '');
}

function headerOps(plan: TanniryoPlan, denpyo: TanniryoDenpyo): Op[] {
  return tanniryoHeaderKomoku(denpyo).flatMap((k) => {
    const left = plan.naka.left + plan.naka.width * k.hidari;
    const right = plan.naka.left + plan.naka.width * k.migi;
    const top = plan.headerRect.top + HEADER_GYO_TAKASA * k.gyo;
    return [
      text({ text: k.mei, x: left, y: top, w: HEADER_KOMOKU_HABA, h: HEADER_GYO_TAKASA, align: 'near', size: HEADER_FONT_SIZE }),
      text({ text: k.atai, x: left + HEADER_KOMOKU_HABA, y: top, w: right - SERU_YOHAKU - (left + HEADER_KOMOKU_HABA), h: HEADER_GYO_TAKASA, align: 'near', size: HEADER_FONT_SIZE }),
    ].filter((o) => o.text !== '');
  });
}

function retsuMidashiOps(plan: TanniryoPlan, retsu: readonly Retsu[]): Op[] {
  const m = plan.midashiRect;
  const label = (t: string, x: number, w: number): Op => text({ text: t, x, y: m.top, w, h: m.height, align: 'center', size: plan.honbunFontSize, minSize: t === '材料' ? HONBUN_FONT_SIZE_MIN : 0 });
  const dan = m.height / 2;
  return [
    label('材料', m.left, plan.tanniX - m.left),
    label('単位', plan.tanniX, plan.batchX - plan.tanniX),
    label('ﾊﾞｯﾁ', plan.batchX, (plan.retsuX[0] ?? plan.hyoRight) - plan.batchX),
    // 見積りより実際の幅が広いときも隣の列に出さないよう、表の文字の下限を使わずに縮める
    ...retsu.flatMap((r, i) => [r.midashi, r.kigo].map((t, d) => text({
      text: t, x: (plan.retsuX[i] ?? 0) + SERU_YOHAKU, y: m.top + dan * d, w: plan.retsuHaba - SERU_YOHAKU * 2, h: dan, align: 'center', size: plan.retsuMidashiFontSize, minSize: 0,
    }))),
  ];
}

/** 表の行 (このページの分)。見出しは前の行と違うときとブロックの先頭、ページの先頭の行だけ書く */
function hyoOps(plan: TanniryoPlan, gyo: readonly InjiGyo[], ketsugo: readonly Ketsugo[], kekkaPage: number): Op[] {
  const size = plan.honbunFontSize;
  const rows = plan.gyo.filter((g) => g.pageNo === kekkaPage);
  return rows.flatMap((ichi, n) => {
    const g = gyo[ichi.gyoNo];
    if (g === undefined) return [];
    const prev = n === 0 ? undefined : gyo[(rows[n - 1] as GyoIchi).gyoNo];
    const base = { y: ichi.top, h: ichi.takasa, size };
    const ops: Op[] = [];
    if (prev === undefined || prev.daimidashi !== g.daimidashi || ichi.blockNaiNo === 0) {
      ops.push(text({ text: g.daimidashi, x: plan.naka.left + SERU_YOHAKU, w: ZAIRYO_HABA - SERU_YOHAKU * 2, align: 'near', ...base }));
    }
    ops.push(text({ text: g.shomidashi, x: plan.naka.left + SERU_YOHAKU, w: ZAIRYO_HABA - SERU_YOHAKU * 2, align: 'far', ...base }));
    ops.push(text({ text: g.tanni, x: plan.tanniX + SERU_YOHAKU / 2, w: TANNI_HABA - SERU_YOHAKU, align: 'center', minSize: 0, ...base }));
    ops.push(text({ text: g.batchNo === null ? '' : String(g.batchNo), x: plan.batchX + SERU_YOHAKU / 2, w: BATCH_HABA - SERU_YOHAKU, align: 'far', ...base }));
    g.atai.forEach((atai, i) => {
      const k = g.ketsugo ? ketsugo.find((x) => x.kaishi <= i && i < x.kaishi + x.su) : undefined;
      if (k !== undefined && k.kaishi !== i) return;
      const x = (plan.retsuX[i] ?? 0) + SERU_YOHAKU;
      const w = plan.retsuHaba * (k?.su ?? 1) - SERU_YOHAKU * 2;
      const fugokaku = g.shubetsu === 'hantei' && atai === FUGOKAKU;
      ops.push(text({ text: atai, x, w, align: k === undefined ? 'far' : 'center', bold: fugokaku, box: fugokaku, ...base }));
    });
    return ops.filter((o) => o.kind !== 'text' || o.text !== '');
  });
}

/** 罫線。外枠と列見出しの下、〔A〕の上と q の上は太線、ブロックの区切りと欄の区切りは細線、ブロックの中の行の区切りは点線。結合の範囲の中に縦線は引かない */
function keisenOps(plan: TanniryoPlan, gyo: readonly InjiGyo[], ketsugo: readonly Ketsugo[], kekkaPage: number): Op[] {
  const left = plan.naka.left;
  const right = plan.hyoRight;
  const top = plan.midashiRect.top;
  const bottom = plan.hyoBottom[Math.min(kekkaPage, plan.hyoBottom.length - 1)] ?? plan.midashiRect.bottom;
  const rows = plan.gyo.filter((g) => g.pageNo === kekkaPage);
  const ops: Op[] = [];

  rows.slice(0, -1).forEach((row, n) => {
    const next = rows[n + 1] as GyoIchi;
    const tsugi = gyo[next.gyoNo]?.shubetsu;
    const kugiri = (tsugi === 'tanniA' || tsugi === 'gyakuYoryoHenko') && gyo[row.gyoNo]?.shubetsu !== tsugi;
    const sakai = next.blockNo !== row.blockNo;
    ops.push(line(left, row.bottom, right, row.bottom, kugiri ? WAKU_HABA : sakai ? SEN_HABA : TENSEN_HABA, !kugiri && !sakai));
  });

  for (const x of [plan.tanniX, plan.batchX, plan.retsuX[0] ?? right]) ops.push(line(x, top, x, bottom, SEN_HABA));
  plan.retsuX.forEach((x, i) => {
    if (i === 0) return;
    ops.push(line(x, top, x, plan.midashiRect.bottom, SEN_HABA));
    for (const row of rows) {
      const naka = gyo[row.gyoNo]?.ketsugo === true && ketsugo.some((k) => k.kaishi < i && i < k.kaishi + k.su);
      if (!naka) ops.push(line(x, row.top, x, row.bottom, SEN_HABA));
    }
  });
  ops.push(line(left, plan.midashiRect.bottom, right, plan.midashiRect.bottom, WAKU_HABA));
  ops.push(rect(left, top, right - left, bottom - top, WAKU_HABA));
  return ops;
}

/** 計算式の説明。見出し「計算式」の下に、説明を上から順に 2 列に分けて書く */
function shikiOps(plan: TanniryoPlan): Op[] {
  const r = plan.shikiRect;
  const gyoSu = Math.ceil(KEISAN_SHIKI.length / SHIKI_RETSU_SU);
  const haba = r.width / SHIKI_RETSU_SU;
  return [
    text({ text: '計算式', x: r.left, y: r.top, w: r.width, h: SHIKI_MIDASHI_TAKASA, align: 'near', size: SHIKI_FONT_SIZE }),
    ...KEISAN_SHIKI.map((s, i) => text({
      text: s, x: r.left + haba * Math.floor(i / gyoSu) + SERU_YOHAKU, y: r.top + SHIKI_MIDASHI_TAKASA + SHIKI_GYO_TAKASA * (i % gyoSu),
      w: haba - SERU_YOHAKU * 2, h: SHIKI_GYO_TAKASA, align: 'near', size: SHIKI_FONT_SIZE,
    })),
  ];
}

/** 出力する伝票 (出荷日・出荷No・枝番・累計台数の順) の全ページ。ページ番号は全伝票を通した番号 */
export function tanniryoDocument(denpyoList: readonly TanniryoDenpyo[], o: TanniryoDocumentOptions): PdfDocumentOps {
  let pageNo = 0;
  const pages: PageOps[] = denpyoList.flatMap((denpyo) => {
    const { retsu, gyo, ketsugo } = tanniryoGyo(denpyo, { saKeta: o.saKeta, kijunInji: o.kijunInji });
    const plan = planTanniryo(gyo, retsu, KEISAN_SHIKI.length);
    return Array.from({ length: plan.pageSu }, (_, kekkaPage): PageOps => {
      pageNo += 1;
      const ops: Op[] = [...titleOps(plan, o.kaishaMei, { denpyo, pageNo, kekkaPage }), ...headerOps(plan, denpyo)];
      // 計算式の説明だけのページには表を描かない
      if (kekkaPage < plan.hyoPageSu) ops.push(...retsuMidashiOps(plan, retsu), ...hyoOps(plan, gyo, ketsugo, kekkaPage), ...keisenOps(plan, gyo, ketsugo, kekkaPage));
      if (kekkaPage === plan.shikiPageNo) ops.push(...shikiOps(plan));
      return ops;
    });
  });
  return { paper: 'a4-portrait', pages };
}
