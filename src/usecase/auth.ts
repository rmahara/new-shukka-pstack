// ログイン、セッション、利用者の追加 (設計書 7.1)。パスワードはハッシュで持ち、セッションの値は SHA-256 だけを DB に残す。
import type Database from 'better-sqlite3';
import { createHash, randomBytes } from 'node:crypto';
import { afterFailure, isExpired, isLocked, LOGIN_SHOKICHI, sessionKigen, type LoginState, type Role } from '../domain/auth-policy.ts';
import { nyuryokuError, okKekka, type Kekka } from '../domain/kekka.ts';
import { toUser, type Row, type UserRow } from '../db/rows.ts';
import { hashPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, verifyPassword } from './password.ts';

export type SessionUser = { readonly userId: number; readonly loginId: string; readonly shimei: string; readonly role: Role };

export type LoginResult = { readonly ok: true; readonly token: string; readonly user: SessionUser } | { readonly ok: false };

const LOGIN_ID_MAX_LENGTH = 64;

const toSessionUser = (u: UserRow): SessionUser => ({ userId: u.userId, loginId: u.loginId, shimei: u.shimei, role: u.role });
const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

// 利用者がいないときも、同じ時間をかけてハッシュを確かめる (ID の有無が応答時間に出ないように)
let dummyHash: Promise<string> | null = null;
const getDummyHash = (): Promise<string> => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')));

const findByLoginId = (db: Database.Database, loginId: string): UserRow | null => {
  const row = db.prepare('SELECT * FROM m_user WHERE login_id = ?').get(loginId) as Row | undefined;
  return row === undefined ? null : toUser(row);
};

const stateOf = (u: UserRow): LoginState => ({ shippai: u.loginShippai, lockMade: u.lockMade });

function saveLoginState(db: Database.Database, userId: number, state: LoginState): void {
  db.prepare('UPDATE m_user SET login_shippai = ?, lock_made = ? WHERE user_id = ?').run(state.shippai, state.lockMade, userId);
}

/**
 * ログイン。失敗の理由は返さない (ID がない、パスワードが違う、無効、ロック中のどれも同じ失敗)。
 * ロック中は正しいパスワードでも失敗にする (正しいことを教えないため)。
 * 失敗の回数は、書き込みのトランザクションの中で読み直して数える (同時に失敗しても数え落とさない)。
 */
export async function login(db: Database.Database, loginIdInput: string, password: string, now: Date): Promise<LoginResult> {
  const loginId = loginIdInput.trim();
  const candidate = loginId.length <= LOGIN_ID_MAX_LENGTH ? findByLoginId(db, loginId) : null;
  const passwordOk = await verifyPassword(password, candidate?.passwordHash ?? (await getDummyHash()));
  return db.transaction((): LoginResult => {
    const user = candidate === null ? null : findByLoginId(db, candidate.loginId);
    if (user === null || !user.yuko || isLocked(stateOf(user), now)) return { ok: false };
    if (!passwordOk || candidate?.passwordHash !== user.passwordHash) {
      saveLoginState(db, user.userId, afterFailure(stateOf(user), now));
      return { ok: false };
    }
    saveLoginState(db, user.userId, LOGIN_SHOKICHI);
    db.prepare('DELETE FROM t_session WHERE kigen <= ?').run(now.toISOString());
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO t_session (token_hash, user_id, kigen) VALUES (?, ?, ?)').run(tokenHash(token), user.userId, sessionKigen(now));
    return { ok: true, token, user: toSessionUser(user) };
  }).immediate();
}

/** セッションの値から利用者を引く。期限切れ、無効にした利用者は null */
export function findSession(db: Database.Database, token: string, now: Date): SessionUser | null {
  const row = db.prepare(
    `SELECT u.*, s.kigen FROM t_session s JOIN m_user u ON u.user_id = s.user_id WHERE s.token_hash = ?`,
  ).get(tokenHash(token)) as (Row & { kigen: string }) | undefined;
  if (row === undefined || isExpired(row.kigen, now)) return null;
  const user = toUser(row);
  return user.yuko ? toSessionUser(user) : null;
}

export function logout(db: Database.Database, token: string): void {
  db.prepare('DELETE FROM t_session WHERE token_hash = ?').run(tokenHash(token));
}

export type NewUser = { readonly loginId: string; readonly shimei: string; readonly role: Role; readonly password: string };

/** 利用者を足す (tools/add-user.ts から。画面は作らない)。同じ ID があれば上書きせず止める */
export async function createUser(db: Database.Database, input: NewUser): Promise<Kekka<number>> {
  const loginId = input.loginId.trim();
  const shimei = input.shimei.trim();
  if (loginId === '' || loginId.length > LOGIN_ID_MAX_LENGTH) return nyuryokuError('login_id', `ログイン ID は 1〜${LOGIN_ID_MAX_LENGTH} 文字で入力してください。`);
  if (shimei === '') return nyuryokuError('shimei', '氏名を入力してください。');
  if (input.password.length < PASSWORD_MIN_LENGTH || input.password.length > PASSWORD_MAX_LENGTH) {
    return nyuryokuError('password', `パスワードは ${PASSWORD_MIN_LENGTH}〜${PASSWORD_MAX_LENGTH} 文字にしてください。`);
  }
  const passwordHash = await hashPassword(input.password);
  return db.transaction((): Kekka<number> => {
    if (findByLoginId(db, loginId) !== null) return nyuryokuError('login_id', `ログイン ID ${loginId} はすでに登録されています。`);
    const result = db.prepare('INSERT INTO m_user (login_id, shimei, password_hash, role) VALUES (?, ?, ?, ?)').run(loginId, shimei, passwordHash, input.role);
    return okKekka(Number(result.lastInsertRowid));
  }).immediate();
}

/**
 * パスワードの再設定 (道具 tools/reset-password.ts から呼ぶ。画面はない)。
 * 失敗の回数とロックも戻し、その利用者の使用中のセッションは消す (古いパスワードで入った人を残さない)。
 */
export async function resetPassword(db: Database.Database, loginIdInput: string, password: string): Promise<Kekka<number>> {
  const loginId = loginIdInput.trim();
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return nyuryokuError('password', `パスワードは ${PASSWORD_MIN_LENGTH}〜${PASSWORD_MAX_LENGTH} 文字にしてください。`);
  }
  const passwordHash = await hashPassword(password);
  return db.transaction((): Kekka<number> => {
    const user = loginId.length <= LOGIN_ID_MAX_LENGTH ? findByLoginId(db, loginId) : null;
    if (user === null) return nyuryokuError('login_id', `ログイン ID ${loginId} は登録されていません。`);
    db.prepare('UPDATE m_user SET password_hash = ?, login_shippai = 0, lock_made = NULL, version = version + 1 WHERE user_id = ?').run(passwordHash, user.userId);
    db.prepare('DELETE FROM t_session WHERE user_id = ?').run(user.userId);
    return okKekka(user.userId);
  }).immediate();
}
