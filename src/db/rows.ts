// DB の行を型にする (設計書 1.3 の 2 つ目の境界)。ここを通った値は、内側の層が信じてよい。
// DB の CHECK を通った行だけが入るので、parse に失敗したら DB が壊れている。黙って直さず例外にする。
import { parseDec, type Dec } from '../domain/decimal.ts';
import { parseRole, type Role } from '../domain/auth-policy.ts';
import type { MeisaiRow } from '../domain/meisai.ts';
import { denpyoJotai, yoteiJotai, type DenpyoJotai, type YoteiJotai } from '../domain/jotai.ts';
import {
  parseBatchNo, parseBinKigo, parseBinNo, parseEdaban, parseHaigoNo, parseJikoku, parseKeiryoKeta, parseKeiyakuCd, parseRuikeiBatchNo, parseRuikeiDaisu, parseSaKeta,
  parseShukkaBi, parseShukkaNo, parseTojitsuRuikeiDaisu, parseZairyoKbn,
  type BinNo, type HaigoNo, type Jikoku, type KeiyakuCd, type RuikeiBatchNo, type SaKeta, type TojitsuRuikeiDaisu,
} from '../domain/primitives.ts';
import type { BatchKey, DenpyoKey, YoteiKey } from '../domain/shukka-key.ts';
import { isKotsuzai } from '../domain/zairyo-kbn.ts';
import type { StoredTanniRow, TanniBin } from '../domain/rules/haigo.ts';
import type { HanteiKijun } from '../domain/tanniryo/types.ts';

export type Row = Record<string, unknown>;

function broken(table: string, column: string, value: unknown): never {
  throw new Error(`${table}.${column} の値 ${JSON.stringify(value)} が型に合いません。DB が壊れています`);
}

const need = <T>(table: string, column: string, value: unknown, parsed: T | null): T => (parsed === null ? broken(table, column, value) : parsed);

const str = (table: string, row: Row, column: string): string => {
  const v = row[column];
  return typeof v === 'string' ? v : broken(table, column, v);
};
const int = (table: string, row: Row, column: string): number => {
  const v = row[column];
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : broken(table, column, v);
};
const intOrNull = (table: string, row: Row, column: string): number | null => (row[column] === null ? null : int(table, row, column));
const flag = (table: string, row: Row, column: string): boolean => int(table, row, column) === 1;
const decimal = (table: string, row: Row, column: string): Dec => need(table, column, row[column], typeof row[column] === 'string' ? parseDec(str(table, row, column)) : null);
const decimalOrNull = (table: string, row: Row, column: string): Dec | null => (row[column] === null ? null : decimal(table, row, column));

export type KeiyakuRow = {
  readonly keiyakuCd: KeiyakuCd; readonly sekoshaMei: string; readonly genbaMei: string; readonly genbaJusho: string;
  readonly tel: string; readonly biko: string; readonly yuko: boolean; readonly version: number;
};
export function toKeiyaku(row: Row): KeiyakuRow {
  const t = 'm_keiyaku';
  return {
    keiyakuCd: need(t, 'keiyaku_cd', row['keiyaku_cd'], parseKeiyakuCd(str(t, row, 'keiyaku_cd'))),
    sekoshaMei: str(t, row, 'sekosha_mei'), genbaMei: str(t, row, 'genba_mei'), genbaJusho: str(t, row, 'genba_jusho'),
    tel: str(t, row, 'tel'), biko: str(t, row, 'biko'), yuko: flag(t, row, 'yuko'), version: int(t, row, 'version'),
  };
}

