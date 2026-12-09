import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { toText } from '../../src/domain/decimal.ts';
import { parseShukkaBi, type ShukkaBi } from '../../src/domain/primitives.ts';
import { formatYotei, parseYoteiKey, type YoteiKey } from '../../src/domain/shukka-key.ts';
import type { Kekka } from '../../src/domain/kekka.ts';
import { createJisseki } from '../../src/usecase/jisseki.ts';
import { createYotei, deleteYotei, findYotei, listYotei, saishinYoteiBi, updateYotei } from '../../src/usecase/yotei.ts';
import { jisseki, seedMasters, testDb, yotei, yoteiKoshin } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
  seedMasters(db);
});

const DAY = parseShukkaBi('2026-12-01') as ShukkaBi;
const key = (text: string): YoteiKey => {
  const k = parseYoteiKey(DAY, text);
  if (k === null) throw new Error(`キーが読めません: ${text}`);
  return k;
};
/** 登録して、振られた予定番号 (001-01 など) を返す */
function register(o: Record<string, string> = {}): string {
  const r = createYotei(db, yotei(o));
  if (!r.ok) throw new Error(`登録できません: ${JSON.stringify(r.error)}`);
  return formatYotei(r.value);
}
const messages = (r: Kekka<unknown>): string[] => (!r.ok && r.error.kind === 'nyuryoku' ? r.error.errors.map((e) => `${e.field}:${e.message}`) : []);
const sql = (text: string): unknown[] => db.prepare(text).all();

describe('出荷予定の採番 (01 R-Y01〜R-Y04、設計書 4.2)', () => {
  it('R-Y02 その日に契約の予定がなければ、出荷No は最大 + 1、枝番は 1。その日の最初は 001-01', () => {
    expect(register()).toBe('001-01');
    expect(register({ keiyaku_cd: 'k002' })).toBe('002-01');
    expect(register({ shukka_bi: '2026-12-02' })).toBe('001-01'); // 日が変われば振り直し
  });

  it('R-Y01 その日にその契約の予定があれば、同じ出荷No で枝番が最大 + 1 (配合が違うとき)', () => {
    expect(register()).toBe('001-01');
    expect(register({ keiyaku_cd: 'K002' })).toBe('002-01');
    expect(register({ haigo_no: 'B00001' })).toBe('001-02');
    expect(register({ keiyaku_cd: 'K002', haigo_no: 'B00001' })).toBe('002-02');
    // t_shukka は日と契約で 1 行 (案 B)
    expect(sql('SELECT shukka_no, keiyaku_cd FROM t_shukka ORDER BY shukka_no')).toEqual([
      { shukka_no: 1, keiyaku_cd: 'K001' }, { shukka_no: 2, keiyaku_cd: 'K002' },
    ]);
  });

  it('R-Y03 出荷No が 999 まで使われていると、新しい契約の予定は登録せず、理由を出す', () => {
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 999, 'K002')").run();
    const r = createYotei(db, yotei());
    expect(r).toMatchObject({ ok: false, error: { kind: 'kinshi' } });
    expect(!r.ok && r.error.kind === 'kinshi' && r.error.message).toContain('出荷No は 999 まで使っている');
    expect(sql('SELECT * FROM t_yotei')).toEqual([]);
    expect(sql('SELECT * FROM t_shukka')).toHaveLength(1); // 出荷No の行だけを残さない
  });

  it('R-Y03 枝番が 99 まで使われていると、その契約の新しい配合の予定は登録しない', () => {
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K001')").run();
    for (let i = 1; i <= 99; i++) {
      const no = `H${String(i).padStart(3, '0')}`;
      db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES (?, 'x', '1.015')").run(no);
      db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', 1, ?, ?, '1', '08:00')").run(i, no);
    }
    const r = createYotei(db, yotei());
    expect(!r.ok && r.error.kind === 'kinshi' && r.error.message).toContain('枝番は 99 まで使っている');
    expect(sql('SELECT * FROM t_yotei')).toHaveLength(99);
  });

  it('R-Y04 消すと欠番のまま。一番大きい番号を消したときだけ、次にその番号を振る。出荷No の最後の予定を消すと t_shukka の行も消える', () => {
    register(); // 001-01
    register({ keiyaku_cd: 'K002' }); // 002-01
    register({ haigo_no: 'B00001' }); // 001-02

    expect(deleteYotei(db, key('001-01'), 1).ok).toBe(true);
    expect(register({ haigo_no: 'C00001' })).toBe('001-03'); // 001-01 の欠番は埋めない

    expect(deleteYotei(db, key('001-03'), 1).ok).toBe(true); // 最大の枝番を消す
    expect(register({ haigo_no: 'A04163' })).toBe('001-03'); // 同じ番号をもう一度振る

    expect(deleteYotei(db, key('002-01'), 1).ok).toBe(true); // 出荷No 002 の最後の予定
    expect(sql('SELECT shukka_no FROM t_shukka')).toEqual([{ shukka_no: 1 }]);
    expect(register({ keiyaku_cd: 'K003' })).toBe('002-01'); // 一番大きい出荷No だったので、同じ番号をもう一度振る
  });
});

