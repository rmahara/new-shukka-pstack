import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { parseKeiyakuCd } from '../../src/domain/primitives.ts';
import { createKeiyaku, deleteKeiyaku, findKeiyaku, listKeiyaku, updateKeiyaku } from '../../src/usecase/keiyaku.ts';
import { keiyaku, seedShukka, testDb } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
});
const K001 = parseKeiyakuCd('K001')!;

describe('契約マスタ (02 §3.1)', () => {
  it('新規に登録でき、version は 1、有効で始まる。一覧は契約コード順', () => {
    expect(createKeiyaku(db, keiyaku({ keiyaku_cd: 'k002' })).ok).toBe(true);
    expect(createKeiyaku(db, keiyaku()).ok).toBe(true);

    expect(listKeiyaku(db).map((r) => [r.keiyakuCd, r.version, r.yuko])).toEqual([['K001', 1, true], ['K002', 1, true]]);
  });

  it('K-1 登録済みのコードは、大文字小文字が違っても上書きせずに止める', () => {
    createKeiyaku(db, keiyaku({ sekosha_mei: '最初' }));

    const r = createKeiyaku(db, keiyaku({ keiyaku_cd: 'k001', sekosha_mei: '後から' }));

    expect(r).toMatchObject({ ok: false, error: { kind: 'nyuryoku', errors: [{ field: 'keiyaku_cd' }] } });
    expect(findKeiyaku(db, K001)?.sekoshaMei).toBe('最初');
  });

  it('K-2 更新できる。version が 1 上がる。コード以外の列を変える', () => {
    createKeiyaku(db, keiyaku());

    const r = updateKeiyaku(db, keiyaku({ sekosha_mei: '変更後', yuko: '' }), 1);

    expect(r.ok).toBe(true);
    expect(findKeiyaku(db, K001)).toMatchObject({ sekoshaMei: '変更後', yuko: false, version: 2 });
  });

  it('同じ行を同じ version で 2 回更新すると、後の方は kyogo になり、先の更新が残る', () => {
    createKeiyaku(db, keiyaku());
    expect(updateKeiyaku(db, keiyaku({ biko: '先' }), 1).ok).toBe(true);

    const r = updateKeiyaku(db, keiyaku({ biko: '後' }), 1);

    expect(r).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(findKeiyaku(db, K001)?.biko).toBe('先');
  });

  it('更新しようとした行がもうなければ nai', () => {
    expect(updateKeiyaku(db, keiyaku(), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
  });

  it('K-7 使われていない契約は削除できる', () => {
    createKeiyaku(db, keiyaku());
    expect(deleteKeiyaku(db, K001, 1).ok).toBe(true);
    expect(findKeiyaku(db, K001)).toBeNull();
  });

  it('K-6 出荷予定で使われていると、件数を出して止める。出荷実績があれば実績を先に言う', () => {
    createKeiyaku(db, keiyaku());
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    seedShukka(db, false);
    expect(deleteKeiyaku(db, K001, 1)).toEqual({ ok: false, error: { kind: 'kinshi', message: 'この契約は出荷予定（1 件）で使われているため、削除できません。' } });

    db.prepare("INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES ('2026-12-01', 1, 1, 1, 1, '1', '3', '08:00')").run();
    expect(deleteKeiyaku(db, K001, 1)).toEqual({ ok: false, error: { kind: 'kinshi', message: 'この契約は出荷実績（1 件）で使われているため、削除できません。' } });
    expect(findKeiyaku(db, K001)).not.toBeNull();
  });

  it('削除も version が古ければ kyogo、行がなければ nai', () => {
    createKeiyaku(db, keiyaku());
    updateKeiyaku(db, keiyaku({ biko: 'x' }), 1);
    expect(deleteKeiyaku(db, K001, 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(deleteKeiyaku(db, K001, 2).ok).toBe(true);
    expect(deleteKeiyaku(db, K001, 2)).toEqual({ ok: false, error: { kind: 'nai' } });
  });
});
