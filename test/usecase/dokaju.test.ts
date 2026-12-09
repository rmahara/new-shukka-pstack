import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { toText } from '../../src/domain/decimal.ts';
import { parseShukkaBi, type ShukkaBi } from '../../src/domain/primitives.ts';
import { formatBatch, parseBatchKey, parseDenpyoKey, parseYoteiKey, type BatchKey, type DenpyoKey } from '../../src/domain/shukka-key.ts';
import { createBatch, deleteBatch, findBatch, listBatch, meisaiBins, mokuteki, updateBatch } from '../../src/usecase/dokaju.ts';
import { createJisseki, deleteJisseki } from '../../src/usecase/jisseki.ts';
import { createYotei } from '../../src/usecase/yotei.ts';
import { batchKoshin, batchShinki, jisseki, seedBatchBins, seedMasters, testDb, yotei } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
  seedMasters(db);
  seedBatchBins(db);
});

const DAY = parseShukkaBi('2026-12-01') as ShukkaBi;
const must = <T>(v: T | null): T => {
  if (v === null) throw new Error('キーが読めません');
  return v;
};
const dKey = (text: string, bi: ShukkaBi = DAY): DenpyoKey => must(parseDenpyoKey(bi, text));
const bKey = (text: string, bi: ShukkaBi = DAY): BatchKey => must(parseBatchKey(bi, text));
const sql = (text: string): unknown[] => db.prepare(text).all();
/** バッチの練量を文字にする。バッチがなければ例外 */
const neri = (key: BatchKey): string => {
  const row = findBatch(db, key);
  if (row === null) throw new Error('バッチがありません');
  return toText(row.neriRyo);
};

/** 予定 001-01 (K001)、002-01 (K002) と、それぞれの伝票 001-01-01、002-01-01 */
beforeEach(() => {
  for (const k of ['K001', 'K002']) createYotei(db, yotei({ keiyaku_cd: k }));
  createJisseki(db, must(parseYoteiKey(DAY, '001-01')), jisseki());
  createJisseki(db, must(parseYoteiKey(DAY, '002-01')), jisseki());
});

/** バッチを登録して、「001-01-01-01」を返す */
function register(denpyo: string, o: Record<string, string> = {}): string {
  const r = createBatch(db, dKey(denpyo), batchShinki(db, o));
  if (!r.ok) throw new Error(`バッチを登録できません: ${JSON.stringify(r.error)}`);
  return formatBatch(r.value);
}

describe('動荷重の採番の目安 (01 R-D01、R-D02、設計書 4.2)', () => {
  it('R-D01 バッチ数の初期値はその伝票の最大 + 1。ほかの伝票は 1 から', () => {
    expect(mokuteki(db, dKey('001-01-01'))).toEqual({ batchNo: 1, ruikeiBatchNo: 1 });
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    register('001-01-01', { batch_no: '5', ruikei_batch_no: '2' });
    expect(mokuteki(db, dKey('001-01-01')).batchNo).toBe(6);
    expect(mokuteki(db, dKey('002-01-01')).batchNo).toBe(1);
  });

  it('R-D02 当日累計バッチ数の初期値はその日の最大 + 1。伝票をまたいで続き、日が変われば 1 から', () => {
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    register('002-01-01', { batch_no: '1', ruikei_batch_no: '2' });
    expect(mokuteki(db, dKey('001-01-01')).ruikeiBatchNo).toBe(3);
    createYotei(db, yotei({ shukka_bi: '2026-12-02' }));
    const other = parseShukkaBi('2026-12-02') as ShukkaBi;
    createJisseki(db, must(parseYoteiKey(other, '001-01')), jisseki());
    expect(mokuteki(db, dKey('001-01-01', other)).ruikeiBatchNo).toBe(1);
  });

  it('上限の次は番号を示さない (null)', () => {
    register('001-01-01', { batch_no: '99', ruikei_batch_no: '999' });
    expect(mokuteki(db, dKey('001-01-01'))).toEqual({ batchNo: null, ruikeiBatchNo: null });
  });
});

