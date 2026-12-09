// 旧 DB (legacy-shukka の 9 表) と同じ形の、小さな架空データ。テストの中で SQL から作る。
// 傾向は旧サンプルと同じ (契約 K001〜、配合 英字 1 + 数字 5 桁、ビン記号は区分の頭 + 連番、出荷日ごとに予定・伝票・バッチ)。
import Database from 'better-sqlite3';

// 旧の CREATE TABLE (Common/DbInit.cs) と同じ列。外部キーも制約もない
export const LEGACY_DDL = `
CREATE TABLE M_BIN (BIN_NO INTEGER NOT NULL PRIMARY KEY, ZAIRYO_KBN INTEGER NOT NULL, ZAIRYO_MEI TEXT, KEIRYO_KETA INTEGER NOT NULL DEFAULT 0, SHIYO_FLG INTEGER NOT NULL DEFAULT 1, BIN_KIGO TEXT);
CREATE TABLE M_HAIGO (HAIGO_NO TEXT NOT NULL PRIMARY KEY, YOBIKATA TEXT, YOBI_KYODO INTEGER, SLUMP INTEGER, SAIDAI_SUNPO INTEGER, CEMENT_SHURUI TEXT, YOSEKI_WARIMASHI TEXT, BIKO TEXT, SAIKOTSUZAI_RITSU TEXT);
CREATE TABLE M_HAIGO_TANNI (HAIGO_NO TEXT NOT NULL, BIN_NO INTEGER NOT NULL, HAIGO_RYO TEXT, TANNI_RYO TEXT, KONGO_HIRITSU TEXT, PRIMARY KEY (HAIGO_NO, BIN_NO));
CREATE TABLE M_KEIYAKU (KEIYAKU_CD TEXT NOT NULL PRIMARY KEY, SEKOSHA_MEI TEXT, GENBA_MEI TEXT, GENBA_JUSHO TEXT, TEL TEXT, BIKO TEXT);
CREATE TABLE M_SETTEI (SETTEI_KEY TEXT NOT NULL PRIMARY KEY, SETTEI_CHI TEXT, BIKO TEXT);
CREATE TABLE T_DOKAJU (SHUKKA_BI TEXT NOT NULL, SHUKKA_NO INTEGER NOT NULL, EDABAN INTEGER NOT NULL, RUIKEI_DAISU INTEGER NOT NULL, BATCH_NO INTEGER NOT NULL, BIN_NO INTEGER NOT NULL, RUIKEI_BATCH_NO INTEGER, KEIRYO_JIKOKU TEXT, NERI_RYO TEXT, SETTEI_CHI TEXT, KEIRYO_CHI TEXT, HYOMENSUI_RITSU TEXT, PRIMARY KEY (SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU, BATCH_NO, BIN_NO));
CREATE TABLE T_JISSEKI (SHUKKA_BI TEXT NOT NULL, SHUKKA_NO INTEGER NOT NULL, EDABAN INTEGER NOT NULL, RUIKEI_DAISU INTEGER NOT NULL, KEIYAKU_CD TEXT, HAIGO_NO TEXT, SHA_BAN TEXT, SEIZO_RYO TEXT, HATSU_JIKOKU TEXT, TOJITSU_RUIKEI_DAISU INTEGER, PRIMARY KEY (SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU));
CREATE TABLE T_YOTEI (SHUKKA_BI TEXT NOT NULL, SHUKKA_NO INTEGER NOT NULL, EDABAN INTEGER NOT NULL, KEIYAKU_CD TEXT, HAIGO_NO TEXT, YOTEI_SURYO TEXT, KAISHI_JIKOKU TEXT, BIKO TEXT, PRIMARY KEY (SHUKKA_BI, SHUKKA_NO, EDABAN));
CREATE TABLE T_YOTEI_SHIJI (SHUKKA_BI TEXT NOT NULL, SHUKKA_NO INTEGER NOT NULL, EDABAN INTEGER NOT NULL, BIN_NO INTEGER NOT NULL, SHIJI_RYO TEXT, PRIMARY KEY (SHUKKA_BI, SHUKKA_NO, EDABAN, BIN_NO));
`;

export type Value = string | number | null;

/** 旧の表に行を足す。列の数は 1 行目に合わせる */
export function insert(db: Database.Database, table: string, rows: readonly (readonly Value[])[]): void {
  if (rows.length === 0) return;
  const marks = rows[0]?.map(() => '?').join(', ') ?? '';
  const statement = db.prepare(`INSERT INTO ${table} VALUES (${marks})`);
  for (const row of rows) statement.run(...row);
}

/** バッチの明細 (ビンごとの行) を作る。バッチ単位の値は全行に同じ値を入れる (旧の非正規化) */
function dokaju(
  key: readonly [string, number, number, number], batchNo: number, ruikeiBatchNo: number, jikoku: string, neri: string,
  rows: readonly (readonly [number, string, string, string | null])[],
): Value[][] {
  return rows.map(([bin, settei, keiryo, hyomensui]) => [...key, batchNo, bin, ruikeiBatchNo, jikoku, neri, settei, keiryo, hyomensui]);
}

