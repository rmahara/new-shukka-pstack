// 動荷重 (バッチ) (01 §2.3)。見出し (t_batch) と明細 (t_batch_meisai) は 1 つのトランザクションで書き、見出しの version で明細ごと守る (設計書 7.3 の 5)。
// 当日累計バッチ数とバッチ数は利用者が入れた値を使い、重なりは書き込みのロックを取った後に調べる。一意制約が最後の守り (設計書 4.2)。
import type Database from 'better-sqlite3';
import { toText } from '../domain/decimal.ts';
import { kyogo, nai, nyuryokuErrors, okKekka, type FieldError, type Kekka } from '../domain/kekka.ts';
import type { MeisaiRow } from '../domain/meisai.ts';
import type { BatchNo, RuikeiBatchNo, ShukkaBi } from '../domain/primitives.ts';
import type { BatchInput, BatchShinkiInput } from '../domain/rules/dokaju.ts';
import type { TanniBin } from '../domain/rules/haigo.ts';
import { tsugiBatchNo, tsugiRuikeiBatchNo } from '../domain/saiban.ts';
import { formatYotei, type BatchKey, type DenpyoKey } from '../domain/shukka-key.ts';
import { toBatchRow, toBin, toMeisaiRow, type BatchRow, type Row } from '../db/rows.ts';
import { whyUnchanged } from './optimistic.ts';
import { writeTx } from './tx.ts';

const SELECT_BATCH = `
  SELECT b.shukka_bi, b.shukka_no, b.edaban, b.ruikei_daisu, b.batch_no, b.ruikei_batch_no, b.keiryo_jikoku, b.neri_ryo, b.version,
         j.sha_ban, k.genba_mei, y.haigo_no
  FROM t_batch b
  JOIN t_jisseki j ON j.shukka_bi = b.shukka_bi AND j.shukka_no = b.shukka_no AND j.edaban = b.edaban AND j.ruikei_daisu = b.ruikei_daisu
  JOIN t_yotei y ON y.shukka_bi = j.shukka_bi AND y.shukka_no = j.shukka_no AND y.edaban = j.edaban
  JOIN t_shukka s ON s.shukka_bi = y.shukka_bi AND s.shukka_no = y.shukka_no
  JOIN m_keiyaku k ON k.keiyaku_cd = s.keiyaku_cd`;

const DENPYO_WHERE = 'shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ?';
/** バッチのキーの条件。表の名前か別名 (table) を付けて、結合した問い合わせでも使う */
const batchWhere = (table: string): string => `${table}.shukka_bi = ? AND ${table}.shukka_no = ? AND ${table}.edaban = ? AND ${table}.ruikei_daisu = ? AND ${table}.batch_no = ?`;
const BATCH_WHERE = batchWhere('t_batch');
const MEISAI_WHERE = batchWhere('t_batch_meisai');
const denpyoParams = (key: DenpyoKey): readonly [string, number, number, number] => [key.shukkaBi, key.shukkaNo, key.edaban, key.ruikeiDaisu];
const batchParams = (key: BatchKey): readonly [string, number, number, number, number] => [...denpyoParams(key), key.batchNo];

/** その日のバッチ。計量時刻・当日累計バッチ数・出荷No・枝番・累計台数・バッチ数の順 (01 §1.3)。計量時刻が空の旧データは先頭 */
export function listBatch(db: Database.Database, bi: ShukkaBi): readonly BatchRow[] {
  const order = 'b.keiryo_jikoku, b.ruikei_batch_no, b.shukka_no, b.edaban, b.ruikei_daisu, b.batch_no';
  return (db.prepare(`${SELECT_BATCH} WHERE b.shukka_bi = ? ORDER BY ${order}`).all(bi) as Row[]).map(toBatchRow);
}

export type BatchDetail = BatchRow & { readonly meisai: readonly MeisaiRow[] };

/** 見出しと明細。明細はビン番号順。今のビンの材料区分で kind を決める */
export function findBatch(db: Database.Database, key: BatchKey): BatchDetail | null {
  const head = db.prepare(`${SELECT_BATCH} WHERE ${batchWhere('b')}`).get(...batchParams(key)) as Row | undefined;
  if (head === undefined) return null;
  const meisai = db.prepare(
    `SELECT t_batch_meisai.bin_no, settei_chi, keiryo_chi, hyomensui_ritsu, zairyo_kbn
     FROM t_batch_meisai JOIN m_bin ON m_bin.bin_no = t_batch_meisai.bin_no WHERE ${MEISAI_WHERE} ORDER BY t_batch_meisai.bin_no`,
  ).all(...batchParams(key)) as Row[];
  return { ...toBatchRow(head), meisai: meisai.map(toMeisaiRow) };
}

