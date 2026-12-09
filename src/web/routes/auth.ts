// G01 ログイン、ログアウト、G02 メニュー (設計書 6.1、7.1)。
import { Hono } from 'hono';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import { findSession, login, logout } from '../../usecase/auth.ts';
import { readForm } from '../forms/values.ts';
import { SESSION_COOKIE } from '../auth.ts';
import type { AppDeps, Env } from '../context.ts';
import { takeFlash } from '../flash.ts';
import { loginPage, menuPage } from '../views/auth.ts';

/** ログイン前の画面 (だれでも)。ログイン済みなら GET /login はメニューへ戻す */
export function publicAuthRoutes(deps: AppDeps): Hono<Env> {
  const app = new Hono<Env>();

  app.get('/login', async (c) => {
    const token = await getSignedCookie(c, deps.sessionSecret, SESSION_COOKIE);
    if (typeof token === 'string' && findSession(deps.db, token, deps.now()) !== null) return c.redirect('/', 303);
    return c.html(loginPage('', false));
  });

  app.post('/login', async (c) => {
    const values = await readForm(c);
    const loginId = values['login_id'] ?? '';
    const result = await login(deps.db, loginId, values['password'] ?? '', deps.now());
    if (!result.ok) return c.html(loginPage(loginId.slice(0, 64), true), 401);
    await setSignedCookie(c, SESSION_COOKIE, result.token, deps.sessionSecret, {
      path: '/', httpOnly: true, sameSite: 'Lax', secure: deps.secureCookie,
    });
    return c.redirect('/', 303);
  });

  return app;
}

/** ログイン後の画面。ログイン済みかの確認は app.ts が全体にかける */
export function securedAuthRoutes(deps: AppDeps): Hono<Env> {
  const app = new Hono<Env>();
  app.get('/', (c) => c.html(menuPage(c.get('user'), takeFlash(c))));

  app.post('/logout', (c) => {
    logout(deps.db, c.get('token'));
    deleteCookie(c, SESSION_COOKIE, { path: '/', secure: deps.secureCookie });
    return c.redirect('/login', 303);
  });

  return app;
}
