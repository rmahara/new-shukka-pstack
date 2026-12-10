import type { Role } from '../../domain/auth-policy.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { html, type Html } from './html.ts';

export const ROLE_MEI: Readonly<Record<Role, string>> = { kanri: '管理者', ippan: '一般' };

type Page = { readonly title: string; readonly user: SessionUser | null; readonly flash: string | null; readonly body: Html };

type NavItem = { readonly href: string; readonly text: string; /** この題で始まる画面は、この項目の中にいる (現在地の強調に使う) */ readonly titles: readonly string[] };

/** 上部のナビゲーション。グループごとに区切る */
const NAV: readonly (readonly NavItem[])[] = [
  [{ href: '/', text: 'メニュー', titles: ['メニュー'] }],
  [
    { href: '/shukka/yotei', text: '出荷予定', titles: ['出荷予定'] },
    { href: '/shukka/jisseki', text: '出荷実績', titles: ['出荷実績', '納入書'] },
    { href: '/shukka/dokaju', text: '動荷重', titles: ['動荷重'] },
    { href: '/report/tanniryo', text: '印字記録', titles: ['単位量計量印字記録'] },
  ],
  [
    { href: '/master/keiyaku', text: '契約', titles: ['契約'] },
    { href: '/master/haigo', text: '配合', titles: ['配合'] },
    { href: '/master/bin', text: 'ビン', titles: ['計量ビン'] },
    { href: '/admin/settei', text: '設定', titles: ['設定'] },
  ],
];

const isCurrent = (item: NavItem, title: string): boolean => item.titles.some((t) => title.startsWith(t));

const navLink = (item: NavItem, title: string): Html =>
  html`<a href="${item.href}"${isCurrent(item, title) ? html` aria-current="page"` : ''}>${item.text}</a>`;

const THEME_CHOICES: readonly (readonly [mode: string, text: string, tip: string])[] = [
  ['system', 'システム', 'OS の設定に合わせる'],
  ['light', 'ライト', '明るい配色に固定する'],
  ['dark', 'ダーク', '暗い配色に固定する'],
];

/** 表示テーマの切り替え。選んだものは aria-pressed で示す (最初の状態は theme.js が入れる) */
const themeSwitch = html`<div class="theme-switch" role="group" aria-label="表示テーマ">${THEME_CHOICES.map(([mode, text, tip]) => html`<button type="button" data-theme-choice="${mode}" aria-pressed="false" title="${tip}">${text}</button>`)}</div>`;

/** 全画面の枠。ログアウトは POST (CSRF の対象) */
export function page({ title, user, flash, body }: Page): Html {
  return html`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - 出荷管理</title>
<meta name="color-scheme" content="light dark">
<link rel="stylesheet" href="/app.css">
<script src="/theme.js"></script>
<script src="/app.js" defer></script>
</head>
<body${user === null ? html` class="guest"` : ''}>
<header class="bar">
  <strong class="brand">出荷管理</strong>
  ${user === null ? themeSwitch : html`<nav aria-label="メインメニュー">${NAV.map((group) => html`<span class="nav-group">${group.map((item) => navLink(item, title))}</span>`)}</nav>
  ${themeSwitch}
  <form method="post" action="/logout" class="logout"><span class="user"><span class="user-name">${user.shimei}</span><span class="badge badge-role">${ROLE_MEI[user.role]}</span></span><button type="submit">ログアウト</button></form>`}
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
  page({ title, user, flash: null, body: html`<div class="panel"><p>${message}</p><p><a href="/">メニューへ戻る</a></p></div>` });
