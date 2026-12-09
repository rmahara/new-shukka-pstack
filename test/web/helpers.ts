// HTTP のテストの道具。app.request() でネットワークなしに呼ぶ。パスワードと秘密の値はテスト専用 (運用の値ではない)。
import type Database from 'better-sqlite3';
import type { Hono } from 'hono';
import { createApp } from '../../src/web/app.ts';
import type { Env } from '../../src/web/context.ts';
import { createUser } from '../../src/usecase/auth.ts';
import { seedSandBins, testDb } from '../usecase/helpers.ts';

export const ORIGIN = 'http://localhost';
export const ADMIN = { loginId: 'admin', password: 'test-only-password-1' };
export const IPPAN = { loginId: 'ippan', password: 'test-only-password-2' };
export const SECRET = 'test-only-secret-0123456789abcdef0123456789';

export type World = {
  readonly app: Hono<Env>;
  readonly db: Database.Database;
  /** テストの時計。clock.now を書き換えて進める */
  readonly clock: { now: Date };
};

export async function makeWorld(): Promise<World> {
  const db = testDb();
  seedSandBins(db);
  await createUser(db, { loginId: ADMIN.loginId, shimei: '管理 太郎', role: 'kanri', password: ADMIN.password });
  await createUser(db, { loginId: IPPAN.loginId, shimei: '一般 花子', role: 'ippan', password: IPPAN.password });
  const clock = { now: new Date('2026-12-09T09:00:00.000Z') };
  const app = createApp({ db, sessionSecret: SECRET, now: () => clock.now });
  return { app, db, clock };
}

const form = (values: Record<string, string>): string => new URLSearchParams(values).toString();

export type Sent = { readonly cookie?: string; readonly origin?: string | null; readonly headers?: Record<string, string> };

export function post(app: Hono<Env>, path: string, values: Record<string, string>, sent: Sent = {}): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', ...sent.headers };
  if (sent.cookie !== undefined) headers['Cookie'] = sent.cookie;
  const origin = sent.origin === undefined ? ORIGIN : sent.origin;
  if (origin !== null) headers['Origin'] = origin;
  return Promise.resolve(app.request(`${ORIGIN}${path}`, { method: 'POST', headers, body: form(values) }));
}

export function get(app: Hono<Env>, path: string, cookie?: string): Promise<Response> {
  return Promise.resolve(app.request(`${ORIGIN}${path}`, { headers: cookie === undefined ? {} : { Cookie: cookie } }));
}

/** Set-Cookie の「名前=値」だけを集めて、Cookie ヘッダーにする。値が消された (Max-Age=0) ものは外す */
export function cookiesOf(res: Response, previous = ''): string {
  const jar = new Map(previous === '' ? [] : previous.split('; ').map((p) => [p.slice(0, p.indexOf('=')), p] as const));
  for (const line of res.headers.getSetCookie()) {
    const pair = line.split(';')[0] ?? '';
    const name = pair.slice(0, pair.indexOf('='));
    if (/max-age=0/i.test(line) || pair.endsWith('=')) jar.delete(name);
    else jar.set(name, pair);
  }
  return [...jar.values()].join('; ');
}

export async function loginAs(world: World, who: { loginId: string; password: string }): Promise<string> {
  const res = await post(world.app, '/login', { login_id: who.loginId, password: who.password });
  if (res.status !== 303) throw new Error(`ログインできません: ${res.status}`);
  return cookiesOf(res);
}

/** HTML の中の input の値 (name 指定) を取る。エスケープは元に戻さない */
export function inputValue(htmlText: string, name: string): string | null {
  const m = new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`).exec(htmlText);
  return m?.[1] ?? null;
}
