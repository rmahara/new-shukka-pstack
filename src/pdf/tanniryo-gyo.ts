// 単位量計量印字記録の印字行とヘッダーの項目 (03 §1.5)。計算の結果 (Dec | null) を、印字する文字にする。DB も pdfkit も触らない純粋な関数。
// 行の定義は旧 TanniryoCalc.Inji.cs の MakeInjiGyo と同じ。順算・判定・逆算の順で、バッチごとの行はバッチ数の小さい順に並ぶ。
import type { SaKeta } from '../domain/primitives.ts';
import { formatYotei } from '../domain/shukka-key.ts';
import { keiryoCells, type Cells } from '../domain/tanniryo/cells.ts';
import type { TanniryoDenpyo } from '../domain/tanniryo/denpyo.ts';
import { formatGohi, formatKijun, formatSa, formatSuchi } from '../domain/tanniryo/format.ts';
import type { HanteiRetsu } from '../domain/tanniryo/hantei.ts';
import { keiKeta, retsuMei, type ReportBin } from '../domain/tanniryo/retsu.ts';
import { TANNI_KETA_TSUIKA } from '../domain/tanniryo/types.ts';
import { isKotsuzai, ZAIRYO_KBNS, type KotsuzaiKbn, type ZairyoKbn } from '../domain/zairyo-kbn.ts';

export const TITLE = '単位量計量印字記録';

const TANNI_KG_M3 = 'kg/m3';
const TANNI_KG = 'kg';
/** 途中の値 (× 容積割増、表面水補正、× 練量、÷ 練量) の表示の小数桁 */
const TOCHU_KETA = 4;
const HYOMENSUI_KETA = 1;
const NERI_KETA = 2;
const SEIZO_KETA = 2;
const YOSEKI_KETA = 3;

/** 行の種類。上から順算・判定・逆算の順 (旧 TanniryoGyoShubetsu) */
export type Shubetsu =
  | 'keikaku' | 'shiji' | 'yoseki' | 'marume' | 'hyomensuiRitsu' | 'hoseiChi' | 'hosei' | 'yoryoHenko' | 'settei' | 'setteiTanni'
  | 'tanniA' | 'keiryo' | 'keiryoKei' | 'tanniB' | 'sa' | 'kijun' | 'hantei'
  | 'gyakuYoryoHenko' | 'gyakuHoseiChi' | 'gyakuHosei' | 'gyakuMarume' | 'gyakuYoseki' | 'gyakuMarume2' | 'haigoChi';

export type InjiGyo = {
  readonly shubetsu: Shubetsu;
  /** 見出し (行の頭に c〜w の記号を付ける) */
  readonly daimidashi: string;
  /** 見出しの右に添える文字 (容量変更の「(2.00m3)」)。ない行は空 */
  readonly shomidashi: string;
  /** バッチごとの行のバッチ数。ほかは null */
  readonly batchNo: number | null;
  /** 印字する列ごとの文字。空欄は '' */
  readonly atai: readonly string[];
  readonly tanni: string;
  /** 骨材を区分ごとに結合する行 (〔A〕〔B〕、差、合否判定基準、合否判定) */
  readonly ketsugo: boolean;
};

/** 印字する列 1 つ (使っている材料の列。計の列は出さない) */
export type Retsu = ReportBin & { readonly midashi: string };

/** 骨材を結合する範囲。印字する列の中の最初の列の位置と列の数 */
export type Ketsugo = { readonly kaishi: number; readonly su: number };

export type TanniryoGyoOptions = { readonly saKeta: SaKeta; readonly kijunInji: boolean };

export type TanniryoGyoSet = { readonly retsu: readonly Retsu[]; readonly gyo: readonly InjiGyo[]; readonly ketsugo: readonly Ketsugo[] };

const KOTSUZAI_KBNS: readonly KotsuzaiKbn[] = [4, 5];

function hyojiRetsu(d: TanniryoDenpyo): readonly Retsu[] {
  return ZAIRYO_KBNS.flatMap((kbn) =>
    (d.kekka.retsu[kbn] as readonly (ReportBin | null)[]).flatMap((bin, slot) => (bin === null ? [] : [{ ...bin, midashi: retsuMei(kbn, slot) }])));
}

function makeKetsugo(retsu: readonly Retsu[]): readonly Ketsugo[] {
  return KOTSUZAI_KBNS.flatMap((kbn) => {
    const kaishi = retsu.findIndex((r) => r.kbn === kbn);
    return kaishi < 0 ? [] : [{ kaishi, su: retsu.filter((r) => r.kbn === kbn).length }];
  });
}

/** 先頭が 'yyyy-MM-dd' の出荷日を 'yyyy/MM/dd' にする */
const formatHizuke = (bi: string): string => bi.replaceAll('-', '/');

