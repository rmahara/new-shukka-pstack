// 納入書の組み立て (03 R-N01〜R-N13)。DB も時計も触らない純粋な関数。印字する文字まで作る (空欄は空の文字)。
import { add, cmp, dec, div, mul, round, sum, type Dec } from '../decimal.ts';
import type { BinNo, Jikoku, RuikeiDaisu, ShukkaBi } from '../primitives.ts';
import { formatSuchi } from '../tanniryo/format.ts';
import { retsuMei, waritsuke, type Bin, type ReportBin } from '../tanniryo/retsu.ts';
import { ZAIRYO_KBNS } from '../zairyo-kbn.ts';

const ZERO = dec('0');
const HYAKU = dec('100');
const KETA_YOSEKI = 2;
const KETA_HI = 1;
const KEISHO = '殿';
const TANNI_YOSEKI = 'm³';
/** 配合の種別の固定文 (R-N11) */
const BIKO_HAIGO_SHUBETSU = '配合の種別: 標準配合';
/** 呼び方の語がこの数以上なら、最後の語がセメントの種類による記号 (例: 普通 21-15-20 N) */
const YOBIKATA_GO_SU_CEMENT_ARI = 3;
const KUGIRI = /[ 　\t]+/;

/** 累計の計算に使う、同じ予定 (出荷日・出荷No・枝番) の伝票 1 件 */
export type RuikeiGyo = { readonly ruikeiDaisu: RuikeiDaisu; readonly hatsuJikoku: Jikoku; readonly seizoRyo: Dec };

export type NonyushoNyuryoku = {
  /** 伝票No (累計台数) */
  readonly denpyoNo: RuikeiDaisu;
  readonly shukkaBi: ShukkaBi;
  readonly sekoshaMei: string;
  readonly genbaMei: string;
  readonly shaBan: string;
  readonly hatsuJikoku: Jikoku;
  readonly seizoRyo: Dec;
  /** 同じ予定の全伝票 (この伝票を含む)。累計に使う */
  readonly yoteiDenpyo: readonly RuikeiGyo[];
  readonly yobikata: string;
  readonly yobiKyodo: number | null;
  readonly slump: number | null;
  readonly saidaiSunpo: number | null;
  readonly saikotsuzaiRitsu: Dec | null;
  readonly haigoBiko: string;
  readonly bins: readonly Bin[];
  /** 配合計画値。出荷指示配合値と動荷重は使わない (R-N01、R-N02) */
  readonly haigoTanni: ReadonlyMap<BinNo, Dec>;
  readonly kaishaMei: string;
  readonly kojoMei: string;
};

export type NonyushoHaigoRetsu = { readonly midashi: string; readonly atai: string };

export type NonyushoData = {
  readonly denpyoNo: string;
  readonly nonyuBi: string;
  readonly atesaki: string;
  readonly kaishaMei: string;
  readonly kojoMei: string;
  readonly nonyuBasho: string;
  readonly shaBan: string;
  readonly hatsuJikoku: string;
  readonly chakuJikoku: string;
  readonly nonyuYoseki: string;
  readonly ruikei: string;
  readonly yobikataKigo: string;
  readonly yobiKyodo: string;
  readonly slump: string;
  readonly saidaiSunpo: string;
  readonly cementKigo: string;
  readonly haigoRetsu: readonly NonyushoHaigoRetsu[];
  readonly mizuCementHi: string;
  readonly mizuKetsugozaiHi: string;
  readonly saikotsuzaiRitsu: string;
  readonly sludgeKokeibunRitsu: string;
  readonly biko: readonly [string, string];
};

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 累計 = 同じ予定の伝票を発時刻順 (同じ時刻は累計台数の小さい順) に並べて、先頭からこの伝票までの製造量の合計 (R-N03)。
 * この伝票がなければ null。
 */
export function keisanRuikei(gyo: readonly RuikeiGyo[], ruikeiDaisu: RuikeiDaisu): Dec | null {
  const sorted = gyo.toSorted((a, b) => compareText(a.hatsuJikoku, b.hatsuJikoku) || a.ruikeiDaisu - b.ruikeiDaisu);
  const index = sorted.findIndex((g) => g.ruikeiDaisu === ruikeiDaisu);
  return index < 0 ? null : sum(sorted.slice(0, index + 1).map((g) => g.seizoRyo));
}

