// 配合情報 (02 §3.3)。配合と、その配合の使用中のビンごとの単位量を 1 つのトランザクションで保存する。
import type Database from 'better-sqlite3';
import { toText } from '../domain/decimal.ts';
import { haneiMachigai, type TanniGyo } from '../domain/haigo-hanei.ts';
import { kinshi, kyogo, nai, nyuryokuError, okKekka, type Kekka } from '../domain/kekka.ts';
import type { BinNo, HaigoNo } from '../domain/primitives.ts';
import { haneiMessage, type HaigoInput, type StoredTanniRow, type TanniBin } from '../domain/rules/haigo.ts';
import { toBin, toHaigo, toTanni, type HaigoRow, type Row } from '../db/rows.ts';
import { count, whyUnchanged } from './optimistic.ts';

export function listHaigo(db: Database.Database): readonly HaigoRow[] {
  return (db.prepare('SELECT * FROM m_haigo ORDER BY haigo_no').all() as Row[]).map(toHaigo);
}

export function findHaigo(db: Database.Database, no: HaigoNo): HaigoRow | null {
  const row = db.prepare('SELECT * FROM m_haigo WHERE haigo_no = ?').get(no) as Row | undefined;
  return row === undefined ? null : toHaigo(row);
}

/** 単位量の一覧に出す、使用中のビン (ビン番号順。02 §3.3) */
export function listTanniBins(db: Database.Database): readonly TanniBin[] {
  return (db.prepare('SELECT * FROM m_bin WHERE shiyo = 1 ORDER BY bin_no').all() as Row[]).map(toBin);
}

/** 登録済みの単位量。未使用のビンの行も含む */
export function storedTanni(db: Database.Database, no: HaigoNo): ReadonlyMap<BinNo, StoredTanniRow> {
  const rows = db.prepare('SELECT * FROM m_haigo_tanni WHERE haigo_no = ?').all(no) as Row[];
  return new Map(rows.map(toTanni).map((t) => [t.binNo, t.values] as const));
}

export const tanniKensu = (db: Database.Database, no: HaigoNo): number => count(db, 'SELECT COUNT(*) AS c FROM m_haigo_tanni WHERE haigo_no = ?', no);

const YOTEI_KENSU = 'SELECT COUNT(*) AS c FROM t_yotei WHERE haigo_no = ?';
const JISSEKI_KENSU =
  'SELECT COUNT(*) AS c FROM t_jisseki j JOIN t_yotei y ON y.shukka_bi = j.shukka_bi AND y.shukka_no = j.shukka_no AND y.edaban = j.edaban WHERE y.haigo_no = ?';

/** 削除できない理由 (H-15)。できるなら null */
export function haigoFukaRiyu(db: Database.Database, no: HaigoNo): string | null {
  const jisseki = count(db, JISSEKI_KENSU, no);
  if (jisseki > 0) return `この配合は出荷実績（${jisseki} 件）で使われているため、削除できません。`;
  const yotei = count(db, YOTEI_KENSU, no);
  return yotei > 0 ? `この配合は出荷予定（${yotei} 件）で使われているため、削除できません。` : null;
}

const MISHANEI = '配合表単位量に反映してから登録してください。';

/**
 * 登録できない理由 (H-9、H-7、H-12)。保存のトランザクションの中で呼ぶ。meisai は使用中のビンの並び。
 * stored は更新のときの登録済みの値。H-10 は「登録済みの値から変えていない」ので、新規には当てはまらない。
 */
function torokuFuka(db: Database.Database, no: HaigoNo, meisai: readonly TanniGyo[], stored: ReadonlyMap<BinNo, StoredTanniRow> | null): Kekka<never> | null {
  const storedGyo = stored === null ? null : meisai.map((g): TanniGyo => ({ ...g, hiritsu: stored.get(g.binNo)?.hiritsu ?? null, haigoRyo: stored.get(g.binNo)?.haigoRyo ?? null, tanniRyo: stored.get(g.binNo)?.tanniRyo ?? null }));
  const machigai = haneiMachigai(meisai, storedGyo);
  if (machigai !== null) return nyuryokuError('tanni', machigai.kind === 'mishanei' ? MISHANEI : haneiMessage(machigai.error));

  // H-12 出荷実績がある配合では、登録済みの配合表単位量を空欄にできない (帳票の配合計画値に使うため)
  const sakujo = meisai.some((g) => g.tanniRyo === null && stored?.get(g.binNo)?.tanniRyo != null);
  const jisseki = sakujo ? count(db, JISSEKI_KENSU, no) : 0;
  return jisseki > 0
    ? kinshi(`登録済みの配合表単位量を空欄にすると、その単位量は削除されます。この配合は出荷実績（${jisseki} 件）で使われているため、配合表単位量を削除できません。（帳票の配合計画値に使います）`)
    : null;
}

