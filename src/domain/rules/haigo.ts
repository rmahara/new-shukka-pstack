// 配合情報の入力規則 (02 §3.3 H-3〜H-6)。H-7 の比率の合計は haigo-hanei.ts が見る。
import { cmp, dec, shosuKeta, toFixed, type Dec } from '../decimal.ts';
import type { HaneiError, TanniGyo } from '../haigo-hanei.ts';
import { parseHaigoNo, type BinNo, type HaigoNo } from '../primitives.ts';
import type { Bin } from '../tanniryo/retsu.ts';
import { ZAIRYO_KBN } from '../zairyo-kbn.ts';
import {
  codeField, decimalField, field, flagField, gather, intField, textField, type FieldResult, type FormValues, type Parsed,
} from './field.ts';
import type { FieldError } from '../kekka.ts';

export const HAIGO_MAX = { haigoNo: 10, yobikata: 30, cementShurui: 30, biko: 200 } as const;
/** 新規の配合の容積割増の初期値 (02 H-1) */
export const YOSEKI_WARIMASHI_SHOKICHI = '1.015';

const ZERO = dec('0');
const HYAKU = dec('100');

export type HaigoInput = {
  readonly haigoNo: HaigoNo;
  readonly yobikata: string;
  readonly yobiKyodo: number | null;
  readonly slump: number | null;
  readonly saidaiSunpo: number | null;
  readonly cementShurui: string;
  readonly yosekiWarimashi: Dec;
  readonly biko: string;
  readonly saikotsuzaiRitsu: Dec | null;
  readonly yuko: boolean;
};

// 範囲の検査。decimalField で桁を見たあとに、値の範囲を見る
function inRange(result: FieldResult<Dec | null>, ok: (v: Dec) => boolean, message: string): FieldResult<Dec | null> {
  return result.ok && result.value !== null && !ok(result.value) ? { ok: false, message } : result;
}

function yosekiField(raw: string | undefined): FieldResult<Dec> {
  const result = inRange(
    decimalField(raw, '容積割増', { seisu: 1, shosu: 3, required: true }),
    (v) => cmp(v, ZERO) > 0,
    '容積割増は 0 より大きい値を入力してください。',
  );
  return result.ok && result.value !== null ? { ok: true, value: result.value } : { ok: false, message: result.ok ? '容積割増を入力してください。' : result.message };
}

export function parseHaigo(v: FormValues): Parsed<HaigoInput> {
  return gather({
    haigoNo: field('haigo_no', codeField(v['haigo_no'], '配合番号', parseHaigoNo, `半角英数字とハイフンで ${HAIGO_MAX.haigoNo} 文字以内`)),
    yobikata: field('yobikata', textField(v['yobikata'], '呼び方', HAIGO_MAX.yobikata, true)),
    yobiKyodo: field('yobi_kyodo', intField(v['yobi_kyodo'], '呼び強度', 3, false)),
    slump: field('slump', intField(v['slump'], 'スランプ', 3, false)),
    saidaiSunpo: field('saidai_sunpo', intField(v['saidai_sunpo'], '粗骨材の最大寸法', 3, false)),
    cementShurui: field('cement_shurui', textField(v['cement_shurui'], 'セメントの種類', HAIGO_MAX.cementShurui, false)),
    yosekiWarimashi: field('yoseki_warimashi', yosekiField(v['yoseki_warimashi'])),
    biko: field('biko', textField(v['biko'], '備考', HAIGO_MAX.biko, false)),
    saikotsuzaiRitsu: field(
      'saikotsuzai_ritsu',
      inRange(
        decimalField(v['saikotsuzai_ritsu'], '細骨材率', { seisu: 3, shosu: 1, required: false }),
        (x) => cmp(x, HYAKU) <= 0,
        '細骨材率は 0〜100 の数値（小数 1 桁まで）を入力してください。空欄でもかまいません。',
      ),
    ),
    yuko: field('yuko', { ok: true, value: flagField(v['yuko']) }),
  });
}

