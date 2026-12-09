// 旧 DB と、そこから作った新 DB の突き合わせ (設計書 9 章 P3 の検証)。移行のコードとは別に、SQL だけで書く。
// 旧と新に同じ並びの列を取る SQL をかけ、行ごとにそのまま比べる。値は文字のまま比べるので、小数の桁も合う。
// 旧のバッチの値が行ごとに食い違うデータ (01 R-D15) は、新で 1 つにするので、このファイルでは差になる。旧サンプル用。
import type Database from 'better-sqlite3';

type Cell = string | number | null;

type Comparison = { readonly name: string; readonly legacySql: string; readonly newSql: string };

const BATCH_KEY = 'SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU, BATCH_NO';
const BATCH_KEY_NEW = 'shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no';

const COMPARISONS: readonly Comparison[] = [
  {
    name: 'M_KEIYAKU → m_keiyaku',
    legacySql: "SELECT upper(KEIYAKU_CD), SEKOSHA_MEI, GENBA_MEI, COALESCE(GENBA_JUSHO, ''), COALESCE(TEL, ''), COALESCE(BIKO, '') FROM M_KEIYAKU",
    newSql: 'SELECT keiyaku_cd, sekosha_mei, genba_mei, genba_jusho, tel, biko FROM m_keiyaku',
  },
  {
    name: 'M_HAIGO → m_haigo',
    legacySql: "SELECT upper(HAIGO_NO), YOBIKATA, YOBI_KYODO, SLUMP, SAIDAI_SUNPO, COALESCE(CEMENT_SHURUI, ''), YOSEKI_WARIMASHI, COALESCE(BIKO, ''), SAIKOTSUZAI_RITSU FROM M_HAIGO",
    newSql: 'SELECT haigo_no, yobikata, yobi_kyodo, slump, saidai_sunpo, cement_shurui, yoseki_warimashi, biko, saikotsuzai_ritsu FROM m_haigo',
  },
  {
    name: 'M_BIN → m_bin',
    legacySql: 'SELECT BIN_NO, ZAIRYO_KBN, ZAIRYO_MEI, KEIRYO_KETA, SHIYO_FLG, upper(BIN_KIGO) FROM M_BIN',
    newSql: 'SELECT bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo FROM m_bin',
  },
  {
    name: 'M_HAIGO_TANNI → m_haigo_tanni',
    legacySql: 'SELECT upper(HAIGO_NO), BIN_NO, HAIGO_RYO, TANNI_RYO, KONGO_HIRITSU FROM M_HAIGO_TANNI',
    newSql: 'SELECT haigo_no, bin_no, haigo_ryo, tanni_ryo, kongo_hiritsu FROM m_haigo_tanni',
  },
  {
    name: 'M_SETTEI (キーと値) → m_settei (1 行)',
    legacySql: `SELECT ${['KAISHA_MEI', 'KOJO_MEI', 'HANTEI_KIJUN_1', 'HANTEI_KIJUN_2', 'HANTEI_KIJUN_3', 'HANTEI_KIJUN_4', 'HANTEI_KIJUN_5', 'HANTEI_KIJUN_6']
      .map((k) => `(SELECT SETTEI_CHI FROM M_SETTEI WHERE SETTEI_KEY = '${k}')`).join(', ')},
      (SELECT CAST(SETTEI_CHI AS INTEGER) FROM M_SETTEI WHERE SETTEI_KEY = 'GOSA_INJI_KETA')`,
    newSql: 'SELECT kaisha_mei, kojo_mei, hantei_kijun_1, hantei_kijun_2, hantei_kijun_3, hantei_kijun_4, hantei_kijun_5, hantei_kijun_6, sa_keta FROM m_settei',
  },
  {
    name: 'T_YOTEI → t_shukka + t_yotei',
    legacySql: "SELECT SHUKKA_BI, SHUKKA_NO, EDABAN, upper(KEIYAKU_CD), upper(HAIGO_NO), YOTEI_SURYO, KAISHI_JIKOKU, COALESCE(BIKO, '') FROM T_YOTEI",
    newSql: `SELECT y.shukka_bi, y.shukka_no, y.edaban, s.keiyaku_cd, y.haigo_no, y.yotei_suryo, y.kaishi_jikoku, y.biko
             FROM t_yotei y JOIN t_shukka s ON s.shukka_bi = y.shukka_bi AND s.shukka_no = y.shukka_no`,
  },
  {
    name: 'T_YOTEI_SHIJI (SHIJI_RYO が空でない行) → t_yotei_shiji',
    legacySql: "SELECT SHUKKA_BI, SHUKKA_NO, EDABAN, BIN_NO, SHIJI_RYO FROM T_YOTEI_SHIJI WHERE SHIJI_RYO IS NOT NULL AND SHIJI_RYO <> ''",
    newSql: 'SELECT shukka_bi, shukka_no, edaban, bin_no, shiji_ryo FROM t_yotei_shiji',
  },
  {
    name: 'T_JISSEKI → t_jisseki (契約と配合は予定から引く)',
    legacySql: 'SELECT SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU, upper(KEIYAKU_CD), upper(HAIGO_NO), SHA_BAN, SEIZO_RYO, HATSU_JIKOKU, TOJITSU_RUIKEI_DAISU FROM T_JISSEKI',
    newSql: `SELECT j.shukka_bi, j.shukka_no, j.edaban, j.ruikei_daisu, s.keiyaku_cd, y.haigo_no, j.sha_ban, j.seizo_ryo, j.hatsu_jikoku, j.tojitsu_ruikei_daisu
             FROM t_jisseki j
             JOIN t_yotei y ON y.shukka_bi = j.shukka_bi AND y.shukka_no = j.shukka_no AND y.edaban = j.edaban
             JOIN t_shukka s ON s.shukka_bi = y.shukka_bi AND s.shukka_no = y.shukka_no`,
  },
  {
    name: 'T_DOKAJU (行) → t_batch + t_batch_meisai',
    legacySql: `SELECT ${BATCH_KEY}, BIN_NO, RUIKEI_BATCH_NO, KEIRYO_JIKOKU, NERI_RYO, SETTEI_CHI, KEIRYO_CHI, HYOMENSUI_RITSU FROM T_DOKAJU`,
    newSql: `SELECT ${BATCH_KEY_NEW.split(', ').map((c) => `b.${c}`).join(', ')}, m.bin_no, b.ruikei_batch_no, b.keiryo_jikoku, b.neri_ryo, m.settei_chi, m.keiryo_chi, m.hyomensui_ritsu
             FROM t_batch b JOIN t_batch_meisai m ON ${BATCH_KEY_NEW.split(', ').map((c) => `m.${c} = b.${c}`).join(' AND ')}`,
  },
];

