// 契約マスタ (02 §3.1)。1 操作 = 1 トランザクション。
import type Database from 'better-sqlite3';
import { kinshi, kyogo, nai, nyuryokuError, okKekka, type Kekka } from '../domain/kekka.ts';
import type { KeiyakuCd } from '../domain/primitives.ts';
import type { KeiyakuInput } from '../domain/rules/keiyaku.ts';
import { toKeiyaku, type KeiyakuRow, type Row } from '../db/rows.ts';
import { count, whyUnchanged } from './optimistic.ts';

export function listKeiyaku(db: Database.Database): readonly KeiyakuRow[] {
  return (db.prepare('SELECT * FROM m_keiyaku ORDER BY keiyaku_cd').all() as Row[]).map(toKeiyaku);
}

export function findKeiyaku(db: Database.Database, cd: KeiyakuCd): KeiyakuRow | null {
  const row = db.prepare('SELECT * FROM m_keiyaku WHERE keiyaku_cd = ?').get(cd) as Row | undefined;
  return row === undefined ? null : toKeiyaku(row);
}

/** 新規。登録済みのコードは上書きせず止める (K-1) */
export function createKeiyaku(db: Database.Database, input: KeiyakuInput): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    if (findKeiyaku(db, input.keiyakuCd) !== null) {
      return nyuryokuError('keiyaku_cd', `契約コード ${input.keiyakuCd} はすでに登録されています。その契約を直すときは、一覧から選んでください。`);
    }
    db.prepare(
      `INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei, genba_jusho, tel, biko, yuko)
       VALUES (@keiyakuCd, @sekoshaMei, @genbaMei, @genbaJusho, @tel, @biko, @yuko)`,
    ).run({ ...input, yuko: input.yuko ? 1 : 0 });
    return okKekka(undefined);
  }).immediate();
}

/** 更新。契約コードは変えられない (K-2) */
export function updateKeiyaku(db: Database.Database, input: KeiyakuInput, version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const result = db.prepare(
      `UPDATE m_keiyaku SET sekosha_mei = @sekoshaMei, genba_mei = @genbaMei, genba_jusho = @genbaJusho, tel = @tel, biko = @biko,
         yuko = @yuko, version = version + 1
       WHERE keiyaku_cd = @keiyakuCd AND version = @version`,
    ).run({ ...input, yuko: input.yuko ? 1 : 0, version });
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 'm_keiyaku', 'keiyaku_cd = ?', input.keiyakuCd);
  }).immediate();
}

// 出荷予定と出荷実績で使われている件数。t_shukka が契約を持つ (設計書 2.2)
const YOTEI_KENSU = 'SELECT COUNT(*) AS c FROM t_yotei y JOIN t_shukka s ON s.shukka_bi = y.shukka_bi AND s.shukka_no = y.shukka_no WHERE s.keiyaku_cd = ?';
const JISSEKI_KENSU = 'SELECT COUNT(*) AS c FROM t_jisseki j JOIN t_shukka s ON s.shukka_bi = j.shukka_bi AND s.shukka_no = j.shukka_no WHERE s.keiyaku_cd = ?';

/** 削除できない理由 (K-6)。できるなら null */
export function keiyakuFukaRiyu(db: Database.Database, cd: KeiyakuCd): string | null {
  const jisseki = count(db, JISSEKI_KENSU, cd);
  if (jisseki > 0) return `この契約は出荷実績（${jisseki} 件）で使われているため、削除できません。`;
  const yotei = count(db, YOTEI_KENSU, cd);
  return yotei > 0 ? `この契約は出荷予定（${yotei} 件）で使われているため、削除できません。` : null;
}

/** 削除 (K-7)。使われていれば止める (K-6)。使わなくなった契約は無効にする (設計書 2.1) */
export function deleteKeiyaku(db: Database.Database, cd: KeiyakuCd, version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const row = findKeiyaku(db, cd);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    const riyu = keiyakuFukaRiyu(db, cd);
    if (riyu !== null) return kinshi(riyu);
    const result = db.prepare('DELETE FROM m_keiyaku WHERE keiyaku_cd = ? AND version = ?').run(cd, version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 'm_keiyaku', 'keiyaku_cd = ?', cd);
  }).immediate();
}
