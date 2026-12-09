// 出荷実績 (伝票) の入力規則 (01 R-J06、R-J07)。予定の選択と、予定があるかは usecase にある。
import { isPositive, type Dec } from '../decimal.ts';
import type { Jikoku } from '../primitives.ts';
import { decimalField, digitsMessage, field, gather, textField, type FieldResult, type FormValues, type Parsed } from './field.ts';
import { jikokuField } from './yotei.ts';

export const JISSEKI_MAX = { shaBan: 10, seizoSeisu: 2, seizoShosu: 2 } as const;

/** 新規と更新で受ける項目は同じ。更新で直せるのも車番・製造量・発時刻だけ (R-J07)。契約と配合は予定から引く (R-J04) */
export type JissekiInput = { readonly shaBan: string; readonly seizoRyo: Dec; readonly hatsuJikoku: Jikoku };

function seizoRyoField(raw: string | undefined): FieldResult<Dec> {
  const result = decimalField(raw, '製造量', { seisu: JISSEKI_MAX.seizoSeisu, shosu: JISSEKI_MAX.seizoShosu, required: true });
  if (!result.ok) return result;
  const value = result.value;
  // 製造量は単位量の計算で割る数に使うので、0 を許さない (R-J06)
  return value !== null && isPositive(value)
    ? { ok: true, value }
    : { ok: false, message: `製造量は${digitsMessage(JISSEKI_MAX.seizoSeisu, JISSEKI_MAX.seizoShosu)}で、0 より大きい数値で入力してください。` };
}

export function parseJisseki(v: FormValues): Parsed<JissekiInput> {
  return gather({
    shaBan: field('sha_ban', textField(v['sha_ban'], '車番', JISSEKI_MAX.shaBan, true)),
    seizoRyo: field('seizo_ryo', seizoRyoField(v['seizo_ryo'])),
    hatsuJikoku: field('hatsu_jikoku', jikokuField(v['hatsu_jikoku'], '発時刻')),
  });
}
