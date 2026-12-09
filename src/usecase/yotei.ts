// 出荷予定 (01 §2.1)。1 操作 = 1 トランザクション。採番は BEGIN IMMEDIATE の中で最大 + 1 を読み、一意制約が最後の守り (設計書 4)。
import type Database from 'better-sqlite3';
import { toText } from '../domain/decimal.ts';
import { kinshi, kyogo, nai, okKekka, type FieldError, type Kekka } from '../domain/kekka.ts';
import { parseShukkaNo, type ShukkaBi, type ShukkaNo } from '../domain/primitives.ts';
import type { YoteiKoshinInput, YoteiShinkiInput } from '../domain/rules/yotei.ts';
import { EDABAN_JOGEN, SHUKKA_NO_JOGEN, tsugiEdaban, tsugiShukkaNo } from '../domain/saiban.ts';
import { formatYotei, type YoteiKey } from '../domain/shukka-key.ts';
import { toYoteiRow, type Row, type YoteiRow } from '../db/rows.ts';
import { whyUnchanged } from './optimistic.ts';
import { writeTx } from './tx.ts';

const SELECT_YOTEI = `
  SELECT y.shukka_bi, y.shukka_no, y.edaban, s.keiyaku_cd, k.sekosha_mei, k.genba_mei, y.haigo_no, h.yobikata,
         y.yotei_suryo, y.kaishi_jikoku, y.biko, y.version,
         (SELECT COUNT(*) FROM t_jisseki j WHERE j.shukka_bi = y.shukka_bi AND j.shukka_no = y.shukka_no AND j.edaban = y.edaban) AS jisseki_kensu
  FROM t_yotei y
  JOIN t_shukka s ON s.shukka_bi = y.shukka_bi AND s.shukka_no = y.shukka_no
  JOIN m_keiyaku k ON k.keiyaku_cd = s.keiyaku_cd
  JOIN m_haigo h ON h.haigo_no = y.haigo_no`;

/** その日の予定。出荷No・枝番の順 (01 §1.1) */
export function listYotei(db: Database.Database, bi: ShukkaBi): readonly YoteiRow[] {
  return (db.prepare(`${SELECT_YOTEI} WHERE y.shukka_bi = ? ORDER BY y.shukka_no, y.edaban`).all(bi) as Row[]).map(toYoteiRow);
}

export function findYotei(db: Database.Database, key: YoteiKey): YoteiRow | null {
  const row = db.prepare(`${SELECT_YOTEI} WHERE y.shukka_bi = ? AND y.shukka_no = ? AND y.edaban = ?`).get(key.shukkaBi, key.shukkaNo, key.edaban) as Row | undefined;
  return row === undefined ? null : toYoteiRow(row);
}

/** 予定がある一番新しい日。1 件もなければ null */
export function saishinYoteiBi(db: Database.Database): ShukkaBi | null {
  const row = db.prepare('SELECT MAX(shukka_bi) AS bi FROM t_yotei').get() as { bi: string | null };
  return row.bi as ShukkaBi | null;
}

export function hasYotei(db: Database.Database, bi: ShukkaBi): boolean {
  return db.prepare('SELECT 1 FROM t_yotei WHERE shukka_bi = ? LIMIT 1').get(bi) !== undefined;
}

type MasterRow = { yuko: number } | undefined;

/** 契約と配合がマスタにあり、有効か (R-Y09)。無効の契約・配合は新しい予定に使わない (設計書 2.1) */
function masterErrors(db: Database.Database, input: YoteiShinkiInput): FieldError[] {
  const keiyaku = db.prepare('SELECT yuko FROM m_keiyaku WHERE keiyaku_cd = ?').get(input.keiyakuCd) as MasterRow;
  const haigo = db.prepare('SELECT yuko FROM m_haigo WHERE haigo_no = ?').get(input.haigoNo) as MasterRow;
  const errors: FieldError[] = [];
  if (keiyaku === undefined) errors.push({ field: 'keiyaku_cd', message: `未登録の契約コードです（${input.keiyakuCd}）。` });
  else if (keiyaku.yuko === 0) errors.push({ field: 'keiyaku_cd', message: `契約 ${input.keiyakuCd} は無効です。新しい予定には使えません。` });
  if (haigo === undefined) errors.push({ field: 'haigo_no', message: `未登録の配合番号です（${input.haigoNo}）。` });
  else if (haigo.yuko === 0) errors.push({ field: 'haigo_no', message: `配合 ${input.haigoNo} は無効です。新しい予定には使えません。` });
  return errors;
}

function existingNo(n: number): ShukkaNo {
  const no = parseShukkaNo(n);
  if (no === null) throw new Error(`t_shukka.shukka_no の値 ${n} が範囲外です。DB が壊れています`);
  return no;
}

const maxOf = (db: Database.Database, sql: string, ...params: readonly (string | number)[]): number | null =>
  (db.prepare(sql).get(...params) as { m: number | null }).m;

