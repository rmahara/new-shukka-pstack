// Hono のアプリ。DB と秘密の値は呼ぶ側から渡す (テストは app.request() でネットワークなしに呼ぶ)。
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { readFileSync } from 'node:fs';
import { requireLogin } from './auth.ts';
import type { AppDeps, Env } from './context.ts';
import { binRoutes } from './routes/bin.ts';
import { dokajuRoutes } from './routes/dokaju.ts';
import { haigoRoutes } from './routes/haigo.ts';
import { jissekiRoutes } from './routes/jisseki.ts';
import { keiyakuRoutes } from './routes/keiyaku.ts';
import { nonyushoRoutes } from './routes/nonyusho.ts';
import { reportRoutes } from './routes/report.ts';
import { publicAuthRoutes, securedAuthRoutes } from './routes/auth.ts';
import { setteiRoutes } from './routes/settei.ts';
import { yoteiRoutes } from './routes/yotei.ts';
import { messagePage } from './views/layout.ts';

/** フォームの本文の上限 (バイト)。配合情報の一覧 (13 ビン × 3 欄) と備考が入る大きさに、余裕を見たもの */
const BODY_LIMIT_BYTES = 64 * 1024;

const asset = (file: string): string => readFileSync(new URL(`./public/${file}`, import.meta.url), 'utf8');

export type AppOptions = Pick<AppDeps, 'db' | 'sessionSecret'> & Partial<Pick<AppDeps, 'now' | 'secureCookie'>>;

export function createApp(options: AppOptions): Hono<Env> {
  const deps: AppDeps = { now: () => new Date(), secureCookie: false, ...options };
  const app = new Hono<Env>();
  const js = asset('app.js');
  const css = asset('app.css');
  const theme = asset('theme.js');

  const secure = secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'"], objectSrc: ["'none'"],
      baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'self'"],
    },
  });
  // PDF の応答は object-src 'none' を付けない。付けると、ブラウザの PDF 表示 (プラグイン) が iframe の中で止まることがある。
  // PDF は静的なバイト列で、スクリプトを動かさない。同じ出どころの iframe にだけ入れる (X-Frame-Options は SAMEORIGIN のまま)。
  const securePdf = secureHeaders({ contentSecurityPolicy: { frameAncestors: ["'self'"] } });
  app.use('*', (c, next) => (new URL(c.req.url).pathname.endsWith('.pdf') ? securePdf(c, next) : secure(c, next)));
  // 状態を変える操作 (POST) は、同じ出どころ (Origin、Sec-Fetch-Site) からのものだけを受ける (CSRF 対策)
  app.use('*', csrf());
  app.use('*', bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => c.text('Payload Too Large', 413) }));
  // ログイン後の画面は、戻るボタンで別の人に見せないよう、保存させない
  app.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.get('/app.js', (c) => c.body(js, 200, { 'Content-Type': 'text/javascript; charset=utf-8' }));
  app.get('/theme.js', (c) => c.body(theme, 200, { 'Content-Type': 'text/javascript; charset=utf-8' }));
  app.get('/app.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8' }));
  app.route('/', publicAuthRoutes(deps));

  const secured = new Hono<Env>();
  secured.use('*', requireLogin(deps));
  secured.route('/', securedAuthRoutes(deps));
  secured.route('/master/keiyaku', keiyakuRoutes(deps));
  secured.route('/master/haigo', haigoRoutes(deps));
  secured.route('/master/bin', binRoutes(deps));
  secured.route('/admin/settei', setteiRoutes(deps));
  secured.route('/shukka/yotei', yoteiRoutes(deps));
  secured.route('/shukka/jisseki', jissekiRoutes(deps));
  secured.route('/shukka/dokaju', dokajuRoutes(deps));
  secured.route('/shukka/jisseki', nonyushoRoutes(deps));
  secured.route('/report', reportRoutes(deps));
  app.route('/', secured);

  app.notFound((c) => c.html(messagePage('ページがありません', '指定されたページはありません。', null), 404));
  // 想定外の失敗は、詳細を画面に出さずサーバーのログに残す
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    console.error(error);
    return c.html(messagePage('エラー', 'エラーが発生しました。しばらくしてからもう一度お試しください。', null), 500);
  });
  return app;
}