describe('出荷予定の登録の検査 (01 R-Y05、R-Y09)', () => {
  it('R-Y05 同じ日・契約・配合の予定は 2 件目を登録せず、すでにある予定番号を出す。配合欄の誤りにする', () => {
    register();
    const r = createYotei(db, yotei({ yotei_suryo: '99' }));
    expect(messages(r)).toEqual([expect.stringMatching(/^haigo_no:.*出荷No 001-01.*すでにあります/)]);
    expect(sql('SELECT yotei_suryo FROM t_yotei')).toEqual([{ yotei_suryo: '10' }]);
  });

  it('R-Y09 未登録の契約と配合は、まとめて誤りにする。何も書かない', () => {
    const r = createYotei(db, yotei({ keiyaku_cd: 'K777', haigo_no: 'H777' }));
    expect(messages(r)).toEqual([expect.stringContaining('keiyaku_cd:未登録の契約コードです（K777）'), expect.stringContaining('haigo_no:未登録の配合番号です（H777）')]);
    expect(sql('SELECT * FROM t_shukka')).toEqual([]);
  });

  it('無効にした契約・配合は、新しい予定に使えない (設計書 2.1)。すでにある予定はそのまま出る', () => {
    register();
    db.prepare("UPDATE m_keiyaku SET yuko = 0 WHERE keiyaku_cd = 'K001'").run();
    expect(messages(createYotei(db, yotei({ haigo_no: 'B00001' })))).toEqual([expect.stringContaining('keiyaku_cd:契約 K001 は無効です')]);
    expect(messages(createYotei(db, yotei({ keiyaku_cd: 'K002', haigo_no: 'Z00009' })))).toEqual([expect.stringContaining('haigo_no:配合 Z00009 は無効です')]);
    expect(listYotei(db, DAY)).toHaveLength(1);
  });

  it('登録した予定は、数量を Dec のまま、契約・配合の名前つきで読める。一覧は出荷No・枝番の順', () => {
    register({ yotei_suryo: '7.5', biko: '午後に変更あり' });
    register({ keiyaku_cd: 'K002' });
    const rows = listYotei(db, DAY);
    expect(rows.map((r) => [formatYotei(r.key), r.keiyakuCd, r.genbaMei, r.haigoNo, r.yobikata, toText(r.yoteiSuryo), r.kaishiJikoku, r.biko, r.version, r.jotai.kind])).toEqual([
      ['001-01', 'K001', '市民ホール新築', 'A04163', '普通 24-18-20 N', '7.5', '08:00', '午後に変更あり', 1, 'jisseki_nashi'],
      ['002-01', 'K002', '駅前ビル', 'A04163', '普通 24-18-20 N', '10', '08:00', '', 1, 'jisseki_nashi'],
    ]);
    expect(findYotei(db, key('002-01'))?.genbaMei).toBe('駅前ビル');
    expect(findYotei(db, key('003-01'))).toBeNull();
  });

  it('予定がある最新の日を返す。1 件もなければ null', () => {
    expect(saishinYoteiBi(db)).toBeNull();
    register({ shukka_bi: '2026-12-03' });
    register({ shukka_bi: '2026-12-02' });
    expect(saishinYoteiBi(db)).toBe('2026-12-03');
  });
});