/**
 * 新規 (R-Y01〜R-Y05)。その日にその契約の出荷No があればそれを使い、なければ最大 + 1 で振る。枝番はその出荷No の最大 + 1。
 * 番号を振る検査は、すべて書き込みのロックを取った後に行う (4.1)。
 */
export function createYotei(db: Database.Database, input: YoteiShinkiInput): Kekka<YoteiKey> {
  return writeTx(db, (): Kekka<YoteiKey> => {
    const errors = masterErrors(db, input);
    if (errors.length > 0) return { ok: false, error: { kind: 'nyuryoku', errors } };

    const bi = input.shukkaBi;
    const found = db.prepare('SELECT shukka_no FROM t_shukka WHERE shukka_bi = ? AND keiyaku_cd = ?').get(bi, input.keiyakuCd) as { shukka_no: number } | undefined;
    const shukkaNo = found === undefined ? tsugiShukkaNo(maxOf(db, 'SELECT MAX(shukka_no) AS m FROM t_shukka WHERE shukka_bi = ?', bi)) : { ok: true as const, no: existingNo(found.shukka_no) };
    if (!shukkaNo.ok) return kinshi(`出荷No は ${SHUKKA_NO_JOGEN} まで使っているため、新しい契約の予定を登録できません。`);

    const dup = db.prepare('SELECT edaban FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ? AND haigo_no = ?').get(bi, shukkaNo.no, input.haigoNo) as { edaban: number } | undefined;
    if (dup !== undefined) {
      const at = formatYotei({ shukkaBi: bi, shukkaNo: shukkaNo.no, edaban: dup.edaban as YoteiKey['edaban'] });
      return { ok: false, error: { kind: 'nyuryoku', errors: [{ field: 'haigo_no', message: `出荷日 ${bi} に、同じ契約・配合の出荷予定（出荷No ${at}）がすでにあります。その予定を直すときは、一覧から選んでください。` }] } };
    }

    const edaban = tsugiEdaban(maxOf(db, 'SELECT MAX(edaban) AS m FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ?', bi, shukkaNo.no));
    if (!edaban.ok) return kinshi(`枝番は ${EDABAN_JOGEN} まで使っているため、この契約の新しい配合の予定を登録できません。`);

    if (found === undefined) db.prepare('INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES (?, ?, ?)').run(bi, shukkaNo.no, input.keiyakuCd);
    db.prepare(
      `INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku, biko)
       VALUES (@shukkaBi, @shukkaNo, @edaban, @haigoNo, @yoteiSuryo, @kaishiJikoku, @biko)`,
    ).run({ shukkaBi: bi, shukkaNo: shukkaNo.no, edaban: edaban.no, haigoNo: input.haigoNo, yoteiSuryo: toText(input.yoteiSuryo), kaishiJikoku: input.kaishiJikoku, biko: input.biko });
    return okKekka({ shukkaBi: bi, shukkaNo: shukkaNo.no, edaban: edaban.no });
  });
}

const KEY_WHERE = 'shukka_bi = ? AND shukka_no = ? AND edaban = ?';

/** 更新 (R-Y06)。直せるのは予定数量・開始時刻・備考だけ。実績があっても直せる (R-Y11) */
export function updateYotei(db: Database.Database, key: YoteiKey, input: YoteiKoshinInput, version: number): Kekka<void> {
  return writeTx(db, (): Kekka<void> => {
    const result = db.prepare(
      `UPDATE t_yotei SET yotei_suryo = ?, kaishi_jikoku = ?, biko = ?, version = version + 1 WHERE ${KEY_WHERE} AND version = ?`,
    ).run(toText(input.yoteiSuryo), input.kaishiJikoku, input.biko, key.shukkaBi, key.shukkaNo, key.edaban, version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 't_yotei', KEY_WHERE, key.shukkaBi, key.shukkaNo, key.edaban);
  });
}

/**
 * 削除 (R-Y07)。実績があれば止める (外部キーも止める)。出荷指示配合値は ON DELETE CASCADE で消える。
 * その出荷No の最後の予定だったら、t_shukka の行も消す (設計書 2.2)。
 */
export function deleteYotei(db: Database.Database, key: YoteiKey, version: number): Kekka<void> {
  return writeTx(db, (): Kekka<void> => {
    const row = findYotei(db, key);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    if (row.jotai.kind === 'jisseki_ari') return kinshi(`この予定には出荷実績（${row.jotai.kensu} 件）があるため、削除できません。`);
    const result = db.prepare(`DELETE FROM t_yotei WHERE ${KEY_WHERE} AND version = ?`).run(key.shukkaBi, key.shukkaNo, key.edaban, version);
    if (result.changes !== 1) return whyUnchanged(db, 't_yotei', KEY_WHERE, key.shukkaBi, key.shukkaNo, key.edaban);
    const rest = db.prepare('SELECT 1 FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ? LIMIT 1').get(key.shukkaBi, key.shukkaNo);
    if (rest === undefined) db.prepare('DELETE FROM t_shukka WHERE shukka_bi = ? AND shukka_no = ?').run(key.shukkaBi, key.shukkaNo);
    return okKekka(undefined);
  });
}