describe('動荷重の登録 (01 R-D03、R-D04、R-D10、R-D12)', () => {
  it('登録すると、見出しと明細が 1 つのバッチとして入り、読み直すと同じ値になる。値は保存する桁のまま丸めない', () => {
    expect(register('001-01-01', { settei_3: '273.1', keiryo_3: '272.9', hyomensui_4: '2.6' })).toBe('001-01-01-01');
    const row = findBatch(db, bKey('001-01-01-01'));
    expect(row).not.toBeNull();
    expect([row?.ruikeiBatchNo, row?.keiryoJikoku, row === null ? null : toText(row.neriRyo), row?.version, row?.shaBan, row?.genbaMei, row?.haigoNo]).toEqual([
      1, '08:30', '2', 1, '1234', '市民ホール新築', 'A04163',
    ]);
    expect(sql('SELECT bin_no, settei_chi, keiryo_chi, hyomensui_ritsu FROM t_batch_meisai ORDER BY bin_no')).toEqual([
      { bin_no: 1, settei_chi: '614', keiryo_chi: '613', hyomensui_ritsu: null },
      { bin_no: 3, settei_chi: '273.1', keiryo_chi: '272.9', hyomensui_ritsu: null },
      { bin_no: 4, settei_chi: '698', keiryo_chi: '700', hyomensui_ritsu: '2.6' },
    ]);
    expect(row?.meisai.map((m) => m.kind)).toEqual(['sonota', 'sonota', 'kotsuzai']);
  });

  it('R-D03 同じ伝票で同じバッチ数は登録できない。次の番号を示し、何も書かない (既存のバッチは置き換えない)', () => {
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    const r = createBatch(db, dKey('001-01-01'), batchShinki(db, { batch_no: '1', ruikei_batch_no: '2', settei_1: '999', keiryo_1: '999' }));
    expect(r).toEqual({
      ok: false,
      error: { kind: 'nyuryoku', errors: [{ field: 'batch_no', message: 'バッチ数 1 は、出荷No 001-01 の伝票No 1 ですでに使っています。バッチ数は伝票の中の番号です。ほかの番号（次の番号は 2）を入力してください。' }] },
    });
    expect(sql("SELECT settei_chi FROM t_batch_meisai WHERE bin_no = 1")).toEqual([{ settei_chi: '614' }]);
    expect(sql('SELECT COUNT(*) AS c FROM t_batch')).toEqual([{ c: 1 }]);
  });

  it('R-D04 当日累計バッチ数はその日のほかのバッチと重ならない。ほかの伝票でも同じ。日が違えば同じ番号を使える', () => {
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '7' });
    const r = createBatch(db, dKey('002-01-01'), batchShinki(db, { batch_no: '1', ruikei_batch_no: '7' }));
    expect(r).toEqual({
      ok: false,
      error: { kind: 'nyuryoku', errors: [{ field: 'ruikei_batch_no', message: '当日累計バッチ数 7 は、この出荷日に 出荷No 001-01 の伝票No 1 で使っています。当日累計バッチ数は1日の通し番号です。ほかの番号（次の番号は 8）を入力してください。' }] },
    });
    createYotei(db, yotei({ shukka_bi: '2026-12-02' }));
    const other = parseShukkaBi('2026-12-02') as ShukkaBi;
    createJisseki(db, must(parseYoteiKey(other, '001-01')), jisseki());
    expect(createBatch(db, dKey('001-01-01', other), batchShinki(db, { ruikei_batch_no: '7' })).ok).toBe(true);
  });

  it('R-D03、R-D04 両方が重なるときは、誤りを 2 つとも返す', () => {
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    const r = createBatch(db, dKey('001-01-01'), batchShinki(db, { batch_no: '1', ruikei_batch_no: '1' }));
    expect(!r.ok && r.error.kind === 'nyuryoku' && r.error.errors.map((e) => e.field)).toEqual(['batch_no', 'ruikei_batch_no']);
  });

  it('R-D12 伝票がもうなければ nai (ほかの人が削除した)。何も書かない', () => {
    db.prepare('DELETE FROM t_jisseki WHERE shukka_no = 2').run();
    expect(createBatch(db, dKey('002-01-01'), batchShinki(db))).toEqual({ ok: false, error: { kind: 'nai' } });
    expect(sql('SELECT * FROM t_batch')).toEqual([]);
  });

  it('見出しと明細は同じトランザクション: 明細の途中で失敗したら見出しも残らない', () => {
    // 13 番のビンは m_bin にない。入力の parse は通っても、外部キーが明細の書き込みを止める
    const input = batchShinki(db);
    const bad = { ...input, meisai: [...input.meisai, { kind: 'sonota' as const, binNo: 13 as const, settei: input.meisai[0].settei, keiryo: input.meisai[0].keiryo }] as typeof input.meisai };
    const r = createBatch(db, dKey('001-01-01'), bad);
    expect(r.ok).toBe(false);
    expect(sql('SELECT * FROM t_batch')).toEqual([]);
    expect(sql('SELECT * FROM t_batch_meisai')).toEqual([]);
  });
});

