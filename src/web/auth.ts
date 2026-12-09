// ログイン済みか、権限があるかを確かめるミドルウェア (設計書 7.1、7.2)。確かめるのはここで、画面のボタンを隠すのは補助。
import type { MiddlewareHandler } from 'hono';
import { getSignedCookie } from 'hono/cookie';
import { can, type Action } from '../domain/auth-policy.ts';
import { findSession } from '../usecase/auth.ts';
import type { AppDeps, Env } from './context.ts';
import { messagePage } from './views/layout.ts';

export const SESSION_COOKIE = 'shukka_session';

/** セッションのクッキーの署名を確かめ、DB のセッションから利用者を引く。なければログイン画面へ (303) */
export const requireLogin = (deps: AppDeps): MiddlewareHandler<Env> => async (c, next) => {
  const token = await getSignedCookie(c, deps.sessionSecret, SESSION_COOKIE);
  const user = typeof token === 'string' ? findSession(deps.db, token, deps.now()) : null;
  if (typeof token !== 'string' || user === null) return c.redirect('/login', 303);
  c.set('user', user);
  c.set('token', token);
  await next();
};

export const requireCan = (action: Action): MiddlewareHandler<Env> => async (c, next) => {
  const user = c.get('user');
  if (!can(user.role, action)) return c.html(messagePage('権限がありません', 'この操作をする権限がありません。', user), 403);
  await next();
};