/** 1 伝票のバッチ全部 (明細つき)。バッチ数の順。帳票の計算の入力に使う */
export function listBatchOfDenpyo(db: Database.Database, key: DenpyoKey): readonly BatchDetail[] {
  const rows = db.prepare(`${SELECT_BATCH} WHERE b.shukka_bi = ? AND b.shukka_no = ? AND b.edaban = ? AND b.ruikei_daisu = ? ORDER BY b.batch_no`).all(...denpyoParams(key)) as Row[];
  return rows.flatMap((row) => {
    const detail = findBatch(db, toBatchRow(row).key);
    return detail === null ? [] : [detail];
  });
}

/**
 * 明細に出すビン (01 R-D09)。使用中のビンと、そのバッチに登録済みのビン (使用をやめたビンも) を、ビン番号順に。
 * 新規 (key が null) は使用中のビンだけ。
 */
export function meisaiBins(db: Database.Database, key: BatchKey | null): readonly TanniBin[] {
  const rows =
    key === null
      ? db.prepare('SELECT * FROM m_bin WHERE shiyo = 1 ORDER BY bin_no').all()
      : db.prepare(`SELECT * FROM m_bin WHERE shiyo = 1 OR bin_no IN (SELECT bin_no FROM t_batch_meisai WHERE ${MEISAI_WHERE}) ORDER BY bin_no`).all(...batchParams(key));
  return (rows as Row[]).map(toBin);
}

const maxOf = (db: Database.Database, sql: string, ...params: readonly (string | number)[]): number | null =>
  (db.prepare(sql).get(...params) as { m: number | null }).m;

/** 新規の画面に出す初期値。上限の次は null (番号を示さない) */
export type Mokuteki = { readonly batchNo: BatchNo | null; readonly ruikeiBatchNo: RuikeiBatchNo | null };

/** 今の最大 + 1 を読むだけの目安。登録のときの検査ではない (01 R-D01、R-D02) */
export function mokuteki(db: Database.Database, denpyo: DenpyoKey): Mokuteki {
  const batchNo = tsugiBatchNo(maxOf(db, `SELECT MAX(batch_no) AS m FROM t_batch WHERE ${DENPYO_WHERE}`, ...denpyoParams(denpyo)));
  const ruikeiBatchNo = tsugiRuikeiBatchNo(maxOf(db, 'SELECT MAX(ruikei_batch_no) AS m FROM t_batch WHERE shukka_bi = ?', denpyo.shukkaBi));
  return { batchNo: batchNo.ok ? batchNo.no : null, ruikeiBatchNo: ruikeiBatchNo.ok ? ruikeiBatchNo.no : null };
}

const hyoji = (key: DenpyoKey): string => `出荷No ${formatYotei(key)} の伝票No ${key.ruikeiDaisu}`;
const tsuginoHint = (next: number | null): string => (next === null ? 'ほかの番号を入力してください。' : `ほかの番号（次の番号は ${next}）を入力してください。`);

/** バッチ数の重なり (R-D03)。新規のときだけ調べる */
function batchNoError(db: Database.Database, key: BatchKey): FieldError | null {
  if (db.prepare(`SELECT 1 FROM t_batch WHERE ${BATCH_WHERE}`).get(...batchParams(key)) === undefined) return null;
  const next = mokuteki(db, key).batchNo;
  return { field: 'batch_no', message: `バッチ数 ${key.batchNo} は、${hyoji(key)} ですでに使っています。バッチ数は伝票の中の番号です。${tsuginoHint(next)}` };
}

