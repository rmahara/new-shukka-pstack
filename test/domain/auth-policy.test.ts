import { describe, expect, it } from 'vitest';
import { afterFailure, can, isExpired, isLocked, LOGIN_SHOKICHI, sessionKigen, type LoginState } from '../../src/domain/auth-policy.ts';

const T0 = new Date('2026-12-09T09:00:00.000Z');
const minutes = (n: number): Date => new Date(T0.getTime() + n * 60_000);

describe('権限 (設計書 7.2)', () => {
  it('ビンの編集と設定の編集は管理者だけ。設定の閲覧は一般もできる', () => {
    expect(can('ippan', 'bin-edit')).toBe(false);
    expect(can('kanri', 'bin-edit')).toBe(true);
    expect(can('ippan', 'settei-edit')).toBe(false);
    expect(can('kanri', 'settei-edit')).toBe(true);
    expect(can('ippan', 'settei-view')).toBe(true);
    expect(can('ippan', 'keiyaku-edit')).toBe(true);
    expect(can('ippan', 'haigo-edit')).toBe(true);
  });
});

describe('ログイン失敗の数え方 (設計書 7.1)', () => {
  const fail = (state: LoginState, now: Date): LoginState => afterFailure(state, now);

  it('4 回目まではロックしない。5 回目で 15 分のロックを付ける', () => {
    let state = LOGIN_SHOKICHI;
    for (let i = 1; i <= 4; i++) {
      state = fail(state, T0);
      expect(state).toEqual({ shippai: i, lockMade: null });
      expect(isLocked(state, T0)).toBe(false);
    }
    state = fail(state, T0);
    expect(state).toEqual({ shippai: 5, lockMade: '2026-12-09T09:15:00.000Z' });
    expect(isLocked(state, minutes(14))).toBe(true);
    expect(isLocked(state, minutes(15))).toBe(false);
  });
  it('ロックが解けた後の失敗は数え直して 1 回目にする', () => {
    const locked: LoginState = { shippai: 5, lockMade: '2026-12-09T09:15:00.000Z' };
    expect(fail(locked, minutes(16))).toEqual({ shippai: 1, lockMade: null });
  });
});

describe('セッションの期限', () => {
  it('12 時間後。期限の時刻を過ぎたら切れている', () => {
    const kigen = sessionKigen(T0);
    expect(kigen).toBe('2026-12-09T21:00:00.000Z');
    expect(isExpired(kigen, new Date('2026-12-09T20:59:59.999Z'))).toBe(false);
    expect(isExpired(kigen, new Date('2026-12-09T21:00:00.000Z'))).toBe(true);
  });
});
