// 契約マスタの入力規則 (02 §3.1 K-3〜K-5)。桁と必須は旧 FrmKeiyaku と同じ。
import { parseKeiyakuCd, type KeiyakuCd } from '../primitives.ts';
import { codeField, field, flagField, gather, textField, type FieldResult, type FormValues, type Parsed } from './field.ts';

export const KEIYAKU_MAX = { keiyakuCd: 10, sekoshaMei: 50, genbaMei: 50, genbaJusho: 100, tel: 20, biko: 200 } as const;

export type KeiyakuInput = {
  readonly keiyakuCd: KeiyakuCd;
  readonly sekoshaMei: string;
  readonly genbaMei: string;
  readonly genbaJusho: string;
  readonly tel: string;
  readonly biko: string;
  readonly yuko: boolean;
};

const TEL_PATTERN = /^[0-9-]*$/;

/** 電話は半角数字とハイフンだけ。空欄はよい (K-5) */
function telField(raw: string | undefined): FieldResult<string> {
  const result = textField(raw, '電話', KEIYAKU_MAX.tel, false);
  return result.ok && !TEL_PATTERN.test(result.value) ? { ok: false, message: '電話は半角数字とハイフンで入力してください。' } : result;
}

export function parseKeiyaku(v: FormValues): Parsed<KeiyakuInput> {
  return gather({
    keiyakuCd: field('keiyaku_cd', codeField(v['keiyaku_cd'], '契約コード', parseKeiyakuCd, `半角英数字とハイフンで ${KEIYAKU_MAX.keiyakuCd} 文字以内`)),
    sekoshaMei: field('sekosha_mei', textField(v['sekosha_mei'], '施工者名', KEIYAKU_MAX.sekoshaMei, true)),
    genbaMei: field('genba_mei', textField(v['genba_mei'], '現場名', KEIYAKU_MAX.genbaMei, true)),
    genbaJusho: field('genba_jusho', textField(v['genba_jusho'], '現場住所', KEIYAKU_MAX.genbaJusho, false)),
    tel: field('tel', telField(v['tel'])),
    biko: field('biko', textField(v['biko'], '備考', KEIYAKU_MAX.biko, false)),
    yuko: field('yuko', { ok: true, value: flagField(v['yuko']) }),
  });
}
