// 計量ビンマスタの入力規則 (02 §3.2 B-1、B-3、B-5)。B-4 と B-6 は DB を見るので usecase にある。
import {
  parseBinKigo, parseBinNo, parseKeiryoKeta, parseZairyoKbn, type BinKigo, type BinNo, type KeiryoKeta,
} from '../primitives.ts';
import { ZAIRYO_KBN, type ZairyoKbn } from '../zairyo-kbn.ts';
import { codeField, field, flagField, gather, textField, type FormValues, type Parsed } from './field.ts';

export const BIN_MAX = { zairyoMei: 20, binKigo: 5 } as const;

export type BinInput = {
  readonly binNo: BinNo;
  readonly zairyoKbn: ZairyoKbn;
  readonly zairyoMei: string;
  readonly keiryoKeta: KeiryoKeta;
  readonly shiyo: boolean;
  readonly binKigo: BinKigo;
};

export const kbnJogenMessage = (kbn: ZairyoKbn): string => {
  const { mei, maxBins } = ZAIRYO_KBN[kbn];
  return `${mei}のビンは ${maxBins} つまでです（帳票の${mei}の列が ${maxBins} 列のため）。使わなくなったビンを削除するか、ほかの材料区分にしてから登録してください。`;
};

export function parseBin(v: FormValues): Parsed<BinInput> {
  return gather({
    binNo: field('bin_no', codeField(v['bin_no'], 'ビン番号', parseBinNo, '1〜13 の整数（帳票の列が 13 ビン分のため）')),
    zairyoKbn: field('zairyo_kbn', codeField(v['zairyo_kbn'], '材料区分', parseZairyoKbn, '1〜6 の整数')),
    zairyoMei: field('zairyo_mei', textField(v['zairyo_mei'], '材料名', BIN_MAX.zairyoMei, true)),
    keiryoKeta: field('keiryo_keta', codeField(v['keiryo_keta'], '計量値の小数桁', parseKeiryoKeta, '0〜4 の整数')),
    shiyo: field('shiyo', { ok: true, value: flagField(v['shiyo']) }),
    binKigo: field('bin_kigo', codeField(v['bin_kigo'], 'ビン記号', parseBinKigo, `半角英数字 ${BIN_MAX.binKigo} 文字以内`)),
  });
}