const rowsOf = (db: Database.Database, sql: string): string[] =>
  (db.prepare(sql).raw().all() as Cell[][]).map((row) => JSON.stringify(row)).toSorted();

/** 旧にだけある行、新にだけある行 (多重集合の差) */
function difference(legacyRows: readonly string[], newRows: readonly string[]): { onlyLegacy: string[]; onlyNew: string[] } {
  const remaining = new Map<string, number>();
  for (const r of newRows) remaining.set(r, (remaining.get(r) ?? 0) + 1);
  const onlyLegacy: string[] = [];
  for (const r of legacyRows) {
    const left = remaining.get(r) ?? 0;
    if (left > 0) remaining.set(r, left - 1);
    else onlyLegacy.push(r);
  }
  const onlyNew = [...remaining].flatMap(([row, n]) => Array.from({ length: n }, () => row));
  return { onlyLegacy, onlyNew };
}

export type CompareResult = {
  /** 表ごとの (旧の行数, 新の行数)。件数の突き合わせ */
  readonly counts: readonly { readonly name: string; readonly legacy: number; readonly migrated: number }[];
  /** 食い違い。空なら全部の行が全部の列で合った */
  readonly differences: readonly string[];
};

export function compareLegacyWithNew(legacy: Database.Database, target: Database.Database): CompareResult {
  const results = COMPARISONS.map((c) => {
    const legacyRows = rowsOf(legacy, c.legacySql);
    const newRows = rowsOf(target, c.newSql);
    return { name: c.name, legacyRows, newRows, ...difference(legacyRows, newRows) };
  });
  return {
    counts: results.map((r) => ({ name: r.name, legacy: r.legacyRows.length, migrated: r.newRows.length })),
    differences: results.flatMap((r) => [
      ...r.onlyLegacy.slice(0, 3).map((row) => `${r.name}: 旧にだけある行 ${row}`),
      ...r.onlyNew.slice(0, 3).map((row) => `${r.name}: 新にだけある行 ${row}`),
    ]),
  };
}

/** 番号が 1 から欠けずに並んでいない組を返す SQL (組ごとに、番号の最大と行数が違う) */
const GAPS: readonly { readonly name: string; readonly sql: string }[] = [
  { name: '出荷日ごとの出荷No', sql: 'SELECT shukka_bi FROM t_shukka GROUP BY shukka_bi HAVING MAX(shukka_no) <> COUNT(*)' },
  { name: '出荷Noごとの枝番', sql: 'SELECT shukka_bi, shukka_no FROM t_yotei GROUP BY shukka_bi, shukka_no HAVING MAX(edaban) <> COUNT(*)' },
  { name: '予定ごとの累計台数', sql: 'SELECT shukka_bi, shukka_no, edaban FROM t_jisseki GROUP BY shukka_bi, shukka_no, edaban HAVING MAX(ruikei_daisu) <> COUNT(*)' },
  { name: '出荷日ごとの当日伝票累計台数', sql: 'SELECT shukka_bi FROM t_jisseki GROUP BY shukka_bi HAVING MAX(tojitsu_ruikei_daisu) <> COUNT(*)' },
  { name: '出荷日ごとの当日累計バッチ数', sql: 'SELECT shukka_bi FROM t_batch GROUP BY shukka_bi HAVING MAX(ruikei_batch_no) <> COUNT(*)' },
];

/**
 * 新 DB の中の整合。外部キー、integrity_check、出荷No・枝番・累計の並び。
 * 欠番がないことは旧サンプルの性質 (旧は欠番を許す。01 §4.2.2) なので、旧サンプルにだけ確かめる。
 */
export function checkNewDbConsistency(target: Database.Database): string[] {
  const problems: string[] = [];
  const fk = target.pragma('foreign_key_check') as unknown[];
  if (fk.length > 0) problems.push(`外部キーの違反が ${fk.length} 件`);
  const integrity = target.pragma('integrity_check', { simple: true });
  if (integrity !== 'ok') problems.push(`integrity_check: ${String(integrity)}`);
  const doubled = target.prepare('SELECT shukka_bi, keiyaku_cd FROM t_shukka GROUP BY shukka_bi, keiyaku_cd HAVING COUNT(*) > 1').all();
  if (doubled.length > 0) problems.push(`同じ日・同じ契約に出荷No が 2 つ以上: ${JSON.stringify(doubled)}`);
  for (const g of GAPS) {
    const found = target.prepare(g.sql).all();
    if (found.length > 0) problems.push(`${g.name}に欠番: ${JSON.stringify(found)}`);
  }
  return problems;
}
