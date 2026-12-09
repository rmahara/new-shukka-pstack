import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { toText } from '../../src/domain/decimal.ts';
import { parseShukkaBi, type ShukkaBi } from '../../src/domain/primitives.ts';
import { formatDenpyo, parseDenpyoKey, parseYoteiKey, type DenpyoKey, type YoteiKey } from '../../src/domain/shukka-key.ts';
import { createJisseki, deleteJisseki, findJisseki, listJisseki, mokuteki, saishinJissekiBi, updateJisseki } from '../../src/usecase/jisseki.ts';
import { createYotei } from '../../src/usecase/yotei.ts';
import { jisseki, seedMasters, testDb, yotei } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
  seedMasters(db);
});

const DAY = parseShukkaBi('2026-12-01') as ShukkaBi;
const yKey = (text: string, bi: ShukkaBi = DAY): YoteiKey => {
  const k = parseYoteiKey(bi, text);
  if (k === null) throw new Error(`キーが読めません: ${text}`);
  return k;
};
const dKey = (text: string): DenpyoKey => {
  const k = parseDenpyoKey(DAY, text);
  if (k === null) throw new Error(`キーが読めません: ${text}`);
  return k;
};
function addYotei(o: Record<string, string> = {}): void {
  const r = createYotei(db, yotei(o));
  if (!r.ok) throw new Error(`予定を登録できません: ${JSON.stringify(r.error)}`);
}
/** 伝票を登録して、「001-01-01」と当日伝票累計台数を返す */
function register(yoteiNo: string, o: Record<string, string> = {}, bi: ShukkaBi = DAY): { denpyo: string; tojitsu: number } {
  const r = createJisseki(db, yKey(yoteiNo, bi), jisseki(o));
  if (!r.ok) throw new Error(`伝票を登録できません: ${JSON.stringify(r.error)}`);
  return { denpyo: formatDenpyo(r.value.key), tojitsu: r.value.tojitsuRuikeiDaisu };
}
const sql = (text: string): unknown[] => db.prepare(text).all();

describe('出荷実績の採番 (01 R-J01〜R-J03、設計書 4.2)', () => {
  beforeEach(() => {
    addYotei(); // 001-01 K001 A04163
    addYotei({ keiyaku_cd: 'K002' }); // 002-01
  });

  it('R-J01 累計台数 (伝票No) はその予定の最大 + 1。別の予定は 1 から', () => {
    expect(register('001-01').denpyo).toBe('001-01-01');
    expect(register('001-01').denpyo).toBe('001-01-02');
    expect(register('002-01').denpyo).toBe('002-01-01');
  });

  it('R-J02 当日伝票累計台数はその日の最大 + 1。予定をまたいで続き、日が変われば 1 から', () => {
    addYotei({ shukka_bi: '2026-12-02' });
    expect([register('001-01').tojitsu, register('002-01').tojitsu, register('001-01').tojitsu]).toEqual([1, 2, 3]);
    expect(register('001-01', {}, parseShukkaBi('2026-12-02') as ShukkaBi).tojitsu).toBe(1);
  });

  it('R-J03 画面に出す目安は、今の最大 + 1。登録すると次の目安が進む', () => {
    expect(mokuteki(db, yKey('001-01'))).toEqual({ ruikeiDaisu: 1, tojitsuRuikeiDaisu: 1 });
    register('002-01');
    expect(mokuteki(db, yKey('001-01'))).toEqual({ ruikeiDaisu: 1, tojitsuRuikeiDaisu: 2 });
    expect(mokuteki(db, yKey('002-01'))).toEqual({ ruikeiDaisu: 2, tojitsuRuikeiDaisu: 2 });
  });

  it('R-J08 消した番号は振り直さない (欠番)。一番大きい番号を消したときだけ、次に同じ番号を振る', () => {
    register('001-01'); // 1
    register('001-01'); // 2
    register('002-01'); // 3
    expect(deleteJisseki(db, dKey('001-01-01'), 1).ok).toBe(true);
    expect(register('001-01')).toEqual({ denpyo: '001-01-03', tojitsu: 4 }); // 欠番は埋めない

    expect(deleteJisseki(db, dKey('001-01-03'), 1).ok).toBe(true); // 最大
    expect(register('001-01')).toEqual({ denpyo: '001-01-03', tojitsu: 4 }); // 同じ番号をもう一度
  });
});