export type HaigoRow = {
  readonly haigoNo: HaigoNo; readonly yobikata: string; readonly yobiKyodo: number | null; readonly slump: number | null;
  readonly saidaiSunpo: number | null; readonly cementShurui: string; readonly yosekiWarimashi: Dec; readonly biko: string;
  readonly saikotsuzaiRitsu: Dec | null; readonly yuko: boolean; readonly version: number;
};
export function toHaigo(row: Row): HaigoRow {
  const t = 'm_haigo';
  return {
    haigoNo: need(t, 'haigo_no', row['haigo_no'], parseHaigoNo(str(t, row, 'haigo_no'))),
    yobikata: str(t, row, 'yobikata'), yobiKyodo: intOrNull(t, row, 'yobi_kyodo'), slump: intOrNull(t, row, 'slump'),
    saidaiSunpo: intOrNull(t, row, 'saidai_sunpo'), cementShurui: str(t, row, 'cement_shurui'),
    yosekiWarimashi: decimal(t, row, 'yoseki_warimashi'), biko: str(t, row, 'biko'),
    saikotsuzaiRitsu: decimalOrNull(t, row, 'saikotsuzai_ritsu'), yuko: flag(t, row, 'yuko'), version: int(t, row, 'version'),
  };
}

/** 計量ビン 1 行。材料名と version を足した、一覧と配合情報の行の元 */
export type BinRow = TanniBin & { readonly version: number };
export function toBin(row: Row): BinRow {
  const t = 'm_bin';
  return {
    binNo: need(t, 'bin_no', row['bin_no'], parseBinNo(int(t, row, 'bin_no'))),
    kbn: need(t, 'zairyo_kbn', row['zairyo_kbn'], parseZairyoKbn(int(t, row, 'zairyo_kbn'))),
    kigo: need(t, 'bin_kigo', row['bin_kigo'], parseBinKigo(str(t, row, 'bin_kigo'))),
    keta: need(t, 'keiryo_keta', row['keiryo_keta'], parseKeiryoKeta(int(t, row, 'keiryo_keta'))),
    shiyo: flag(t, row, 'shiyo'), zairyoMei: str(t, row, 'zairyo_mei'), version: int(t, row, 'version'),
  };
}

export function toTanni(row: Row): { readonly binNo: BinNo; readonly values: StoredTanniRow } {
  const t = 'm_haigo_tanni';
  return {
    binNo: need(t, 'bin_no', row['bin_no'], parseBinNo(int(t, row, 'bin_no'))),
    values: { hiritsu: decimalOrNull(t, row, 'kongo_hiritsu'), haigoRyo: decimalOrNull(t, row, 'haigo_ryo'), tanniRyo: decimalOrNull(t, row, 'tanni_ryo') },
  };
}

/** 出荷指示配合値 (t_yotei_shiji の 1 行)。行があるビンだけが指示を持つ (設計書 2.5) */
export function toShiji(row: Row): { readonly binNo: BinNo; readonly shijiRyo: Dec } {
  const t = 't_yotei_shiji';
  return { binNo: need(t, 'bin_no', row['bin_no'], parseBinNo(int(t, row, 'bin_no'))), shijiRyo: decimal(t, row, 'shiji_ryo') };
}

export type SetteiRow = {
  readonly kaishaMei: string; readonly kojoMei: string; readonly hanteiKijun: HanteiKijun; readonly saKeta: SaKeta; readonly version: number;
};
export function toSettei(row: Row): SetteiRow {
  const t = 'm_settei';
  return {
    kaishaMei: str(t, row, 'kaisha_mei'), kojoMei: str(t, row, 'kojo_mei'),
    hanteiKijun: {
      1: decimal(t, row, 'hantei_kijun_1'), 2: decimal(t, row, 'hantei_kijun_2'), 3: decimal(t, row, 'hantei_kijun_3'),
      4: decimal(t, row, 'hantei_kijun_4'), 5: decimal(t, row, 'hantei_kijun_5'), 6: decimal(t, row, 'hantei_kijun_6'),
    },
    saKeta: need(t, 'sa_keta', row['sa_keta'], parseSaKeta(int(t, row, 'sa_keta'))),
    version: int(t, row, 'version'),
  };
}

