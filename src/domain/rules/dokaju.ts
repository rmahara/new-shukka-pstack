// 動荷重 (バッチ) の入力規則 (01 R-D01〜R-D08、設計書 3.4)。バッチ数と当日累計バッチ数の重なり、伝票があるかは usecase にある。
import { isPositive, type Dec } from '../decimal.ts';
import type { FieldError } from '../kekka.ts';
import type { MeisaiRow, NonEmpty } from '../meisai.ts';
import { parseBatchNo, parseRuikeiBatchNo, type BatchNo, type BinNo, type Jikoku, type RuikeiBatchNo } from '../primitives.ts';
import { isKotsuzai } from '../zairyo-kbn.ts';
import { decimalField, digitsMessage, field, gather, intField, type FieldResult, type FormValues, type Parsed } from './field.ts';
import type { TanniBin } from './haigo.ts';
import { jikokuField } from './yotei.ts';

export const DOKAJU_MAX = { ruikeiBatchNoKeta: 3, batchNoKeta: 2, neriSeisu: 2, neriShosu: 2, chiSeisu: 5, hyomensuiSeisu: 2, hyomensuiShosu: 1 } as const;

/** 明細の入力欄の名前。ビンごとに 3 つ */
export const MEISAI_FIELD = {
  settei: (binNo: BinNo): string => `settei_${binNo}`,
  keiryo: (binNo: BinNo): string => `keiryo_${binNo}`,
  hyomensui: (binNo: BinNo): string => `hyomensui_${binNo}`,
} as const;

/** バッチ単位の値と明細。キー (伝票と、新規ならバッチ数) は含まない */
export type BatchInput = {
  readonly ruikeiBatchNo: RuikeiBatchNo;
  readonly keiryoJikoku: Jikoku;
  readonly neriRyo: Dec;
  readonly meisai: NonEmpty<MeisaiRow>;
};
export type BatchShinkiInput = BatchInput & { readonly batchNo: BatchNo };

/** 登録済みの明細。変えていない値は、ビンの桁より多い小数桁も許す (01 R-D07) */
export type StoredMeisai = ReadonlyMap<BinNo, MeisaiRow>;

/** 番号 (必須、1 以上の整数、keta 桁以内)。範囲は primitives の parse 関数が持つ */
function bangouField<T>(raw: string | undefined, label: string, keta: number, parse: (n: number) => T | null): FieldResult<T> {
  const result = intField(raw, label, keta, true);
  if (!result.ok) return result;
  const value = result.value === null ? null : parse(result.value);
  return value === null ? { ok: false, message: `${label}は 1 以上を入力してください。` } : { ok: true, value };
}

function neriRyoField(raw: string | undefined): FieldResult<Dec> {
  const result = decimalField(raw, '練量', { seisu: DOKAJU_MAX.neriSeisu, shosu: DOKAJU_MAX.neriShosu, required: true });
  if (!result.ok) return result;
  // 練量は単位量の計算で割る数に使うので、0 を許さない (R-D05)
  return result.value !== null && isPositive(result.value)
    ? { ok: true, value: result.value }
    : { ok: false, message: `練量は${digitsMessage(DOKAJU_MAX.neriSeisu, DOKAJU_MAX.neriShosu)}で、0 より大きい数値で入力してください。` };
}

const headFields = (v: FormValues) => ({
  ruikeiBatchNo: field('ruikei_batch_no', bangouField(v['ruikei_batch_no'], '当日累計バッチ数', DOKAJU_MAX.ruikeiBatchNoKeta, parseRuikeiBatchNo)),
  keiryoJikoku: field('keiryo_jikoku', jikokuField(v['keiryo_jikoku'], '計量時刻')),
  neriRyo: field('neri_ryo', neriRyoField(v['neri_ryo'])),
});

const text = (v: FormValues, name: string): string => (v[name] ?? '').trim();