/** 水セメント比 (%) = 水 ÷ セメント × 100 を小数 1 桁に (R-N04)。水が空欄、セメントが空欄か 0 なら null */
function mizuCementHi(mizu: Dec | null, cement: Dec | null): Dec | null {
  if (mizu === null || cement === null || cmp(cement, ZERO) === 0) return null;
  return round(mul(div(mizu, cement), HYAKU), KETA_HI);
}

/**
 * 水結合材比 (%) = 水 ÷ (セメント + 混和材の合計) × 100 を小数 1 桁に (R-N05)。
 * 混和材の合計が 0 (すべて空欄を含む) か水が空欄なら null。セメントが空欄なら 0 として足す。
 * 値は 0 以上なので、混和材の合計が 0 でなければ割る数も 0 にならない。
 */
function mizuKetsugozaiHi(mizu: Dec | null, cement: Dec | null, konwazai: readonly (Dec | null)[]): Dec | null {
  const konwazaiKei = sum(konwazai.flatMap((k) => k ?? [])) ?? ZERO;
  if (mizu === null || cmp(konwazaiKei, ZERO) === 0) return null;
  return round(mul(div(mizu, add(cement ?? ZERO, konwazaiKei)), HYAKU), KETA_HI);
}

/** yyyy-MM-dd を yyyy年M月d日 にする (R-N09)。ShukkaBi は実在する日付なので、そのまま分けてよい */
function formatNonyuBi(bi: ShukkaBi): string {
  const [year, month, day] = bi.split('-');
  return `${year}年${Number(month)}月${Number(day)}日`;
}

const formatInt = (n: number | null): string => (n === null ? '' : String(n));
const withTanni = (text: string): string => (text === '' ? '' : `${text} ${TANNI_YOSEKI}`);

export function kumitateNonyusho(n: NonyushoNyuryoku): NonyushoData {
  // 単位量計量印字記録と同じ詰め方。配合で使うビンだけを詰める (R-N01)
  const { retsu } = waritsuke(n.bins, [...n.haigoTanni.keys()], []);
  const valueOf = (bin: ReportBin | null): Dec | null => (bin === null ? null : (n.haigoTanni.get(bin.binNo) ?? null));
  const [cement, water, konwazai] = [valueOf(retsu[1][0]), valueOf(retsu[3][0]), retsu[2].map(valueOf)];
  const go = n.yobikata.split(KUGIRI).filter((s) => s !== '');

  return {
    denpyoNo: String(n.denpyoNo),
    nonyuBi: formatNonyuBi(n.shukkaBi),
    atesaki: `${n.sekoshaMei} ${KEISHO}`,
    kaishaMei: n.kaishaMei,
    kojoMei: n.kojoMei,
    nonyuBasho: n.genbaMei,
    shaBan: n.shaBan,
    hatsuJikoku: n.hatsuJikoku,
    chakuJikoku: '',
    nonyuYoseki: withTanni(formatSuchi(n.seizoRyo, KETA_YOSEKI)),
    ruikei: withTanni(formatSuchi(keisanRuikei(n.yoteiDenpyo, n.denpyoNo), KETA_YOSEKI)),
    yobikataKigo: go[0] ?? '',
    yobiKyodo: formatInt(n.yobiKyodo),
    slump: formatInt(n.slump),
    saidaiSunpo: formatInt(n.saidaiSunpo),
    cementKigo: go.length >= YOBIKATA_GO_SU_CEMENT_ARI ? (go.at(-1) ?? '') : '',
    // 値は配合計画値を、そのビンの桁で表示する。ビンのない列は見出しだけ (R-N02)
    haigoRetsu: ZAIRYO_KBNS.flatMap((kbn) =>
      (retsu[kbn] as readonly (ReportBin | null)[]).map((bin, slot) => ({
        midashi: retsuMei(kbn, slot),
        atai: bin === null ? '' : formatSuchi(valueOf(bin), bin.keta),
      }))),
    mizuCementHi: formatSuchi(mizuCementHi(water, cement), KETA_HI),
    mizuKetsugozaiHi: formatSuchi(mizuKetsugozaiHi(water, cement, konwazai), KETA_HI),
    saikotsuzaiRitsu: formatSuchi(n.saikotsuzaiRitsu, KETA_HI),
    sludgeKokeibunRitsu: '',
    biko: [BIKO_HAIGO_SHUBETSU, n.haigoBiko],
  };
}
