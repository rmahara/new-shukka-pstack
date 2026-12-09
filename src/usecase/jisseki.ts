// 出荷実績 (伝票) (01 §2.2)。契約と配合は予定から引く (写さない。設計書 2.4)。採番は BEGIN IMMEDIATE の中で最大 + 1 を読み、一意制約が最後の守り (設計書 4)。
import type Database from 'better-sqlite3';
import { toText } from '../domain/decimal.ts';
import { kinshi, kyogo, nai, okKekka, type Kekka } from '../domain/kekka.ts';
import type { RuikeiDaisu, ShukkaBi, TojitsuRuikeiDaisu } from '../domain/primitives.ts';
import type { JissekiInput } from '../domain/rules/jisseki.ts';
import { tsugiRuikeiDaisu, tsugiTojitsu } from '../domain/saiban.ts';
import type { DenpyoKey, YoteiKey } from '../domain/shukka-key.ts';
import { toJissekiRow, type JissekiRow, type Row } from '../db/rows.ts';
import { whyUnchanged } from './optimistic.ts';
import { writeTx } from './tx.ts';

const SELECT_JISSEKI = `
  SELECT j.shukka_bi, j.shukka_no, j.edaban, j.ruikei_daisu, j.tojitsu_ruikei_daisu, j.sha_ban, j.seizo_ryo, j.hatsu_jikoku, j.version,
         s.keiyaku_cd, k.sekosha_mei, k.genba_mei, y.haigo_no,
         (SELECT COUNT(*) FROM t_batch b WHERE b.shukka_bi = j.shukka_bi AND b.shukka_no = j.shukka_no AND b.edaban = j.edaban AND b.ruikei_daisu = j.ruikei_daisu) AS batch_kensu
  FROM t_jisseki j
  JOIN t_yotei y ON y.shukka_bi = j.shukka_bi AND y.shukka_no = j.shukka_no AND y.edaban = j.edaban
  JOIN t_shukka s ON s.shukka_bi = y.shukka_bi AND s.shukka_no = y.shukka_no
  JOIN m_keiyaku k ON k.keiyaku_cd = s.keiyaku_cd`;

/** その日の伝票。発時刻・出荷No・枝番・累計台数の順 (01 §1.2) */
export function listJisseki(db: Database.Database, bi: ShukkaBi): readonly JissekiRow[] {
  return (db.prepare(`${SELECT_JISSEKI} WHERE j.shukka_bi = ? ORDER BY j.hatsu_jikoku, j.shukka_no, j.edaban, j.ruikei_daisu`).all(bi) as Row[]).map(toJissekiRow);
}

/** 出荷日の範囲 (両端を含む) の伝票。出荷日・出荷No・枝番・累計台数の順 (03 §1.3)。帳票の対象の抽出に使う */
export function listJissekiRange(db: Database.Database, from: ShukkaBi, to: ShukkaBi): readonly JissekiRow[] {
  const sql = `${SELECT_JISSEKI} WHERE j.shukka_bi BETWEEN ? AND ? ORDER BY j.shukka_bi, j.shukka_no, j.edaban, j.ruikei_daisu`;
  return (db.prepare(sql).all(from, to) as Row[]).map(toJissekiRow);
}

/** 同じ予定 (出荷日・出荷No・枝番) の全伝票。累計台数の順。納入書の累計に使う */
export function listJissekiOfYotei(db: Database.Database, key: YoteiKey): readonly JissekiRow[] {
  const sql = `${SELECT_JISSEKI} WHERE j.shukka_bi = ? AND j.shukka_no = ? AND j.edaban = ? ORDER BY j.ruikei_daisu`;
  return (db.prepare(sql).all(key.shukkaBi, key.shukkaNo, key.edaban) as Row[]).map(toJissekiRow);
}

const DENPYO_WHERE = 'shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ?';
const denpyoParams = (key: DenpyoKey): readonly [string, number, number, number] => [key.shukkaBi, key.shukkaNo, key.edaban, key.ruikeiDaisu];

export function findJisseki(db: Database.Database, key: DenpyoKey): JissekiRow | null {
  const row = db.prepare(`${SELECT_JISSEKI} WHERE j.shukka_bi = ? AND j.shukka_no = ? AND j.edaban = ? AND j.ruikei_daisu = ?`).get(...denpyoParams(key)) as Row | undefined;
  return row === undefined ? null : toJissekiRow(row);
}