describe('出荷予定の更新と削除 (01 R-Y06〜R-Y08、R-Y11)', () => {
  it('R-Y06 更新できるのは予定数量・開始時刻・備考だけ。version が 1 上がる。出荷日・契約・配合は変わらない', () => {
    register();
    const r = updateYotei(db, key('001-01'), yoteiKoshin({ yotei_suryo: '12.25', kaishi_jikoku: '09:30', biko: '変更', keiyaku_cd: 'K002', haigo_no: 'B00001' }), 1);
    expect(r.ok).toBe(true);
    expect(sql('SELECT shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku, biko, version FROM t_yotei')).toEqual([
      { shukka_bi: '2026-12-01', shukka_no: 1, edaban: 1, haigo_no: 'A04163', yotei_suryo: '12.25', kaishi_jikoku: '09:30', biko: '変更', version: 2 },
    ]);
    expect(sql('SELECT keiyaku_cd FROM t_shukka')).toEqual([{ keiyaku_cd: 'K001' }]);
  });

  it('R-Y08 更新の対象がもうなければ nai。同じ version で 2 回更新すると、後の方は kyogo で先の更新が残る', () => {
    expect(updateYotei(db, key('001-01'), yoteiKoshin(), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    register();
    expect(updateYotei(db, key('001-01'), yoteiKoshin({ biko: '先' }), 1).ok).toBe(true);
    expect(updateYotei(db, key('001-01'), yoteiKoshin({ biko: '後' }), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(findYotei(db, key('001-01'))?.biko).toBe('先');
  });

  it('R-Y08 削除の対象がもうなければ nai。version が古ければ kyogo で消さない', () => {
    expect(deleteYotei(db, key('001-01'), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    register();
    updateYotei(db, key('001-01'), yoteiKoshin({ biko: '先' }), 1);
    expect(deleteYotei(db, key('001-01'), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(listYotei(db, DAY)).toHaveLength(1);
  });

  it('R-Y07 実績がある予定は、件数を出して消さない。外部キーも止める。実績がなければ消え、出荷指示配合値もいっしょに消える', () => {
    register();
    db.prepare("INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, bin_kigo) VALUES (3, 3, '水', 1, 'W')").run();
    db.prepare("INSERT INTO t_yotei_shiji (shukka_bi, shukka_no, edaban, bin_no, shiji_ryo) VALUES ('2026-12-01', 1, 1, 3, '173.0')").run();
    createJisseki(db, key('001-01'), jisseki());

    const r = deleteYotei(db, key('001-01'), 1);
    expect(r).toEqual({ ok: false, error: { kind: 'kinshi', message: 'この予定には出荷実績（1 件）があるため、削除できません。' } });
    expect(listYotei(db, DAY)[0]?.jotai).toEqual({ kind: 'jisseki_ari', kensu: 1 });
    expect(() => db.prepare("DELETE FROM t_yotei WHERE shukka_no = 1 AND edaban = 1").run()).toThrow(/FOREIGN KEY constraint failed/);
    expect(sql('SELECT * FROM t_yotei_shiji')).toHaveLength(1);

    db.prepare('DELETE FROM t_jisseki').run();
    expect(deleteYotei(db, key('001-01'), 1).ok).toBe(true);
    expect(sql('SELECT * FROM t_yotei_shiji')).toEqual([]);
    expect(sql('SELECT * FROM t_shukka')).toEqual([]);
  });

  it('R-Y11 実績がある予定でも、予定数量は直せる (製造量の合計とは比べない)', () => {
    register();
    createJisseki(db, key('001-01'), jisseki({ seizo_ryo: '9' }));
    expect(updateYotei(db, key('001-01'), yoteiKoshin({ yotei_suryo: '1' }), 1).ok).toBe(true);
    expect(findYotei(db, key('001-01'))?.yoteiSuryo).toBeDefined();
  });
});