export function tanniryoGyo(d: TanniryoDenpyo, o: TanniryoGyoOptions): TanniryoGyoSet {
  const { kekka } = d;
  const retsu = hyojiRetsu(d);
  const ketsugo = makeKetsugo(retsu);
  const yosekiMei = `容積保証（${formatSuchi(d.header.yosekiWarimashi, YOSEKI_KETA)}）`;
  const gyo: InjiGyo[] = [];

  const hanteiOf = new Map<string, HanteiRetsu>(kekka.hantei.map((h) => [h.taisho.kind === 'bin' ? `bin:${h.taisho.binNo}` : `kei:${h.taisho.kbn}`, h] as const));
  const binHantei = (col: ReportBin): HanteiRetsu | undefined => hanteiOf.get(`bin:${col.binNo}`);
  const keiHantei = (kbn: ZairyoKbn): HanteiRetsu | undefined => hanteiOf.get(`kei:${kbn}`);

  const cellsText = (cells: Cells, keta: (col: Retsu) => number): readonly string[] => retsu.map((c) => formatSuchi(cells.get(c.binNo) ?? null, keta(c)));
  const ketaOf = (c: Retsu): number => c.keta;
  const tochu = (): number => TOCHU_KETA;
  const add = (shubetsu: Shubetsu, daimidashi: string, tanni: string, atai: readonly string[], extra: { ketsugo?: boolean } = {}): void => {
    gyo.push({ shubetsu, daimidashi, shomidashi: '', batchNo: null, atai, tanni, ketsugo: extra.ketsugo ?? false });
  };
  const addBatch = (shubetsu: Shubetsu, daimidashi: string, tanni: string, atai: (i: number) => readonly string[], neri = false): void => {
    kekka.batches.forEach((b, i) => {
      gyo.push({
        shubetsu, daimidashi, shomidashi: neri ? `(${formatSuchi(b.neriRyo, NERI_KETA)}m3)` : '', batchNo: b.batchNo, atai: atai(i), tanni, ketsugo: false,
      });
    });
  };
  /** 結合する行。骨材の列は、結合の最初の列に計の列の値を入れ、ほかの骨材の列は空欄。それ以外は列の値 */
  const addKetsugo = (shubetsu: Shubetsu, daimidashi: string, tanni: string, pick: (h: HanteiRetsu, keta: number) => string): void => {
    const atai = retsu.map((c) => {
      const h = binHantei(c);
      return isKotsuzai(c.kbn) || h === undefined ? '' : pick(h, c.keta);
    });
    for (const k of ketsugo) {
      const kbn = retsu[k.kaishi]?.kbn;
      const kei = kbn === undefined ? undefined : keiHantei(kbn);
      if (kbn !== undefined && kei !== undefined && isKotsuzai(kbn)) atai[k.kaishi] = pick(kei, keiKeta(kekka.retsu, kbn));
    }
    add(shubetsu, daimidashi, tanni, atai, { ketsugo: true });
  };

  const { junsan, gyakusan } = kekka;
  // 順算
  add('keikaku', 'c 配合計画値〔単位量〕', TANNI_KG_M3, cellsText(junsan.keikaku, ketaOf));
  add('shiji', 'd 出荷指示配合値', TANNI_KG_M3, cellsText(junsan.shiji, ketaOf));
  addBatch('yoseki', `e ${yosekiMei}`, TANNI_KG_M3, () => cellsText(junsan.yoseki, tochu));
  addBatch('marume', 'f 丸め', TANNI_KG_M3, () => cellsText(junsan.marume, ketaOf));
  addBatch('hyomensuiRitsu', 'g 表面水補正（%）', '%', (i) => cellsText(junsan.batches[i]?.hyomensuiRitsu ?? new Map(), () => HYOMENSUI_KETA));
  addBatch('hoseiChi', 'h 表面水補正値', TANNI_KG_M3, (i) => cellsText(junsan.batches[i]?.hoseiChi ?? new Map(), tochu));
  addBatch('hosei', 'i 表面水補正', TANNI_KG_M3, (i) => cellsText(junsan.batches[i]?.hosei ?? new Map(), tochu));
  addBatch('yoryoHenko', 'j 容量変更', TANNI_KG, (i) => cellsText(junsan.batches[i]?.yoryoHenko ?? new Map(), tochu), true);
  addBatch('settei', 'k 設定値', TANNI_KG, (i) => cellsText(junsan.batches[i]?.settei ?? new Map(), ketaOf));
  addBatch('setteiTanni', 'm 設定値単位量', TANNI_KG_M3, (i) => cellsText(junsan.batches[i]?.setteiTanni ?? new Map(), (c) => c.keta + TANNI_KETA_TSUIKA));
  // 判定
  addKetsugo('tanniA', '設定値の単位量〔A〕', TANNI_KG_M3, (h, keta) => formatSuchi(h.a, keta + TANNI_KETA_TSUIKA));
  addBatch('keiryo', 'n 計量値', TANNI_KG, (i) => {
    const batch = d.batches[i];
    return cellsText(batch === undefined ? new Map() : keiryoCells(batch, retsu), ketaOf);
  });
  add('keiryoKei', 'p 運搬車1台分計量値計', TANNI_KG, retsu.map((c) => formatSuchi(binHantei(c)?.keiryoKei ?? null, c.keta)));
  addKetsugo('tanniB', '運搬車1台平均単位量〔B〕', TANNI_KG_M3, (h, keta) => formatSuchi(h.b, keta + TANNI_KETA_TSUIKA));
  addKetsugo('sa', '差（B－A）÷A×100', '', (h) => formatSa(h.sa, o.saKeta));
  if (o.kijunInji) addKetsugo('kijun', '合否判定基準', '', (h) => formatKijun(h.kijun));
  addKetsugo('hantei', '合否判定', '', (h) => formatGohi(h.gokaku));
  // 逆算
  addBatch('gyakuYoryoHenko', 'q 容量変更', TANNI_KG_M3, (i) => cellsText(gyakusan.batches[i]?.yoryoHenko ?? new Map(), tochu), true);
  addBatch('gyakuHoseiChi', 'r 表面水補正値', TANNI_KG_M3, (i) => cellsText(gyakusan.batches[i]?.hoseiChi ?? new Map(), tochu));
  addBatch('gyakuHosei', 's 表面水補正', TANNI_KG_M3, (i) => cellsText(gyakusan.batches[i]?.hosei ?? new Map(), tochu));
  addBatch('gyakuMarume', 't 丸め', TANNI_KG_M3, (i) => cellsText(gyakusan.batches[i]?.marume ?? new Map(), ketaOf));
  addBatch('gyakuYoseki', `u ${yosekiMei}`, TANNI_KG_M3, (i) => cellsText(gyakusan.batches[i]?.yoseki ?? new Map(), tochu));
  addBatch('gyakuMarume2', 'v 丸め', TANNI_KG_M3, (i) => cellsText(gyakusan.batches[i]?.marume2 ?? new Map(), ketaOf));
  add('haigoChi', 'w 逆算した配合値〔単位量〕', TANNI_KG_M3, cellsText(gyakusan.haigoChi, ketaOf));
  return { retsu, gyo, ketsugo };
}

