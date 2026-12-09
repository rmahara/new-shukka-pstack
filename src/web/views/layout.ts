import type { Role } from '../../domain/auth-policy.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { html, type Html } from './html.ts';

export const ROLE_MEI: Readonly<Record<Role, string>> = { kanri: '管理者', ippan: '一般' };

type Page = { readonly title: string; readonly user: SessionUser | null; readonly flash: string | null; readonly body: Html };

const NAV = [
  ['/', 'メニュー'],
  ['/shukka/yotei', '出荷予定'],
  ['/shukka/jisseki', '出荷実績'],
  ['/shukka/dokaju', '動荷重'],
  ['/report/tanniryo', '印字記録'],
  ['/master/keiyaku', '契約'],
  ['/master/haigo', '配合'],
  ['/master/bin', 'ビン'],
  ['/admin/settei', '設定'],
] as const;

/** 全画面の枠。ログアウトは POST (CSRF の対象) */
export function page({ title, user, flash, body }: Page): Html {
  return html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - 出荷管理</title>
<link rel="stylesheet" href="/app.css">
<script src="/app.js" defer></script>
</head>
<body>
<header class="bar">
  <strong class="brand">出荷管理</strong>
  ${user === null ? '' : html`<nav>${NAV.map(([href, text]) => html`<a href="${href}">${text}</a>`)}</nav>
  <form method="post" action="/logout" class="logout"><span>${user.shimei}（${ROLE_MEI[user.role]}）</span><button type="submit">ログアウト</button></form>`}
</header>
<main>
<h1>${title}</h1>
${flash === null ? '' : html`<div class="flash" role="status">${flash}</div>`}
${body}
</main>
</body>
</html>`;
}

/** 権限がない、対象がない、などの短い画面 */
export const messagePage = (title: string, message: string, user: SessionUser | null): Html =>
  page({ title, user, flash: null, body: html`<p>${message}</p><p><a href="/">メニューへ戻る</a></p>` });