describe('出荷実績の登録と読み取り (01 R-J04〜R-J06)', () => {
  beforeEach(() => addYotei());

  it('R-J04 契約と配合は予定から引く。伝票の表に写しはない。一覧は発時刻・出荷No・枝番・累計台数の順', () => {
    register('001-01', { hatsu_jikoku: '09:00', sha_ban: '2号車' });
    register('001-01', { hatsu_jikoku: '08:30', seizo_ryo: '4.5' });
    expect(sql("SELECT name FROM pragma_table_info('t_jisseki') WHERE name IN ('keiyaku_cd', 'haigo_no')")).toEqual([]);

    const rows = listJisseki(db, DAY);
    expect(rows.map((r) => [formatDenpyo(r.key), r.hatsuJikoku, r.shaBan, toText(r.seizoRyo), r.tojitsuRuikeiDaisu, r.keiyakuCd, r.sekoshaMei, r.genbaMei, r.haigoNo, r.version, r.jotai.kind])).toEqual([
      ['001-01-02', '08:30', '1234', '4.5', 2, 'K001', '架空建設', '市民ホール新築', 'A04163', 1, 'batch_nashi'],
      ['001-01-01', '09:00', '2号車', '3.75', 1, 'K001', '架空建設', '市民ホール新築', 'A04163', 1, 'batch_nashi'],
    ]);
    expect(findJisseki(db, dKey('001-01-02'))?.shaBan).toBe('1234');
    expect(findJisseki(db, dKey('001-01-09'))).toBeNull();
  });

  it('R-J05 選んだ予定がもうなければ nai で、何も書かない', () => {
    expect(createJisseki(db, yKey('009-01'), jisseki())).toEqual({ ok: false, error: { kind: 'nai' } });
    expect(sql('SELECT * FROM t_jisseki')).toEqual([]);
  });

  it('実績がある最新の日を返す。1 件もなければ null', () => {
    expect(saishinJissekiBi(db)).toBeNull();
    register('001-01');
    expect(saishinJissekiBi(db)).toBe('2026-12-01');
  });
});

describe('出荷実績の更新と削除 (01 R-J07、R-J08)', () => {
  beforeEach(() => {
    addYotei();
    register('001-01');
  });

  it('R-J07 更新できるのは車番・製造量・発時刻だけ。当日伝票累計台数と予定は変わらない。version が 1 上がる', () => {
    expect(updateJisseki(db, dKey('001-01-01'), jisseki({ sha_ban: '変更', seizo_ryo: '5.25', hatsu_jikoku: '10:15' }), 1).ok).toBe(true);
    expect(sql('SELECT shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku, version FROM t_jisseki')).toEqual([
      { shukka_no: 1, edaban: 1, ruikei_daisu: 1, tojitsu_ruikei_daisu: 1, sha_ban: '変更', seizo_ryo: '5.25', hatsu_jikoku: '10:15', version: 2 },
    ]);
  });

  it('R-J07 対象がもうなければ nai。同じ version の 2 回目は kyogo で、先の更新が残る', () => {
    expect(updateJisseki(db, dKey('001-01-05'), jisseki(), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    expect(updateJisseki(db, dKey('001-01-01'), jisseki({ sha_ban: '先' }), 1).ok).toBe(true);
    expect(updateJisseki(db, dKey('001-01-01'), jisseki({ sha_ban: '後' }), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(findJisseki(db, dKey('001-01-01'))?.shaBan).toBe('先');
  });

  it('R-J08 動荷重のバッチがある伝票は、バッチ数を出して消さない。外部キーも止める', () => {
    db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES ('2026-12-01', 1, 1, 1, 1, 1, '08:20', '1.5')").run();
    db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES ('2026-12-01', 1, 1, 1, 2, 2, '08:30', '1.5')").run();

    const r = deleteJisseki(db, dKey('001-01-01'), 1);
    expect(r).toEqual({ ok: false, error: { kind: 'kinshi', message: 'この出荷実績には動荷重（2 バッチ）が登録されているため、削除できません。先に「動荷重（表面水含む）」の画面でバッチを削除してください。' } });
    expect(listJisseki(db, DAY)[0]?.jotai).toEqual({ kind: 'batch_ari', kensu: 2 });
    expect(() => db.prepare('DELETE FROM t_jisseki').run()).toThrow(/FOREIGN KEY constraint failed/);

    db.prepare('DELETE FROM t_batch').run();
    expect(deleteJisseki(db, dKey('001-01-01'), 1).ok).toBe(true);
    expect(listJisseki(db, DAY)).toEqual([]);
  });

  it('R-J08 削除の対象がもうなければ nai。version が古ければ kyogo で消さない', () => {
    expect(deleteJisseki(db, dKey('001-01-05'), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    updateJisseki(db, dKey('001-01-01'), jisseki({ sha_ban: '先' }), 1);
    expect(deleteJisseki(db, dKey('001-01-01'), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(listJisseki(db, DAY)).toHaveLength(1);
  });
});
