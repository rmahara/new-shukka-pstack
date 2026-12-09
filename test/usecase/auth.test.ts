import { beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { createUser, findSession, login, logout } from '../../src/usecase/auth.ts';
import { hashPassword, verifyPassword } from '../../src/usecase/password.ts';
import { testDb } from './helpers.ts';

// テスト専用のパスワード (実際の運用の値ではない)
const PASSWORD = 'test-only-password-1';
const T0 = new Date('2026-12-09T09:00:00.000Z');
const minutes = (n: number): Date => new Date(T0.getTime() + n * 60_000);

let db: Database.Database;
beforeEach(async () => {
  db = testDb();
  await createUser(db, { loginId: 'admin', shimei: '管理者', role: 'kanri', password: PASSWORD });
});

describe('パスワードのハッシュ', () => {
  it('塩つきなので、同じパスワードでも保存値が違う。合うものだけを受ける', async () => {
    const a = await hashPassword(PASSWORD);
    const b = await hashPassword(PASSWORD);
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(a).not.toContain(PASSWORD);
    expect(await verifyPassword(PASSWORD, a)).toBe(true);
    expect(await verifyPassword(`${PASSWORD}x`, a)).toBe(false);
  });
  it('壊れた保存値や、細工した係数は false。例外にしない', async () => {
    for (const stored of ['', 'x', 'scrypt$1$8$1$AA$AA', 'scrypt$16384$8$1$AA', 'scrypt$1073741824$8$1$AA$AA', 'scrypt$16384$8$1$AA$AA$AA']) {
      expect(await verifyPassword(PASSWORD, stored), stored).toBe(false);
    }
  });
  it('長すぎるパスワードはハッシュにかけず、誤りにする', async () => {
    const stored = await hashPassword(PASSWORD);
    expect(await verifyPassword('a'.repeat(257), stored)).toBe(false);
  });
});

describe('利用者の追加', () => {
  it('パスワードは平文で保存しない', () => {
    const row = db.prepare('SELECT password_hash FROM m_user WHERE login_id = ?').get('admin') as { password_hash: string };
    expect(row.password_hash).not.toContain(PASSWORD);
    expect(row.password_hash.startsWith('scrypt$')).toBe(true);
  });
  it('同じ ID は上書きせず止める。短いパスワード、空の ID も止める', async () => {
    expect((await createUser(db, { loginId: 'admin', shimei: 'x', role: 'ippan', password: PASSWORD })).ok).toBe(false);
    expect((await createUser(db, { loginId: 'u2', shimei: 'x', role: 'ippan', password: 'short' })).ok).toBe(false);
    expect((await createUser(db, { loginId: ' ', shimei: 'x', role: 'ippan', password: PASSWORD })).ok).toBe(false);
  });
});

describe('ログイン (設計書 7.1)', () => {
  it('正しい ID とパスワードでセッションができる。DB にはセッションの値の SHA-256 だけが残る', async () => {
    const r = await login(db, ' admin ', PASSWORD, T0);

    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(findSession(db, r.token, minutes(1))).toMatchObject({ loginId: 'admin', role: 'kanri' });
    const saved = db.prepare('SELECT token_hash, kigen FROM t_session').all() as { token_hash: string; kigen: string }[];
    expect(saved).toHaveLength(1);
    expect(saved[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(saved[0]?.token_hash).not.toBe(r.token);
    expect(saved[0]?.kigen).toBe('2026-12-09T21:00:00.000Z');
  });

  it('ID がない、パスワードが違うときは、同じ失敗を返す (どちらか分からない)', async () => {
    expect(await login(db, 'nobody', PASSWORD, T0)).toEqual({ ok: false });
    expect(await login(db, 'admin', 'wrong-password-1', T0)).toEqual({ ok: false });
  });

  it('ログインのたびに別のセッションの値ができる', async () => {
    const a = await login(db, 'admin', PASSWORD, T0);
    const b = await login(db, 'admin', PASSWORD, T0);
    expect(a.ok && b.ok && a.token !== b.token).toBe(true);
  });

  it('セッションは 12 時間で切れる。ログアウトで消える。無効にした利用者は使えない', async () => {
    const r = await login(db, 'admin', PASSWORD, T0);
    if (!r.ok) throw new Error('ログインできない');
    expect(findSession(db, r.token, new Date('2026-12-09T20:59:59.000Z'))).not.toBeNull();
    expect(findSession(db, r.token, new Date('2026-12-09T21:00:00.000Z'))).toBeNull();
    expect(findSession(db, 'でたらめ', T0)).toBeNull();

    db.prepare('UPDATE m_user SET yuko = 0').run();
    expect(findSession(db, r.token, T0)).toBeNull();
    db.prepare('UPDATE m_user SET yuko = 1').run();
    logout(db, r.token);
    expect(findSession(db, r.token, T0)).toBeNull();
  });

  it('5 回続けて失敗すると、正しいパスワードでも 15 分入れない。15 分たてば入れる', async () => {
    for (let i = 0; i < 5; i++) expect(await login(db, 'admin', 'wrong-password-1', T0)).toEqual({ ok: false });

    expect(await login(db, 'admin', PASSWORD, minutes(14))).toEqual({ ok: false });
    expect((await login(db, 'admin', PASSWORD, minutes(15))).ok).toBe(true);
    expect(db.prepare('SELECT login_shippai, lock_made FROM m_user').get()).toEqual({ login_shippai: 0, lock_made: null });
  });

  it('4 回失敗しても、成功すれば数え直しになる。ロックは 5 回目から', async () => {
    for (let i = 0; i < 4; i++) await login(db, 'admin', 'wrong-password-1', T0);
    expect((await login(db, 'admin', PASSWORD, T0)).ok).toBe(true);
    for (let i = 0; i < 4; i++) await login(db, 'admin', 'wrong-password-1', T0);
    expect((await login(db, 'admin', PASSWORD, T0)).ok).toBe(true);
  });

  it('ロック中の失敗は、ロックの時刻を延ばさない', async () => {
    for (let i = 0; i < 5; i++) await login(db, 'admin', 'wrong-password-1', T0);
    await login(db, 'admin', 'wrong-password-1', minutes(10));
    expect((await login(db, 'admin', PASSWORD, minutes(15))).ok).toBe(true);
  });

  it('無効にした利用者はログインできない', async () => {
    db.prepare('UPDATE m_user SET yuko = 0').run();
    expect(await login(db, 'admin', PASSWORD, T0)).toEqual({ ok: false });
  });
});
