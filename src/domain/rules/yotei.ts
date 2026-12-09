// 出荷予定の入力規則 (01 R-Y06、R-Y09、R-C01〜R-C03)。DB を見る検査 (契約・配合がマスタにあるか、重複) は usecase にある。
import { isPositive, type Dec } from '../decimal.ts';
import {
  parseHaigoNo, parseJikoku, parseKeiyakuCd, parseShukkaBi, type HaigoNo, type Jikoku, type KeiyakuCd, type ShukkaBi,
} from '../primitives.ts';
import { codeField, decimalField, digitsMessage, field, gather, textField, type FieldResult, type FormValues, type Parsed } from './field.ts';

export const YOTEI_MAX = { suryoSeisu: 3, suryoShosu: 2, biko: 200 } as const;

/** 更新で直せる 3 項目。出荷日・契約・配合はキーを決める値なので直せない (R-Y06) */
export type YoteiKoshinInput = { readonly yoteiSuryo: Dec; readonly kaishiJikoku: Jikoku; readonly biko: string };
export type YoteiShinkiInput = YoteiKoshinInput & { readonly shukkaBi: ShukkaBi; readonly keiyakuCd: KeiyakuCd; readonly haigoNo: HaigoNo };

function yoteiSuryoField(raw: string | undefined): FieldResult<Dec> {
  const result = decimalField(raw, '予定数量', { seisu: YOTEI_MAX.suryoSeisu, shosu: YOTEI_MAX.suryoShosu, required: true });
  if (!result.ok) return result;
  const value = result.value;
  return value !== null && isPositive(value)
    ? { ok: true, value }
    : { ok: false, message: `予定数量は${digitsMessage(YOTEI_MAX.suryoSeisu, YOTEI_MAX.suryoShosu)}で、0 より大きい数値で入力してください。` };
}

export function jikokuField(raw: string | undefined, label: string): FieldResult<Jikoku> {
  const jikoku = parseJikoku(raw ?? '');
  return jikoku === null ? { ok: false, message: `${label}は HH:mm（00:00〜23:59）で入力してください。` } : { ok: true, value: jikoku };
}

const koshinFields = (v: FormValues) => ({
  yoteiSuryo: field('yotei_suryo', yoteiSuryoField(v['yotei_suryo'])),
  kaishiJikoku: field('kaishi_jikoku', jikokuField(v['kaishi_jikoku'], '開始時刻')),
  biko: field('biko', textField(v['biko'], '備考', YOTEI_MAX.biko, false)),
});

export const parseYoteiKoshin = (v: FormValues): Parsed<YoteiKoshinInput> => gather(koshinFields(v));

/** 出荷日の欄。予定の新規と、画面の「表示する出荷日」で同じ規則をかける (R-C03) */
export function shukkaBiField(raw: string | undefined): FieldResult<ShukkaBi> {
  const bi = parseShukkaBi(raw ?? '');
  return bi === null ? { ok: false, message: '出荷日は yyyy-MM-dd（2000〜2099 年の実在する日）で入力してください。' } : { ok: true, value: bi };
}

export function parseYoteiShinki(v: FormValues): Parsed<YoteiShinkiInput> {
  return gather({
    shukkaBi: field('shukka_bi', shukkaBiField(v['shukka_bi'])),
    keiyakuCd: field('keiyaku_cd', codeField(v['keiyaku_cd'], '契約コード', parseKeiyakuCd, '半角英数字とハイフンで 10 文字以内')),
    haigoNo: field('haigo_no', codeField(v['haigo_no'], '配合番号', parseHaigoNo, '半角英数字とハイフンで 10 文字以内')),
    ...koshinFields(v),
  });
}