/** 1 ビンの行。設定値と計量値は両方入れるか両方空にする。表面水率は骨材だけ (R-D06、R-D08)。両方空で表面水率もなければ null */
function parseMeisaiRow(v: FormValues, bin: TanniBin, old: MeisaiRow | undefined): Parsed<MeisaiRow | null> {
  const { binNo } = bin;
  const hyomensui = text(v, MEISAI_FIELD.hyomensui(binNo));
  const kotsuzai = isKotsuzai(bin.kbn);
  if (!kotsuzai && hyomensui !== '') {
    return { ok: false, errors: [{ field: MEISAI_FIELD.hyomensui(binNo), message: `${bin.zairyoMei}の表面水率は骨材（細骨材・粗骨材）のビンだけに入力できます。` }] };
  }
  if (text(v, MEISAI_FIELD.settei(binNo)) === '' && text(v, MEISAI_FIELD.keiryo(binNo)) === '') {
    return hyomensui === ''
      ? { ok: true, value: null }
      : { ok: false, errors: [{ field: MEISAI_FIELD.hyomensui(binNo), message: `${bin.zairyoMei}の表面水率を入れるときは、設定値と計量値も入力してください。` }] };
  }
  const chi = (name: string, label: string, stored: Dec | null) =>
    field(name, decimalField(v[name], `${bin.zairyoMei}の${label}`, { seisu: DOKAJU_MAX.chiSeisu, shosu: bin.keta, required: true, stored }));
  const parsed = gather({
    settei: chi(MEISAI_FIELD.settei(binNo), '設定値', old?.settei ?? null),
    keiryo: chi(MEISAI_FIELD.keiryo(binNo), '計量値', old?.keiryo ?? null),
    hyomensui: field(
      MEISAI_FIELD.hyomensui(binNo),
      kotsuzai
        ? decimalField(v[MEISAI_FIELD.hyomensui(binNo)], `${bin.zairyoMei}の表面水率`, {
            seisu: DOKAJU_MAX.hyomensuiSeisu, shosu: DOKAJU_MAX.hyomensuiShosu, required: false, stored: old?.kind === 'kotsuzai' ? old.hyomensui : null,
          })
        : { ok: true, value: null },
    ),
  });
  if (!parsed.ok) return parsed;
  const { settei, keiryo, hyomensui: ritsu } = parsed.value;
  if (settei === null || keiryo === null) throw new Error('必須の欄が null になりました');
  return { ok: true, value: kotsuzai ? { kind: 'kotsuzai', binNo, settei, keiryo, hyomensui: ritsu } : { kind: 'sonota', binNo, settei, keiryo } };
}

/** 明細。bins は画面に出したビン (使用中のビンと、そのバッチに登録済みのビン。R-D09)。1 ビン以上が必要 (R-D06) */
function parseMeisai(v: FormValues, bins: readonly TanniBin[], stored: StoredMeisai): Parsed<NonEmpty<MeisaiRow>> {
  const errors: FieldError[] = [];
  const rows: MeisaiRow[] = [];
  for (const bin of bins) {
    const parsed = parseMeisaiRow(v, bin, stored.get(bin.binNo));
    if (!parsed.ok) errors.push(...parsed.errors);
    else if (parsed.value !== null) rows.push(parsed.value);
  }
  if (errors.length > 0) return { ok: false, errors };
  const [first, ...rest] = rows;
  return first === undefined
    ? { ok: false, errors: [{ field: 'meisai', message: '設定値と計量値を 1 ビン以上入力してください。' }] }
    : { ok: true, value: [first, ...rest] };
}

/** バッチ単位の誤りを先に、明細の誤りを後ろに並べる */
function join<H, M, R>(head: Parsed<H>, meisai: Parsed<M>, build: (h: H, m: M) => R): Parsed<R> {
  if (head.ok && meisai.ok) return { ok: true, value: build(head.value, meisai.value) };
  return { ok: false, errors: [...(head.ok ? [] : head.errors), ...(meisai.ok ? [] : meisai.errors)] };
}

/** 更新。バッチ数と伝票はキーを決める値なので直せない。誤りはバッチ単位、明細の順にまとめて返す (設計書 6.3) */
export const parseBatchKoshin = (v: FormValues, bins: readonly TanniBin[], stored: StoredMeisai): Parsed<BatchInput> =>
  join(gather(headFields(v)), parseMeisai(v, bins, stored), (h, meisai) => ({ ...h, meisai }));

export function parseBatchShinki(v: FormValues, bins: readonly TanniBin[], stored: StoredMeisai): Parsed<BatchShinkiInput> {
  const h = headFields(v);
  // 旧の検査の順 (R-D05): 当日累計バッチ数、バッチ数、計量時刻、練量
  const head = gather({
    ruikeiBatchNo: h.ruikeiBatchNo,
    batchNo: field('batch_no', bangouField(v['batch_no'], 'バッチ数', DOKAJU_MAX.batchNoKeta, parseBatchNo)),
    keiryoJikoku: h.keiryoJikoku,
    neriRyo: h.neriRyo,
  });
  return join(head, parseMeisai(v, bins, stored), (value, meisai) => ({ ...value, meisai }));
}