export type UserRow = {
  readonly userId: number; readonly loginId: string; readonly shimei: string; readonly passwordHash: string; readonly role: Role;
  readonly yuko: boolean; readonly loginShippai: number; readonly lockMade: string | null;
};
export function toUser(row: Row): UserRow {
  const t = 'm_user';
  const lockMade = row['lock_made'];
  return {
    userId: int(t, row, 'user_id'), loginId: str(t, row, 'login_id'), shimei: str(t, row, 'shimei'), passwordHash: str(t, row, 'password_hash'),
    role: need(t, 'role', row['role'], parseRole(str(t, row, 'role'))), yuko: flag(t, row, 'yuko'), loginShippai: int(t, row, 'login_shippai'),
    lockMade: lockMade === null ? null : str(t, row, 'lock_made'),
  };
}

// ===== 出荷予定と出荷実績 (一覧と 1 件の読み取り。表の結合の結果) =====
function yoteiKeyOf(t: string, row: Row): YoteiKey {
  return {
    shukkaBi: need(t, 'shukka_bi', row['shukka_bi'], parseShukkaBi(str(t, row, 'shukka_bi'))),
    shukkaNo: need(t, 'shukka_no', row['shukka_no'], parseShukkaNo(int(t, row, 'shukka_no'))),
    edaban: need(t, 'edaban', row['edaban'], parseEdaban(int(t, row, 'edaban'))),
  };
}

export type YoteiRow = {
  readonly key: YoteiKey; readonly keiyakuCd: KeiyakuCd; readonly sekoshaMei: string; readonly genbaMei: string;
  readonly haigoNo: HaigoNo; readonly yobikata: string; readonly yoteiSuryo: Dec; readonly kaishiJikoku: Jikoku; readonly biko: string;
  readonly version: number; readonly jotai: YoteiJotai;
};
/** t_yotei に t_shukka (契約)、m_keiyaku、m_haigo を結合した行。jisseki_kensu はその予定の伝票の件数 */
export function toYoteiRow(row: Row): YoteiRow {
  const t = 'yotei';
  return {
    key: yoteiKeyOf(t, row),
    keiyakuCd: need(t, 'keiyaku_cd', row['keiyaku_cd'], parseKeiyakuCd(str(t, row, 'keiyaku_cd'))),
    sekoshaMei: str(t, row, 'sekosha_mei'), genbaMei: str(t, row, 'genba_mei'),
    haigoNo: need(t, 'haigo_no', row['haigo_no'], parseHaigoNo(str(t, row, 'haigo_no'))), yobikata: str(t, row, 'yobikata'),
    yoteiSuryo: decimal(t, row, 'yotei_suryo'), kaishiJikoku: need(t, 'kaishi_jikoku', row['kaishi_jikoku'], parseJikoku(str(t, row, 'kaishi_jikoku'))),
    biko: str(t, row, 'biko'), version: int(t, row, 'version'), jotai: yoteiJotai(int(t, row, 'jisseki_kensu')),
  };
}