export type HeaderKomoku = {
  /** 左端・右端。紙面の中の幅に対する割合 */
  readonly hidari: number;
  readonly migi: number;
  readonly gyo: 0 | 1 | 2 | 3;
  readonly mei: string;
  readonly atai: string;
};

/** ヘッダーの 12 項目 (03 §1.5)。出荷No は出荷No-枝番、伝票No は累計台数の数字。「時刻」はバッチごとの計量時刻を空白 2 つで並べる */
export function tanniryoHeaderKomoku(d: TanniryoDenpyo): readonly HeaderKomoku[] {
  const h = d.header;
  return [
    { hidari: 0, migi: 0.25, gyo: 0, mei: '出荷日付', atai: formatHizuke(h.key.shukkaBi) },
    { hidari: 0.25, migi: 0.75, gyo: 0, mei: '施工者名', atai: h.sekoshaMei },
    { hidari: 0.75, migi: 1, gyo: 0, mei: '配合番号', atai: h.haigoNo },
    { hidari: 0, migi: 0.25, gyo: 1, mei: '出荷No', atai: formatYotei(h.key) },
    { hidari: 0.25, migi: 0.75, gyo: 1, mei: '現 場 名', atai: h.genbaMei },
    { hidari: 0.75, migi: 1, gyo: 1, mei: '呼 び 方', atai: h.yobikata },
    { hidari: 0, migi: 0.25, gyo: 2, mei: '伝票No', atai: String(h.key.ruikeiDaisu) },
    { hidari: 0.25, migi: 0.5, gyo: 2, mei: '車    番', atai: h.shaBan },
    { hidari: 0.5, migi: 0.75, gyo: 2, mei: '製 造 量', atai: formatSuchi(h.seizoRyo, SEIZO_KETA) },
    { hidari: 0.75, migi: 1, gyo: 2, mei: '容積割増', atai: formatSuchi(h.yosekiWarimashi, YOSEKI_KETA) },
    { hidari: 0.25, migi: 0.5, gyo: 3, mei: '発 時 刻', atai: h.hatsuJikoku },
    { hidari: 0.5, migi: 1, gyo: 3, mei: '時    刻', atai: d.batches.map((b) => b.keiryoJikoku ?? '').join('  ') },
  ];
}