/**
 * 単位量の行を書き直す。全部空欄の行は持たない (H-13)。
 * 使用中でないビンの行は触らない。旧は消していたが、出荷実績がある配合の配合計画値が変わるので暫定で消さない (設計書 8 章 No.17、02 H-14)。
 */
function saveTanni(db: Database.Database, no: HaigoNo, meisai: readonly TanniGyo[]): void {
  const del = db.prepare('DELETE FROM m_haigo_tanni WHERE haigo_no = ? AND bin_no = ?');
  const ins = db.prepare('INSERT INTO m_haigo_tanni (haigo_no, bin_no, haigo_ryo, tanni_ryo, kongo_hiritsu) VALUES (?, ?, ?, ?, ?)');
  for (const g of meisai) {
    del.run(no, g.binNo);
    if (g.haigoRyo === null && g.tanniRyo === null && g.hiritsu === null) continue;
    ins.run(no, g.binNo, g.haigoRyo && toText(g.haigoRyo), g.tanniRyo && toText(g.tanniRyo), g.hiritsu && toText(g.hiritsu));
  }
}

const haigoParams = (input: HaigoInput): Record<string, string | number | null> => ({
  haigoNo: input.haigoNo, yobikata: input.yobikata, yobiKyodo: input.yobiKyodo, slump: input.slump, saidaiSunpo: input.saidaiSunpo,
  cementShurui: input.cementShurui, yosekiWarimashi: toText(input.yosekiWarimashi), biko: input.biko,
  saikotsuzaiRitsu: input.saikotsuzaiRitsu === null ? null : toText(input.saikotsuzaiRitsu), yuko: input.yuko ? 1 : 0,
});

/** 新規 (H-2: 登録済みの配合番号は上書きせず止める) */
export function createHaigo(db: Database.Database, input: HaigoInput, meisai: readonly TanniGyo[]): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    if (findHaigo(db, input.haigoNo) !== null) {
      return nyuryokuError('haigo_no', `配合番号 ${input.haigoNo} はすでに登録されています。その配合を直すときは、一覧から選んでください。`);
    }
    const fuka = torokuFuka(db, input.haigoNo, meisai, null);
    if (fuka !== null) return fuka;
    db.prepare(
      `INSERT INTO m_haigo (haigo_no, yobikata, yobi_kyodo, slump, saidai_sunpo, cement_shurui, yoseki_warimashi, biko, saikotsuzai_ritsu, yuko)
       VALUES (@haigoNo, @yobikata, @yobiKyodo, @slump, @saidaiSunpo, @cementShurui, @yosekiWarimashi, @biko, @saikotsuzaiRitsu, @yuko)`,
    ).run(haigoParams(input));
    saveTanni(db, input.haigoNo, meisai);
    return okKekka(undefined);
  }).immediate();
}

export function updateHaigo(db: Database.Database, input: HaigoInput, meisai: readonly TanniGyo[], version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const row = findHaigo(db, input.haigoNo);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    const fuka = torokuFuka(db, input.haigoNo, meisai, storedTanni(db, input.haigoNo));
    if (fuka !== null) return fuka;
    const result = db.prepare(
      `UPDATE m_haigo SET yobikata = @yobikata, yobi_kyodo = @yobiKyodo, slump = @slump, saidai_sunpo = @saidaiSunpo, cement_shurui = @cementShurui,
         yoseki_warimashi = @yosekiWarimashi, biko = @biko, saikotsuzai_ritsu = @saikotsuzaiRitsu, yuko = @yuko, version = version + 1
       WHERE haigo_no = @haigoNo AND version = @version`,
    ).run({ ...haigoParams(input), version });
    if (result.changes !== 1) return whyUnchanged(db, 'm_haigo', 'haigo_no = ?', input.haigoNo);
    saveTanni(db, input.haigoNo, meisai);
    return okKekka(undefined);
  }).immediate();
}

/** 削除 (H-15、H-16)。配合表単位量はいっしょに消える (ON DELETE CASCADE) */
export function deleteHaigo(db: Database.Database, no: HaigoNo, version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const row = findHaigo(db, no);
    if (row === null) return nai;
    if (row.version !== version) return kyogo;
    const riyu = haigoFukaRiyu(db, no);
    if (riyu !== null) return kinshi(riyu);
    const result = db.prepare('DELETE FROM m_haigo WHERE haigo_no = ? AND version = ?').run(no, version);
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 'm_haigo', 'haigo_no = ?', no);
  }).immediate();
}