/** 伝票がある一番新しい日。1 件もなければ null */
export function saishinJissekiBi(db: Database.Database): ShukkaBi | null {
  const row = db.prepare('SELECT MAX(shukka_bi) AS bi FROM t_jisseki').get() as { bi: string | null };
  return row.bi as ShukkaBi | null;
}

const maxOf = (db: Database.Database, sql: string, ...params: readonly (string | number)[]): number | null =>
  (db.prepare(sql).get(...params) as { m: number | null }).m;

/** 振る番号の組 */
export type Mokuteki = { readonly ruikeiDaisu: RuikeiDaisu; readonly tojitsuRuikeiDaisu: TojitsuRuikeiDaisu };

const nextNumbers = (db: Database.Database, key: YoteiKey): Mokuteki => ({
  ruikeiDaisu: tsugiRuikeiDaisu(maxOf(db, 'SELECT MAX(ruikei_daisu) AS m FROM t_jisseki WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?', key.shukkaBi, key.shukkaNo, key.edaban)),
  tojitsuRuikeiDaisu: tsugiTojitsu(maxOf(db, 'SELECT MAX(tojitsu_ruikei_daisu) AS m FROM t_jisseki WHERE shukka_bi = ?', key.shukkaBi)),
});

/** 新規の画面に出す伝票No と当日伝票累計台数。今の最大 + 1 を読むだけの目安で、登録のときに振る番号とは違うことがある (R-J03) */
export const mokuteki = nextNumbers;

/** 新規 (R-J01、R-J02、R-J05)。伝票No (累計台数) はその予定の最大 + 1、当日伝票累計台数はその日の最大 + 1 */
export function createJisseki(db: Database.Database, yotei: YoteiKey, input: JissekiInput): Kekka<{ readonly key: DenpyoKey; readonly tojitsuRuikeiDaisu: TojitsuRuikeiDaisu }> {
  return writeTx(db, () => {
    const exists = db.prepare('SELECT 1 FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?').get(yotei.shukkaBi, yotei.shukkaNo, yotei.edaban);
    if (exists === undefined) return nai;
    const next = nextNumbers(db, yotei);
    db.prepare(
      `INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(yotei.shukkaBi, yotei.shukkaNo, yotei.edaban, next.ruikeiDaisu, next.tojitsuRuikeiDaisu, input.shaBan, toText(input.seizoRyo), input.hatsuJikoku);
    return okKekka({ key: { ...yotei, ruikeiDaisu: next.ruikeiDaisu }, tojitsuRuikeiDaisu: next.tojitsuRuikeiDaisu });
  });
}

/** 更新 (R-J07)。直せるのは車番・製造量・発時刻だけ。当日伝票累計台数は変えない (R-J02) */
export function updateJisseki(db: Database.Database, key: DenpyoKey, input: JissekiInput, version: number): Kekka<void> {
  return writeTx(db, (): Kekka<void> => {
    const result = db.prepare(
      `UPDATE t_jisseki SET sha_ban = ?, seizo_ryo = ?, hatsu_jikoku = ?, version = version + 1 WHERE ${DENPYO_WHERE} AND version = ?`,
    ).run(input.shaBan, toText(input.seizoRyo), input.hatsuJikoku, ...denpyoParams(key), version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 't_jisseki', DENPYO_WHERE, ...denpyoParams(key));
  });
}

/** 削除 (R-J08)。動荷重のバッチがあれば止める (外部キーも止める)。残った番号は振り直さない */
export function deleteJisseki(db: Database.Database, key: DenpyoKey, version: number): Kekka<void> {
  return writeTx(db, (): Kekka<void> => {
    const row = findJisseki(db, key);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    if (row.jotai.kind === 'batch_ari') {
      return kinshi(`この出荷実績には動荷重（${row.jotai.kensu} バッチ）が登録されているため、削除できません。先に「動荷重（表面水含む）」の画面でバッチを削除してください。`);
    }
    const result = db.prepare(`DELETE FROM t_jisseki WHERE ${DENPYO_WHERE} AND version = ?`).run(...denpyoParams(key), version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 't_jisseki', DENPYO_WHERE, ...denpyoParams(key));
  });
}
