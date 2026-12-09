// 設定 (会社名・工場名・合否判定基準・差の小数桁) の入力規則 (設計書 3.5、8 章 No.1〜4)。
// 基準は 0 以上の数値 (旧 TanniryoJokenCheck.TryParseKijun)。旧は上限も桁数もなかったので、100 以下・小数 3 桁以内を置く (推測)。
import { cmp, dec, type Dec } from '../decimal.ts';
import { parseSaKeta, type SaKeta } from '../primitives.ts';
import type { HanteiKijun } from '../tanniryo/types.ts';
import { ZAIRYO_KBN, type ZairyoKbn } from '../zairyo-kbn.ts';
import { codeField, decimalField, field, gather, textField, type FieldResult, type FormValues, type Parsed } from './field.ts';

export const SETTEI_MAX = { kaishaMei: 50, kojoMei: 50 } as const;
const KIJUN_MAX = dec('100');
export const kijunField = (kbn: ZairyoKbn): string => `hantei_kijun_${kbn}`;

export type SetteiInput = {
  readonly kaishaMei: string;
  readonly kojoMei: string;
  readonly hanteiKijun: HanteiKijun;
  readonly saKeta: SaKeta;
};

export function kijunResult(raw: string | undefined, kbn: ZairyoKbn): FieldResult<Dec> {
  const label = `合否判定基準（${ZAIRYO_KBN[kbn].mei}）`;
  const result = decimalField(raw, label, { seisu: 3, shosu: 3, required: true });
  if (!result.ok) return result;
  const value = result.value;
  return value !== null && cmp(value, KIJUN_MAX) <= 0 ? { ok: true, value } : { ok: false, message: `${label}は 0 以上 100 以下の数値で入力してください。` };
}

export function parseSettei(v: FormValues): Parsed<SetteiInput> {
  const kijun = (kbn: ZairyoKbn) => field(kijunField(kbn), kijunResult(v[kijunField(kbn)], kbn));
  const parsed = gather({
    kaishaMei: field('kaisha_mei', textField(v['kaisha_mei'], '会社名', SETTEI_MAX.kaishaMei, false)),
    kojoMei: field('kojo_mei', textField(v['kojo_mei'], '工場名', SETTEI_MAX.kojoMei, false)),
    k1: kijun(1), k2: kijun(2), k3: kijun(3), k4: kijun(4), k5: kijun(5), k6: kijun(6),
    saKeta: field('sa_keta', codeField(v['sa_keta'], '差の小数桁', parseSaKeta, '0〜2 の整数')),
  });
  if (!parsed.ok) return parsed;
  const { kaishaMei, kojoMei, saKeta, k1, k2, k3, k4, k5, k6 } = parsed.value;
  return { ok: true, value: { kaishaMei, kojoMei, saKeta, hanteiKijun: { 1: k1, 2: k2, 3: k3, 4: k4, 5: k5, 6: k6 } } };
}