describe('動荷重の更新と削除 (01 R-D04、R-D10、R-D11、R-D13、設計書 7.3)', () => {
  beforeEach(() => {
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    register('001-01-01', { batch_no: '2', ruikei_batch_no: '2', settei_1: '500', keiryo_1: '501' });
  });
  const K1 = '001-01-01-01';

  it('R-D10 更新は、バッチ単位の値を変え、明細を入れ直す。値を空にしたビンの行は消える。version は 1 つ進む', () => {
    const input = batchKoshin(db, { ruikei_batch_no: '9', keiryo_jikoku: '09:15', neri_ryo: '1.75', settei_1: '', keiryo_1: '', settei_3: '273.1', keiryo_3: '272.9' });
    expect(updateBatch(db, bKey(K1), input, 1)).toEqual({ ok: true, value: undefined });
    const row = findBatch(db, bKey(K1));
    expect([row?.ruikeiBatchNo, row?.keiryoJikoku, row === null ? null : toText(row.neriRyo), row?.version]).toEqual([9, '09:15', '1.75', 2]);
    expect(sql(`SELECT bin_no FROM t_batch_meisai WHERE batch_no = 1 ORDER BY bin_no`)).toEqual([{ bin_no: 3 }, { bin_no: 4 }]);
    // もう 1 つのバッチ (batch_no = 2) は変わらない
    expect(sql('SELECT bin_no, settei_chi FROM t_batch_meisai WHERE batch_no = 2 ORDER BY bin_no')).toEqual([{ bin_no: 1, settei_chi: '500' }, { bin_no: 4, settei_chi: '698' }]);
  });

  it('R-D04 更新で、ほかのバッチが使っている当日累計バッチ数にすると止まる。自分の番号のままなら通る。旧の「変えていなければ調べない」例外は持たない', () => {
    const clash = updateBatch(db, bKey(K1), batchKoshin(db, { ruikei_batch_no: '2' }), 1);
    expect(clash).toEqual({
      ok: false,
      error: { kind: 'nyuryoku', errors: [{ field: 'ruikei_batch_no', message: '当日累計バッチ数 2 は、この出荷日に 出荷No 001-01 の伝票No 1 で使っています。当日累計バッチ数は1日の通し番号です。ほかの番号（次の番号は 3）を入力してください。' }] },
    });
    expect(findBatch(db, bKey(K1))?.version).toBe(1); // 何も書かない
    expect(updateBatch(db, bKey(K1), batchKoshin(db, { ruikei_batch_no: '1', neri_ryo: '1.50' }), 1).ok).toBe(true);
  });

  it('R-D11 更新するバッチがほかの人に消されていたら nai。作り直さない', () => {
    expect(deleteBatch(db, bKey(K1), 1).ok).toBe(true);
    expect(updateBatch(db, bKey(K1), batchKoshin(db), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    expect(sql('SELECT * FROM t_batch WHERE batch_no = 1')).toEqual([]);
    expect(sql('SELECT * FROM t_batch_meisai WHERE batch_no = 1')).toEqual([]);
  });

  it('同じ version で 2 回更新すると、2 回目は kyogo。先の更新が残る', () => {
    expect(updateBatch(db, bKey(K1), batchKoshin(db, { neri_ryo: '1.10' }), 1).ok).toBe(true);
    expect(updateBatch(db, bKey(K1), batchKoshin(db, { neri_ryo: '1.20' }), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(neri(bKey(K1))).toBe('1.1');
  });

  it('R-D13 削除は明細ごと消す。止める条件はない。残りの番号は振り直さない。version が古ければ kyogo、もうなければ nai', () => {
    expect(deleteBatch(db, bKey(K1), 9)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    expect(deleteBatch(db, bKey(K1), 1).ok).toBe(true);
    expect(sql('SELECT batch_no, ruikei_batch_no FROM t_batch')).toEqual([{ batch_no: 2, ruikei_batch_no: 2 }]);
    expect(sql('SELECT DISTINCT batch_no FROM t_batch_meisai')).toEqual([{ batch_no: 2 }]);
    expect(deleteBatch(db, bKey(K1), 1)).toEqual({ ok: false, error: { kind: 'nai' } });
    // 一番大きい番号を消したときだけ、次にその番号の目安が出る
    expect(deleteBatch(db, bKey('001-01-01-02'), 1).ok).toBe(true);
    expect(mokuteki(db, dKey('001-01-01'))).toEqual({ batchNo: 1, ruikeiBatchNo: 1 });
  });

  it('バッチがある伝票は削除できない (R-J08)。バッチを消せば削除できる', () => {
    const jissekiKey = dKey('001-01-01');
    const first = deleteJisseki(db, jissekiKey, 1);
    expect(first.ok).toBe(false);
    expect(!first.ok && first.error.kind).toBe('kinshi');
    deleteBatch(db, bKey(K1), 1);
    deleteBatch(db, bKey('001-01-01-02'), 1);
    expect(deleteJisseki(db, jissekiKey, 1).ok).toBe(true);
  });
});

describe('動荷重の一覧と明細のビン (01 R-D09、R-D15)', () => {
  it('R-D15 一覧は計量時刻・当日累計バッチ数・出荷No・枝番・累計台数・バッチ数の順。計量時刻が空 (旧データ) のバッチが先頭に来る', () => {
    register('001-01-01', { batch_no: '1', ruikei_batch_no: '3', keiryo_jikoku: '09:00' });
    register('002-01-01', { batch_no: '1', ruikei_batch_no: '2', keiryo_jikoku: '09:00' });
    register('001-01-01', { batch_no: '2', ruikei_batch_no: '1', keiryo_jikoku: '10:00' });
    db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES ('2026-12-01', 1, 1, 1, 3, 4, NULL, '2')").run();
    expect(listBatch(db, DAY).map((b) => [formatBatch(b.key), b.keiryoJikoku, b.ruikeiBatchNo])).toEqual([
      ['001-01-01-03', null, 4], ['002-01-01-01', '09:00', 2], ['001-01-01-01', '09:00', 3], ['001-01-01-02', '10:00', 1],
    ]);
    expect(listBatch(db, parseShukkaBi('2026-12-02') as ShukkaBi)).toEqual([]);
  });

  it('R-D09 明細に出るビンは、使用中のビンと、そのバッチに登録済みのビン (使用をやめたビンも) を、ビン番号順に', () => {
    register('001-01-01', { settei_5: '600', keiryo_5: '601' }); // S2 (5 番) に値がある
    db.prepare('UPDATE m_bin SET shiyo = 0 WHERE bin_no IN (5, 6)').run(); // S2 と S3 を使用をやめる
    expect(meisaiBins(db, null).map((b) => b.binNo)).toEqual([1, 3, 4]);
    expect(meisaiBins(db, bKey('001-01-01-01')).map((b) => b.binNo)).toEqual([1, 3, 4, 5]);
    expect(meisaiBins(db, bKey('001-01-01-02')).map((b) => b.binNo)).toEqual([1, 3, 4]);
  });

  it('保存した表面水率は、今のビンが骨材でなければ捨てて読む (設計書 3.4)', () => {
    register('001-01-01');
    db.prepare('UPDATE m_bin SET zairyo_kbn = 1 WHERE bin_no = 4').run(); // S1 をセメントに変えた
    expect(findBatch(db, bKey('001-01-01-01'))?.meisai.map((m) => m.kind)).toEqual(['sonota', 'sonota']);
  });

  it('見出しと明細の整合: 見出しの外部キーで、伝票のない見出し、見出しのない明細は作れない', () => {
    expect(() => db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, neri_ryo) VALUES ('2026-12-01', 9, 1, 1, 1, 1, '2')").run()).toThrow(/FOREIGN KEY/);
    expect(() => db.prepare("INSERT INTO t_batch_meisai (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, bin_no, settei_chi, keiryo_chi) VALUES ('2026-12-01', 1, 1, 1, 9, 1, '1', '1')").run()).toThrow(/FOREIGN KEY/);
  });
});