/**
 * 小さな旧 DB を作る。
 * 予定 3 件 (12-01 の 001-01、001-02 と、12-02 の 001-01)、伝票 4 件、バッチ 5 つ、設定は 9 キー全部。
 * 出荷指示配合値は 2 行で、1 行は SHIJI_RYO が NULL (移さない行)。
 */
export function buildLegacyFixture(): Database.Database {
  const db = new Database(':memory:');
  db.exec(LEGACY_DDL);
  insert(db, 'M_BIN', [
    [1, 5, '砕石2005', 0, 1, 'G1'],
    [4, 4, '陸砂', 0, 1, 'S1'],
    [7, 3, '上水道水', 1, 1, 'W1'],
    [8, 1, '普通ポルトランド', 0, 1, 'C1'],
    [11, 6, 'AE減水剤', 2, 0, 'AE1'],
  ]);
  insert(db, 'M_KEIYAKU', [
    ['K001', '架空建設株式会社', '架空市民ホール新築工事', '架空県架空市1-2-3', '000-111-2222', ''],
    ['K002', '見本組', '見本橋補修工事', null, '', '午前のみ受入'],
  ]);
  insert(db, 'M_HAIGO', [
    ['A00001', '普通 24-18-20 N', 24, 18, 20, '普通ポルトランドセメント', '1.015', '', '45.0'],
    ['B00002', '早強 30-15-20 H', null, null, null, '', '1.020', '試験用', null],
  ]);
  insert(db, 'M_HAIGO_TANNI', [
    ['A00001', 1, '900', '900', null],
    ['A00001', 4, '800', '800', '100'],
    ['A00001', 7, '170.0', '170.0', null],
    ['A00001', 8, '300', '300', null],
    ['B00002', 8, null, '350', null],
  ]);
  insert(db, 'M_SETTEI', [
    ['KAISHA_MEI', '架空生コン株式会社', '帳票の会社名'],
    ['KOJO_MEI', '架空第一工場', '工場名'],
    ['HANTEI_KIJUN_1', '1', ''], ['HANTEI_KIJUN_2', '2', ''], ['HANTEI_KIJUN_3', '1', ''],
    ['HANTEI_KIJUN_4', '3', ''], ['HANTEI_KIJUN_5', '3', ''], ['HANTEI_KIJUN_6', '3', ''],
    ['GOSA_INJI_KETA', '1', ''],
  ]);
  insert(db, 'T_YOTEI', [
    ['2026-12-01', 1, 1, 'K001', 'A00001', '5.50', '08:00', '基礎'],
    ['2026-12-01', 1, 2, 'K001', 'B00002', '3.00', '09:00', ''],
    ['2026-12-02', 1, 1, 'K002', 'A00001', '4.00', '08:30', null],
  ]);
  insert(db, 'T_YOTEI_SHIJI', [
    ['2026-12-01', 1, 1, 7, '171.0'],
    ['2026-12-01', 1, 1, 4, null],
  ]);
  insert(db, 'T_JISSEKI', [
    ['2026-12-01', 1, 1, 1, 'K001', 'A00001', '318', '2.75', '08:00', 1],
    ['2026-12-01', 1, 1, 2, 'K001', 'A00001', '526', '2.75', '08:20', 2],
    ['2026-12-01', 1, 2, 1, 'K001', 'B00002', '431', '3.00', '09:00', 3],
    ['2026-12-02', 1, 1, 1, 'K002', 'A00001', '527', '4.00', '08:30', 1],
  ]);
  const bins = [[8, '300', '301'], [7, '170.0', '168.5'], [4, '800', '796'], [1, '900', '905']] as const;
  const rows = (hyomensui: readonly (string | null)[]): (readonly [number, string, string, string | null])[] =>
    bins.map(([bin, settei, keiryo], i) => [bin, settei, keiryo, hyomensui[i] ?? null]);
  insert(db, 'T_DOKAJU', [
    ...dokaju(['2026-12-01', 1, 1, 1], 1, 1, '08:05', '2.75', rows([null, null, '2.5', '0.5'])),
    ...dokaju(['2026-12-01', 1, 1, 2], 1, 2, '08:25', '2.75', rows([null, null, '2.4', '0.6'])),
    ...dokaju(['2026-12-01', 1, 2, 1], 1, 3, '09:05', '1.50', rows([null, null, '2.5', '0.5'])),
    ...dokaju(['2026-12-01', 1, 2, 1], 2, 4, '09:12', '1.50', rows([null, null, '2.5', '0.5'])),
    ...dokaju(['2026-12-02', 1, 1, 1], 1, 1, '08:35', '4.00', rows([null, null, '3.1', '0.9'])),
  ]);
  return db;
}