export type JissekiRow = {
  readonly key: DenpyoKey; readonly tojitsuRuikeiDaisu: TojitsuRuikeiDaisu; readonly shaBan: string; readonly seizoRyo: Dec; readonly hatsuJikoku: Jikoku;
  readonly version: number; readonly keiyakuCd: KeiyakuCd; readonly sekoshaMei: string; readonly genbaMei: string; readonly haigoNo: HaigoNo;
  readonly jotai: DenpyoJotai;
};
/** t_jisseki に予定の契約と配合 (写しではなく結合) を足した行。batch_kensu はその伝票の動荷重のバッチ数 */
export function toJissekiRow(row: Row): JissekiRow {
  const t = 'jisseki';
  return {
    key: { ...yoteiKeyOf(t, row), ruikeiDaisu: need(t, 'ruikei_daisu', row['ruikei_daisu'], parseRuikeiDaisu(int(t, row, 'ruikei_daisu'))) },
    tojitsuRuikeiDaisu: need(t, 'tojitsu_ruikei_daisu', row['tojitsu_ruikei_daisu'], parseTojitsuRuikeiDaisu(int(t, row, 'tojitsu_ruikei_daisu'))),
    shaBan: str(t, row, 'sha_ban'), seizoRyo: decimal(t, row, 'seizo_ryo'),
    hatsuJikoku: need(t, 'hatsu_jikoku', row['hatsu_jikoku'], parseJikoku(str(t, row, 'hatsu_jikoku'))), version: int(t, row, 'version'),
    keiyakuCd: need(t, 'keiyaku_cd', row['keiyaku_cd'], parseKeiyakuCd(str(t, row, 'keiyaku_cd'))), sekoshaMei: str(t, row, 'sekosha_mei'), genbaMei: str(t, row, 'genba_mei'),
    haigoNo: need(t, 'haigo_no', row['haigo_no'], parseHaigoNo(str(t, row, 'haigo_no'))), jotai: denpyoJotai(int(t, row, 'batch_kensu')),
  };
}

// ===== 動荷重 (バッチの見出しと明細) =====
export type BatchRow = {
  readonly key: BatchKey; readonly ruikeiBatchNo: RuikeiBatchNo; readonly keiryoJikoku: Jikoku | null; readonly neriRyo: Dec; readonly version: number;
  readonly shaBan: string; readonly genbaMei: string; readonly haigoNo: HaigoNo;
};
/** t_batch に伝票 (車番)、予定 (配合)、契約 (現場名) を結合した行。計量時刻は旧データだけ null (設計書 2.6) */
export function toBatchRow(row: Row): BatchRow {
  const t = 'batch';
  const jikoku = row['keiryo_jikoku'];
  return {
    key: {
      ...yoteiKeyOf(t, row), ruikeiDaisu: need(t, 'ruikei_daisu', row['ruikei_daisu'], parseRuikeiDaisu(int(t, row, 'ruikei_daisu'))),
      batchNo: need(t, 'batch_no', row['batch_no'], parseBatchNo(int(t, row, 'batch_no'))),
    },
    ruikeiBatchNo: need(t, 'ruikei_batch_no', row['ruikei_batch_no'], parseRuikeiBatchNo(int(t, row, 'ruikei_batch_no'))),
    keiryoJikoku: jikoku === null ? null : need(t, 'keiryo_jikoku', jikoku, parseJikoku(str(t, row, 'keiryo_jikoku'))),
    neriRyo: decimal(t, row, 'neri_ryo'), version: int(t, row, 'version'),
    shaBan: str(t, row, 'sha_ban'), genbaMei: str(t, row, 'genba_mei'),
    haigoNo: need(t, 'haigo_no', row['haigo_no'], parseHaigoNo(str(t, row, 'haigo_no'))),
  };
}

/**
 * t_batch_meisai に今のビンの材料区分 (zairyo_kbn) を結合した行。表面水率があっても今のビンが骨材でなければ、
 * 表面水率は捨てて sonota として読む。帳票はその値を使わない (設計書 3.4、03 R-T09)。
 */
export function toMeisaiRow(row: Row): MeisaiRow {
  const t = 'batch_meisai';
  const binNo = need(t, 'bin_no', row['bin_no'], parseBinNo(int(t, row, 'bin_no')));
  const kbn = need(t, 'zairyo_kbn', row['zairyo_kbn'], parseZairyoKbn(int(t, row, 'zairyo_kbn')));
  const settei = decimal(t, row, 'settei_chi');
  const keiryo = decimal(t, row, 'keiryo_chi');
  return isKotsuzai(kbn) ? { kind: 'kotsuzai', binNo, settei, keiryo, hyomensui: decimalOrNull(t, row, 'hyomensui_ritsu') } : { kind: 'sonota', binNo, settei, keiryo };
}
