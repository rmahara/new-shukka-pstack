// DB の行を型にする (設計書 1.3 の 2 つ目の境界)。ここを通った値は、内側の層が信じてよい。
// DB の CHECK を通った行だけが入るので、parse に失敗したら DB が壊れている。黙って直さず例外にする。
import { parseDec, type Dec } from '../domain/decimal.ts';
import { parseRole, type Role } from '../domain/auth-policy.ts';
import {
  parseBinKigo, parseBinNo, parseHaigoNo, parseKeiryoKeta, parseKeiyakuCd, parseSaKeta, parseZairyoKbn,
  type BinNo, type HaigoNo, type KeiyakuCd, type SaKeta,
} from '../domain/primitives.ts';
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
