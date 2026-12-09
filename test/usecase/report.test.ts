import type Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseTanniryoJoken } from '../../src/domain/rules/tanniryo-joken.ts';
import { keikokuBun } from '../../src/domain/tanniryo/denpyo.ts';
import { keisanTanniryo } from '../../src/domain/tanniryo/keisan.ts';
import { findNonyusho, loadTanniryoNyuryoku, tanniryoShutsuryo } from '../../src/usecase/report.ts';
import { getSettei } from '../../src/usecase/settei.ts';
import { HANTEI_KIJUN, SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';
import { sampleKey } from '../pdf/sample.ts';
import { testDb, unwrap } from './helpers.ts';
import { addJisseki, BI, seedSample } from './report-seed.ts';

/** 条件の画面の値を、入力規則の通した結果にする */
const joken = (o: Record<string, string> = {}) => unwrap(parseTanniryoJoken({
  bi_from: BI, bi_to: BI, no_from: '', no_to: '', kijun_inji: 'on',
  hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '0', ...o,
}));

let db: Database.Database;
beforeEach(() => {
  db = testDb();
  seedSample(db);
});

describe('帳票の計算の入力を DB から読む (usecase/report.ts)', () => {
  it('伝票 001-01-01 の入力が、P2 の固定データと同じになる (基準と差の桁は呼ぶ側の値)', () => {
    const loaded = loadTanniryoNyuryoku(db, sampleKey(), { hanteiKijun: HANTEI_KIJUN, saKeta: 0 });
    expect(loaded?.ok && loaded.value.batches.map((b) => ({ ...b, meisai: b.meisai.toSorted((x, y) => x.binNo - y.binNo) }))).toEqual(
      SAMPLE_INPUT.batches.map((b) => ({ ...b, meisai: b.meisai.toSorted((x, y) => x.binNo - y.binNo) })),
    );
    expect(loaded?.ok && keisanTanniryo(loaded.value).junsan.keikaku).toEqual(keisanTanniryo(SAMPLE_INPUT).junsan.keikaku);
  });

  it('ない伝票は null', () => {
    expect(loadTanniryoNyuryoku(db, sampleKey('009-01-01'), { hanteiKijun: HANTEI_KIJUN, saKeta: 0 })).toBeNull();
  });

  it('練量が 0 の伝票は計算できないので、止めて伝票を示す (割り算ができない)', () => {
    db.prepare("UPDATE t_batch SET neri_ryo = '0' WHERE batch_no = 2").run();
    const r = loadTanniryoNyuryoku(db, sampleKey(), { hanteiKijun: HANTEI_KIJUN, saKeta: 0 });
    expect(r).toMatchObject({ ok: false, error: { kind: 'kinshi' } });
    expect(JSON.stringify(r)).toContain('2026-12-01 出荷No 001-01 の伝票No 1: 練量が 0');
  });
});

describe('単位量計量印字記録の対象 (03 §1.3)', () => {
  beforeEach(() => {
    // 001-01-02 (同じ予定の 2 台目、バッチなし) と、別の日の 002-01-01
    addJisseki(db, BI, 1, 1, 2, '08:42', '3.50');
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-02', 2, 'K001')").run();
    db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-02', 2, 1, 'A04163', '4', '09:00')").run();
    addJisseki(db, '2026-12-02', 2, 1, 1, '09:00', '4.00');
  });

  const keys = (j: ReturnType<typeof joken>): string[] => {
    const r = tanniryoShutsuryo(db, j);
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value.denpyo.map((d) => `${d.header.key.shukkaBi} ${d.header.key.shukkaNo}-${d.header.key.edaban}-${d.header.key.ruikeiDaisu}`);
  };

  it('出荷日の範囲の伝票を、出荷日・出荷No・枝番・累計台数の順に', () => {
    expect(keys(joken({ bi_to: '2026-12-02' }))).toEqual(['2026-12-01 1-1-1', '2026-12-01 1-1-2', '2026-12-02 2-1-1']);
    expect(keys(joken())).toEqual(['2026-12-01 1-1-1', '2026-12-01 1-1-2']);
  });

  it('出荷No の範囲は、伝票のキーの先頭 (入力の長さまで) の比較', () => {
    const wide = { bi_to: '2026-12-02' };
    expect(keys(joken({ ...wide, no_from: '002' }))).toEqual(['2026-12-02 2-1-1']);
    expect(keys(joken({ ...wide, no_to: '001' }))).toEqual(['2026-12-01 1-1-1', '2026-12-01 1-1-2']);
    expect(keys(joken({ ...wide, no_from: '001-01-02', no_to: '001-01-02' }))).toEqual(['2026-12-01 1-1-2']);
  });

  it('条件に合う伝票がなければ空 (画面が 0 件のメッセージを出す)', () => {
    expect(keys(joken({ bi_from: '2026-11-01', bi_to: '2026-11-30' }))).toEqual([]);
  });

  it('バッチのない伝票も対象。9 行の帳票になる (旧と同じ)', () => {
    const r = tanniryoShutsuryo(db, joken());
    expect(r.ok && r.value.denpyo[1]?.batches).toEqual([]);
  });

  it('会社名は設定から。基準と差の桁は画面の値を使い、設定 (m_settei) は変えない', () => {
    const before = getSettei(db);
    const r = tanniryoShutsuryo(db, joken({ hantei_kijun_3: '0', sa_keta: '2' }));
    expect(r.ok && r.value.kaishaMei).toBe('架空生コン株式会社');
    // 水の基準 0 なら、差が 0 でない水は不合格。細骨材の基準 3 は変わらない
    const first = r.ok ? r.value.denpyo[0] : undefined;
    expect(first?.kekka.hantei.find((h) => h.taisho.kind === 'bin' && h.taisho.binNo === 7)?.gokaku).toBe(false);
    expect(first?.kekka.hantei.find((h) => h.taisho.kind === 'bin' && h.taisho.binNo === 8)?.gokaku).toBe(true);
    expect(getSettei(db)).toEqual(before);
    expect(db.prepare('SELECT hantei_kijun_3, sa_keta, version FROM m_settei').get()).toEqual({ hantei_kijun_3: '1', sa_keta: 0, version: 1 });
  });

  it('帳票に出さないビンの警告が、伝票を示す文になる (03 §1.4)', () => {
    // 動荷重に値があるビン 6 (細骨材) を未使用にする
    db.prepare('UPDATE m_bin SET shiyo = 0 WHERE bin_no = 6').run();
    const r = tanniryoShutsuryo(db, joken());
    expect(r.ok && keikokuBun(r.value.denpyo[0] as NonNullable<typeof r.value.denpyo[0]>)).toEqual([
      '2026-12-01 出荷No 001-01 の伝票No 1: ビン 6（細骨材）は計量ビンマスタで未使用のため、帳票に出していません。',
    ]);
  });

  it('計算できない伝票があれば、出力全体を止める', () => {
    db.prepare("UPDATE t_jisseki SET seizo_ryo = '0' WHERE ruikei_daisu = 2").run();
    expect(tanniryoShutsuryo(db, joken())).toMatchObject({ ok: false, error: { kind: 'kinshi' } });
  });
});

describe('納入書の入力 (03 §2.3、§2.4)', () => {
  it('配合表・呼び方・比・備考を、配合と設定から組み立てる', () => {
    const n = findNonyusho(db, sampleKey());
    expect(n).toMatchObject({
      denpyoNo: '1', nonyuBi: '2026年12月1日', atesaki: '架空建設 殿', kaishaMei: '架空生コン株式会社', kojoMei: '架空工場', nonyuBasho: '市民ホール新築',
      shaBan: '318', hatsuJikoku: '08:20', nonyuYoseki: '3.75 m³', yobikataKigo: '普通', yobiKyodo: '21', slump: '15', saidaiSunpo: '20', cementKigo: 'N',
      mizuCementHi: '57.0', saikotsuzaiRitsu: '47.0', biko: ['配合の種別: 標準配合', '基礎'],
    });
    expect(n?.haigoRetsu.map((c) => c.atai)).toEqual(['302', '', '', '172.0', '337', '295', '211', '541', '443', '', '3.02', '1.51', '']);
  });

  it('累計は同じ予定の伝票を発時刻の順に足す。別の予定の伝票は足さない (R-N03)', () => {
    addJisseki(db, BI, 1, 1, 2, '08:42', '3.50');
    db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K002', '別の建設', '別の現場')").run();
    db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES (?, 2, 'K002')").run(BI);
    db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES (?, 2, 1, 'A04163', '4', '07:00')").run(BI);
    addJisseki(db, BI, 2, 1, 1, '07:00', '9.00', 3);
    expect(findNonyusho(db, sampleKey())?.ruikei).toBe('3.75 m³');
    expect(findNonyusho(db, sampleKey('001-01-02'))?.ruikei).toBe('7.25 m³');
  });

  it('ない伝票は null', () => {
    expect(findNonyusho(db, sampleKey('009-01-01'))).toBeNull();
  });

  it('納入書は出荷指示配合値を使わず、配合計画値を出す (R-N02)', () => {
    expect(findNonyusho(db, sampleKey())?.haigoRetsu[3]?.atai).toBe('172.0');
  });
});
