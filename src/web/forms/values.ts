// フォームの値 (文字列の表) の読み書き。送られた表から文字列の値だけを取り (ファイルや配列は捨てる)、DB の行を入力欄の値にする。
import type { Context } from 'hono';
import { toFixed, toText } from '../../domain/decimal.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { MEISAI_FIELD } from '../../domain/rules/dokaju.ts';
import { hyojiSuchi, TANNI_FIELD, type StoredTanniRow, type TanniBin } from '../../domain/rules/haigo.ts';
import { kijunField } from '../../domain/rules/settei.ts';
import { ZAIRYO_KBNS } from '../../domain/zairyo-kbn.ts';
import type { BinRow, HaigoRow, JissekiRow, KeiyakuRow, SetteiRow, YoteiRow } from '../../db/rows.ts';
import type { BinNo } from '../../domain/primitives.ts';
import type { BatchDetail, Mokuteki } from '../../usecase/dokaju.ts';

/** 送られたフォームから、文字列の値だけを取る。同じ名前が複数あれば先頭だけ */
export async function readForm(c: Context): Promise<FormValues> {
  const body = await c.req.parseBody();
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(body)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === 'string') values[name] = first;
  }
  return values;
}

const onOff = (yes: boolean): string => (yes ? 'on' : '');

export const keiyakuToValues = (r: KeiyakuRow): FormValues => ({
  keiyaku_cd: r.keiyakuCd, sekosha_mei: r.sekoshaMei, genba_mei: r.genbaMei, genba_jusho: r.genbaJusho, tel: r.tel, biko: r.biko, yuko: onOff(r.yuko),
});

export const binToValues = (r: BinRow): FormValues => ({
  bin_no: String(r.binNo), zairyo_kbn: String(r.kbn), zairyo_mei: r.zairyoMei, keiryo_keta: String(r.keta), shiyo: onOff(r.shiyo), bin_kigo: r.kigo,
});

export const setteiToValues = (r: SetteiRow): FormValues => ({
  kaisha_mei: r.kaishaMei, kojo_mei: r.kojoMei, sa_keta: String(r.saKeta),
  ...Object.fromEntries(ZAIRYO_KBNS.map((kbn) => [kijunField(kbn), toText(r.hanteiKijun[kbn])])),
});

/** 配合の上段と、使用中のビンごとの単位量 (比率は小数 1 桁、単位量と配合表単位量はビンの桁で出す) */
export function haigoToValues(r: HaigoRow, bins: readonly TanniBin[], stored: ReadonlyMap<BinNo, StoredTanniRow>): FormValues {
  return {
    haigo_no: r.haigoNo, yobikata: r.yobikata, yobi_kyodo: r.yobiKyodo === null ? '' : String(r.yobiKyodo), slump: r.slump === null ? '' : String(r.slump),
    saidai_sunpo: r.saidaiSunpo === null ? '' : String(r.saidaiSunpo), cement_shurui: r.cementShurui, yoseki_warimashi: toText(r.yosekiWarimashi),
    biko: r.biko, saikotsuzai_ritsu: r.saikotsuzaiRitsu === null ? '' : toText(r.saikotsuzaiRitsu), yuko: onOff(r.yuko),
    ...tanniToValues(bins, stored),
  };
}

export function tanniToValues(bins: readonly TanniBin[], stored: ReadonlyMap<BinNo, StoredTanniRow>): FormValues {
  const entries = bins.flatMap((bin) => {
    const row = stored.get(bin.binNo);
    return [
      [TANNI_FIELD.hiritsu(bin.binNo), hyojiSuchi(row?.hiritsu ?? null, 1)],
      [TANNI_FIELD.haigoRyo(bin.binNo), hyojiSuchi(row?.haigoRyo ?? null, bin.keta)],
      [TANNI_FIELD.tanniRyo(bin.binNo), hyojiSuchi(row?.tanniRyo ?? null, bin.keta)],
    ] as const;
  });
  return Object.fromEntries(entries);
}

/** 予定の入力欄の値。予定数量は小数 2 桁の書式で出す (01 §1.1) */
export const yoteiToValues = (r: YoteiRow): FormValues => ({
  shukka_bi: r.key.shukkaBi, keiyaku_cd: r.keiyakuCd, haigo_no: r.haigoNo, yotei_suryo: toFixed(r.yoteiSuryo, 2), kaishi_jikoku: r.kaishiJikoku, biko: r.biko,
});

/** 伝票の入力欄の値。製造量は小数 2 桁の書式で出す (01 §1.2) */
export const jissekiToValues = (r: JissekiRow): FormValues => ({ sha_ban: r.shaBan, seizo_ryo: toFixed(r.seizoRyo, 2), hatsu_jikoku: r.hatsuJikoku });

const blank = (value: number | null): string => (value === null ? '' : String(value));

/** 新規のバッチの入力欄の値。番号は目安の初期値 (上限の次は空)。明細は空欄 (01 R-D01、R-D02、R-D09) */
export const batchShinkiValues = (mokuteki: Mokuteki | null): FormValues => ({
  batch_no: blank(mokuteki?.batchNo ?? null), ruikei_batch_no: blank(mokuteki?.ruikeiBatchNo ?? null), keiryo_jikoku: '', neri_ryo: '',
});

/** 登録済みのバッチの入力欄の値。練量は小数 2 桁、設定値・計量値・表面水率はビンの桁と値の桁の大きい方で出し、丸めない (01 R-D07、設計書 8 章 No.16) */
export function batchToValues(r: BatchDetail, bins: readonly TanniBin[]): FormValues {
  const byBin = new Map(r.meisai.map((m) => [m.binNo, m] as const));
  const meisai = bins.flatMap((bin) => {
    const m = byBin.get(bin.binNo);
    return [
      [MEISAI_FIELD.settei(bin.binNo), hyojiSuchi(m?.settei ?? null, bin.keta)],
      [MEISAI_FIELD.keiryo(bin.binNo), hyojiSuchi(m?.keiryo ?? null, bin.keta)],
      [MEISAI_FIELD.hyomensui(bin.binNo), m?.kind === 'kotsuzai' ? hyojiSuchi(m.hyomensui, 1) : ''],
    ] as const;
  });
  return {
    ruikei_batch_no: String(r.ruikeiBatchNo), keiryo_jikoku: r.keiryoJikoku ?? '', neri_ryo: toFixed(r.neriRyo, 2), ...Object.fromEntries(meisai),
  };
}
