import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { dec, toText } from '../../src/domain/decimal.ts';
import { parseSettei } from '../../src/domain/rules/settei.ts';
import { ensureSettei, getSettei, updateSettei } from '../../src/usecase/settei.ts';
import { testDb, unwrap } from './helpers.ts';

let db: Database.Database;
beforeEach(() => {
  db = testDb();
});
const input = (o: Record<string, string> = {}) =>
  unwrap(parseSettei({ kaisha_mei: '架空生コン', kojo_mei: '架空工場', hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '1', ...o }));

describe('設定', () => {
  it('新しい DB の最初の設定は旧の既定値 (基準 1, 2, 1, 3, 3, 3、差の桁 0)。作り直しても上書きしない', () => {
    const s = getSettei(db);
    expect([1, 2, 3, 4, 5, 6].map((k) => toText(s.hanteiKijun[k as 1]))).toEqual(['1', '2', '1', '3', '3', '3']);
    expect([s.saKeta, s.version]).toEqual([0, 1]);

    updateSettei(db, input(), 1);
    ensureSettei(db);
    expect(getSettei(db).kaishaMei).toBe('架空生コン');
  });

  it('基準・差の桁・会社名を 1 回で更新し、version が上がる', () => {
    expect(updateSettei(db, input({ hantei_kijun_3: '1.5' }), 1).ok).toBe(true);
    const s = getSettei(db);
    expect([toText(s.hanteiKijun[3]), s.saKeta, s.kojoMei, s.version]).toEqual(['1.5', 1, '架空工場', 2]);
  });

  it('同じ version で 2 回更新すると後の方が kyogo。先の値が残り、一部だけ変わることもない', () => {
    updateSettei(db, input({ hantei_kijun_1: '2' }), 1);
    expect(updateSettei(db, input({ hantei_kijun_1: '9', hantei_kijun_6: '9' }), 1)).toEqual({ ok: false, error: { kind: 'kyogo' } });
    const s = getSettei(db);
    expect([toText(s.hanteiKijun[1]), toText(s.hanteiKijun[6])]).toEqual(['2', '3']);
  });

  it('行が 1 つもない DB では、読むときに原因が分かる例外にする', () => {
    db.prepare('DELETE FROM m_settei').run();
    expect(() => getSettei(db)).toThrow('m_settei に行がありません');
    expect(toText(dec('1'))).toBe('1');
  });
});
