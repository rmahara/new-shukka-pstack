// 計量ビンマスタ (02 §3.2)。区分ごとの本数の上限は、保存するトランザクションの中で調べる (設計書 3.3)。
import type Database from 'better-sqlite3';
import { kinshi, kyogo, nai, okKekka, type FieldError, type Kekka } from '../domain/kekka.ts';
import type { BinNo } from '../domain/primitives.ts';
import { kbnJogenMessage, type BinInput } from '../domain/rules/bin.ts';
import { ZAIRYO_KBN } from '../domain/zairyo-kbn.ts';
import { toBin, type BinRow, type Row } from '../db/rows.ts';
import { count, whyUnchanged } from './optimistic.ts';

export function listBins(db: Database.Database): readonly BinRow[] {
  return (db.prepare('SELECT * FROM m_bin ORDER BY bin_no').all() as Row[]).map(toBin);
}

export function findBin(db: Database.Database, binNo: BinNo): BinRow | null {
  const row = db.prepare('SELECT * FROM m_bin WHERE bin_no = ?').get(binNo) as Row | undefined;
  return row === undefined ? null : toBin(row);
}

/** DB を見る検査 (B-4 記号の重複、B-6 区分ごとの上限)。self はこのビン自身を除く */
function dbErrors(db: Database.Database, input: BinInput): readonly FieldError[] {
  const errors: FieldError[] = [];
  if (count(db, 'SELECT COUNT(*) AS c FROM m_bin WHERE bin_kigo = ? AND bin_no <> ?', input.binKigo, input.binNo) > 0) {
    errors.push({ field: 'bin_kigo', message: `ビン記号 ${input.binKigo} はほかのビンで使われています。` });
  }
  // 使用を外したビンも数える (使用に戻したときに、その区分のビンを全部使う配合が帳票の列に入りきるように)
  if (count(db, 'SELECT COUNT(*) AS c FROM m_bin WHERE zairyo_kbn = ? AND bin_no <> ?', input.zairyoKbn, input.binNo) >= ZAIRYO_KBN[input.zairyoKbn].maxBins) {
    errors.push({ field: 'zairyo_kbn', message: kbnJogenMessage(input.zairyoKbn) });
  }
  return errors;
}

const nyuryoku = (errors: readonly FieldError[]): Kekka<never> => ({ ok: false, error: { kind: 'nyuryoku', errors } });

/** 新規。登録済みのビン番号は上書きせず止める (B-2) */
export function createBin(db: Database.Database, input: BinInput): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const errors: FieldError[] = [];
    if (findBin(db, input.binNo) !== null) errors.push({ field: 'bin_no', message: `ビン番号 ${input.binNo} はすでに登録されています。そのビンを直すときは、一覧から選んでください。` });
    errors.push(...dbErrors(db, input));
    if (errors.length > 0) return nyuryoku(errors);
    db.prepare(
      `INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo)
       VALUES (@binNo, @zairyoKbn, @zairyoMei, @keiryoKeta, @shiyo, @binKigo)`,
    ).run({ ...input, shiyo: input.shiyo ? 1 : 0 });
    return okKekka(undefined);
  }).immediate();
}

export function updateBin(db: Database.Database, input: BinInput, version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const row = findBin(db, input.binNo);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    const errors = dbErrors(db, input);
    if (errors.length > 0) return nyuryoku(errors);
    const result = db.prepare(
      `UPDATE m_bin SET zairyo_kbn = @zairyoKbn, zairyo_mei = @zairyoMei, keiryo_keta = @keiryoKeta, shiyo = @shiyo, bin_kigo = @binKigo,
         version = version + 1
       WHERE bin_no = @binNo AND version = @version`,
    ).run({ ...input, shiyo: input.shiyo ? 1 : 0, version });
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 'm_bin', 'bin_no = ?', input.binNo);
  }).immediate();
}

const TANNI_KENSU = 'SELECT COUNT(*) AS c FROM m_haigo_tanni WHERE bin_no = ?';
const DOKAJU_KENSU = 'SELECT COUNT(*) AS c FROM t_batch_meisai WHERE bin_no = ?';
const SHIJI_KENSU = 'SELECT COUNT(*) AS c FROM t_yotei_shiji WHERE bin_no = ?';

/**
 * 小数桁を減らすときの警告 (B-7)。配合表単位量か動荷重で使われているビンだけ。減らさない、または使われていなければ null。
 * 既存の値は丸め直さない (設計書 8 章 No.25)。止めずに、画面が確認を求める。
 */
export function ketaGenshoKeikoku(db: Database.Database, input: BinInput): string | null {
  const row = findBin(db, input.binNo);
  if (row === null || input.keiryoKeta >= row.keta) return null;
  const used = count(db, TANNI_KENSU, input.binNo) > 0 || count(db, DOKAJU_KENSU, input.binNo) > 0;
  return used
    ? 'このビンは使用中です（動荷重または配合表単位量で使われています）。小数桁を減らしても既存のデータは変更されませんが、帳票の表示桁が変わります。'
    : null;
}

/** 削除 (B-8)。配合表単位量、動荷重、出荷指示配合値で使われていれば止める (設計書 8 章 No.6) */
export function deleteBin(db: Database.Database, binNo: BinNo, version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const row = findBin(db, binNo);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    const uses = [
      ['配合表単位量', count(db, TANNI_KENSU, binNo)],
      ['動荷重', count(db, DOKAJU_KENSU, binNo)],
      ['出荷指示配合値', count(db, SHIJI_KENSU, binNo)],
    ] as const;
    const used = uses.find(([, n]) => n > 0);
    if (used !== undefined) {
      return kinshi(`このビンは${used[0]}（${used[1]} 件）で使われているため、削除できません。使わなくなったビンは「使用する」を外して登録してください。`);
    }
    const result = db.prepare('DELETE FROM m_bin WHERE bin_no = ? AND version = ?').run(binNo, version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 'm_bin', 'bin_no = ?', binNo);
  }).immediate();
}
