// 旧 DB の 9 表を読む。SELECT だけで、旧 DB には書かない。
import type Database from 'better-sqlite3';
import { LegacyFormatError } from './types.ts';
import type { Raw } from './fields.ts';

/** 旧システムの今の版 (Common/DbInit.cs) の列と主キー。足りなければ旧システムで一度開いてから移行する */
const LEGACY_TABLES = {
  M_KEIYAKU: { columns: ['KEIYAKU_CD', 'SEKOSHA_MEI', 'GENBA_MEI', 'GENBA_JUSHO', 'TEL', 'BIKO'], pk: ['KEIYAKU_CD'] },
  M_HAIGO: {
    columns: ['HAIGO_NO', 'YOBIKATA', 'YOBI_KYODO', 'SLUMP', 'SAIDAI_SUNPO', 'CEMENT_SHURUI', 'YOSEKI_WARIMASHI', 'BIKO', 'SAIKOTSUZAI_RITSU'],
    pk: ['HAIGO_NO'],
  },
  M_HAIGO_TANNI: { columns: ['HAIGO_NO', 'BIN_NO', 'HAIGO_RYO', 'TANNI_RYO', 'KONGO_HIRITSU'], pk: ['HAIGO_NO', 'BIN_NO'] },
  M_BIN: { columns: ['BIN_NO', 'ZAIRYO_KBN', 'ZAIRYO_MEI', 'KEIRYO_KETA', 'SHIYO_FLG', 'BIN_KIGO'], pk: ['BIN_NO'] },
  M_SETTEI: { columns: ['SETTEI_KEY', 'SETTEI_CHI'], pk: ['SETTEI_KEY'] },
  T_YOTEI: {
    columns: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'KEIYAKU_CD', 'HAIGO_NO', 'YOTEI_SURYO', 'KAISHI_JIKOKU', 'BIKO'],
    pk: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN'],
  },
  T_YOTEI_SHIJI: { columns: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'BIN_NO', 'SHIJI_RYO'], pk: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'BIN_NO'] },
  T_JISSEKI: {
    columns: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'RUIKEI_DAISU', 'KEIYAKU_CD', 'HAIGO_NO', 'SHA_BAN', 'SEIZO_RYO', 'HATSU_JIKOKU', 'TOJITSU_RUIKEI_DAISU'],
    pk: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'RUIKEI_DAISU'],
  },
  T_DOKAJU: {
    columns: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'RUIKEI_DAISU', 'BATCH_NO', 'BIN_NO', 'RUIKEI_BATCH_NO', 'KEIRYO_JIKOKU', 'NERI_RYO', 'SETTEI_CHI', 'KEIRYO_CHI', 'HYOMENSUI_RITSU'],
    pk: ['SHUKKA_BI', 'SHUKKA_NO', 'EDABAN', 'RUIKEI_DAISU', 'BATCH_NO', 'BIN_NO'],
  },
} as const;

type LegacyTable = keyof typeof LEGACY_TABLES;

export type LegacyData = { readonly [T in LegacyTable]: readonly Raw[] } & {
  /** 移さない _KYU・_IKO の表 (02 §6.11) */
  readonly leftovers: readonly { readonly table: string; readonly rows: number }[];
};

const TABLE_NAME = /^[A-Za-z0-9_]+$/;

function columnsOf(db: Database.Database, table: string): ReadonlySet<string> {
  const info = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[];
  return new Set(info.map((c) => c.name));
}

/** 旧 DB が、読める形か。足りない表と列を全部集めて 1 つの例外にする */
function assertLegacyShape(db: Database.Database): void {
  const lines = (Object.keys(LEGACY_TABLES) as LegacyTable[]).flatMap((table) => {
    const have = columnsOf(db, table);
    if (have.size === 0) return [`表 ${table} がありません`];
    const missing = LEGACY_TABLES[table].columns.filter((c) => !have.has(c));
    return missing.length === 0 ? [] : [`表 ${table} に列 ${missing.join(', ')} がありません`];
  });
  if (lines.length > 0) {
    throw new LegacyFormatError(`旧 DB が旧システムの今の版の形ではありません。旧システムで一度開いて、起動時の移行を済ませてから渡してください。\n${lines.join('\n')}`);
  }
}

function leftoversOf(db: Database.Database): LegacyData['leftovers'] {
  const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
    .map((r) => r.name)
    .filter((n) => /_(KYU|IKO)$/.test(n) && TABLE_NAME.test(n));
  return names.map((table) => ({ table, rows: (db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number }).c }));
}

export function readLegacy(db: Database.Database): LegacyData {
  assertLegacyShape(db);
  const read = (table: LegacyTable): readonly Raw[] => {
    const { columns, pk } = LEGACY_TABLES[table];
    return db.prepare(`SELECT ${columns.join(', ')} FROM ${table} ORDER BY ${pk.join(', ')}`).all() as Raw[];
  };
  return {
    M_KEIYAKU: read('M_KEIYAKU'),
    M_HAIGO: read('M_HAIGO'),
    M_HAIGO_TANNI: read('M_HAIGO_TANNI'),
    M_BIN: read('M_BIN'),
    M_SETTEI: read('M_SETTEI'),
    T_YOTEI: read('T_YOTEI'),
    T_YOTEI_SHIJI: read('T_YOTEI_SHIJI'),
    T_JISSEKI: read('T_JISSEKI'),
    T_DOKAJU: read('T_DOKAJU'),
    leftovers: leftoversOf(db),
  };
}