/** 当日累計バッチ数の重なり (R-D04)。更新 (self がある) は自分以外のバッチと比べる。新規は、その日の全バッチと比べる */
function ruikeiBatchNoError(db: Database.Database, key: BatchKey, ruikeiBatchNo: RuikeiBatchNo, self: BatchKey | null): FieldError | null {
  const notSelf = self === null ? '' : ` AND NOT (${batchWhere('b')})`;
  const row = db.prepare(`${SELECT_BATCH} WHERE b.shukka_bi = ? AND b.ruikei_batch_no = ?${notSelf} LIMIT 1`).get(key.shukkaBi, ruikeiBatchNo, ...(self === null ? [] : batchParams(self))) as Row | undefined;
  if (row === undefined) return null;
  const next = mokuteki(db, key).ruikeiBatchNo;
  return { field: 'ruikei_batch_no', message: `当日累計バッチ数 ${ruikeiBatchNo} は、この出荷日に ${hyoji(toBatchRow(row).key)} で使っています。当日累計バッチ数は1日の通し番号です。${tsuginoHint(next)}` };
}

/** 明細を書く。バッチの行を全部消して、入力の行を入れ直す (R-D10)。削除は明細だけ */
function writeMeisai(db: Database.Database, key: BatchKey, meisai: readonly MeisaiRow[]): void {
  db.prepare(`DELETE FROM t_batch_meisai WHERE ${MEISAI_WHERE}`).run(...batchParams(key));
  const insert = db.prepare(
    `INSERT INTO t_batch_meisai (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, bin_no, settei_chi, keiryo_chi, hyomensui_ritsu) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const m of meisai) {
    insert.run(...batchParams(key), m.binNo, toText(m.settei), toText(m.keiryo), m.kind === 'kotsuzai' && m.hyomensui !== null ? toText(m.hyomensui) : null);
  }
}

/** 新規 (R-D03、R-D04、R-D10、R-D12)。伝票がなければ nai。重なりは、書き込みのロックを取った後に調べる */
export function createBatch(db: Database.Database, denpyo: DenpyoKey, input: BatchShinkiInput): Kekka<BatchKey> {
  return writeTx(db, (): Kekka<BatchKey> => {
    if (db.prepare(`SELECT 1 FROM t_jisseki WHERE ${DENPYO_WHERE}`).get(...denpyoParams(denpyo)) === undefined) return nai;
    const key: BatchKey = { ...denpyo, batchNo: input.batchNo };
    const errors = [batchNoError(db, key), ruikeiBatchNoError(db, key, input.ruikeiBatchNo, null)].filter((e): e is FieldError => e !== null);
    if (errors.length > 0) return nyuryokuErrors(errors);
    db.prepare(
      `INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(...batchParams(key), input.ruikeiBatchNo, input.keiryoJikoku, toText(input.neriRyo));
    writeMeisai(db, key, input.meisai);
    return okKekka(key);
  });
}

/**
 * 更新 (R-D10、R-D11)。バッチがなければ nai (作り直さない)、version が合わなければ kyogo。
 * 明細の入れ直しは、見出しの version が合ったときだけ行う。
 */
export function updateBatch(db: Database.Database, key: BatchKey, input: BatchInput, version: number): Kekka<void> {
  return writeTx(db, (): Kekka<void> => {
    const row = db.prepare(`SELECT version FROM t_batch WHERE ${BATCH_WHERE}`).get(...batchParams(key)) as { version: number } | undefined;
    if (row === undefined) return nai;
    if (row.version !== version) return kyogo;
    const error = ruikeiBatchNoError(db, key, input.ruikeiBatchNo, key);
    if (error !== null) return nyuryokuErrors([error]);
    const result = db.prepare(
      `UPDATE t_batch SET ruikei_batch_no = ?, keiryo_jikoku = ?, neri_ryo = ?, version = version + 1 WHERE ${BATCH_WHERE} AND version = ?`,
    ).run(input.ruikeiBatchNo, input.keiryoJikoku, toText(input.neriRyo), ...batchParams(key), version);
    if (result.changes !== 1) return whyUnchanged(db, 't_batch', BATCH_WHERE, ...batchParams(key));
    writeMeisai(db, key, input.meisai);
    return okKekka(undefined);
  });
}

/** 削除 (R-D13)。明細は ON DELETE CASCADE でいっしょに消える。止める条件はない。当日累計バッチ数とバッチ数は振り直さない */
export function deleteBatch(db: Database.Database, key: BatchKey, version: number): Kekka<void> {
  return writeTx(db, (): Kekka<void> => {
    const result = db.prepare(`DELETE FROM t_batch WHERE ${BATCH_WHERE} AND version = ?`).run(...batchParams(key), version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 't_batch', BATCH_WHERE, ...batchParams(key));
  });
}