// ===== 単位量の一覧 (使用中のビンごとの行) =====

/** 一覧の 1 行になるビン。材料名は、そのビンに入れている実際の材料名 */
export type TanniBin = Bin & { readonly zairyoMei: string };

export type StoredTanniRow = { readonly hiritsu: Dec | null; readonly haigoRyo: Dec | null; readonly tanniRyo: Dec | null };

export const TANNI_FIELD = {
  hiritsu: (binNo: BinNo): string => `hiritsu_${binNo}`,
  haigoRyo: (binNo: BinNo): string => `haigo_ryo_${binNo}`,
  tanniRyo: (binNo: BinNo): string => `tanni_ryo_${binNo}`,
} as const;

const TANNI_SEISU = 5;
const HIRITSU = { seisu: 3, shosu: 1 } as const;
// 配合表単位量は画面の入力欄ではなく、反映の結果の写し。端数をそろえた最後のビンは、ビンの桁より多い桁になることがある
const TANNI_RYO_SHOSU = 10;

function hiritsuField(raw: string | undefined, zairyoMei: string, stored: Dec | null): FieldResult<Dec | null> {
  const message = `${zairyoMei}の比率は 0 より大きく 100 以下の数値（小数 1 桁まで）を入力してください。空欄でもかまいません。`;
  const result = decimalField(raw, `${zairyoMei}の比率`, { ...HIRITSU, required: false, stored });
  if (!result.ok) return { ok: false, message };
  return result.value !== null && (cmp(result.value, ZERO) <= 0 || cmp(result.value, HYAKU) > 0) ? { ok: false, message } : result;
}

/**
 * 一覧の行を、使用中のビンの並びで読む。登録済みの値と同じ値は、表示した桁まで許す (02 H-6)。
 * 欄の名前は TANNI_FIELD。誤りは欄ごとにまとめて返す。
 */
export function parseTanni(v: FormValues, bins: readonly TanniBin[], stored: ReadonlyMap<BinNo, StoredTanniRow>): Parsed<readonly TanniGyo[]> {
  const errors: FieldError[] = [];
  const rows: TanniGyo[] = [];
  for (const bin of bins) {
    const old = stored.get(bin.binNo);
    const parsed = gather({
      hiritsu: field(TANNI_FIELD.hiritsu(bin.binNo), hiritsuField(v[TANNI_FIELD.hiritsu(bin.binNo)], bin.zairyoMei, old?.hiritsu ?? null)),
      haigoRyo: field(
        TANNI_FIELD.haigoRyo(bin.binNo),
        decimalField(v[TANNI_FIELD.haigoRyo(bin.binNo)], `${bin.zairyoMei}の単位量`, { seisu: TANNI_SEISU, shosu: bin.keta, required: false, stored: old?.haigoRyo ?? null }),
      ),
      tanniRyo: field(
        TANNI_FIELD.tanniRyo(bin.binNo),
        decimalField(v[TANNI_FIELD.tanniRyo(bin.binNo)], `${bin.zairyoMei}の配合表単位量`, { seisu: TANNI_SEISU, shosu: TANNI_RYO_SHOSU, required: false }),
      ),
    });
    if (parsed.ok) rows.push({ binNo: bin.binNo, kbn: bin.kbn, keta: bin.keta, ...parsed.value });
    else errors.push(...parsed.errors);
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: rows };
}

/** 画面に出す数値。ビンの桁と、値の末尾の 0 を除いた小数桁の大きい方 (保存した値を丸めて見せない。01 R-D07)。空欄は '' */
export const hyojiSuchi = (value: Dec | null, keta: number): string => (value === null ? '' : toFixed(value, Math.max(keta, shosuKeta(value))));

export function haneiMessage(error: HaneiError): string {
  return `${ZAIRYO_KBN[error.kbn].mei}の比率の合計が 100 になっていません（合計 ${hyojiSuchi(error.gokei, 0)}）。比率を直してください。`;
}
