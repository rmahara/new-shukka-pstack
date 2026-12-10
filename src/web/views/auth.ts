import type { SessionUser } from '../../usecase/auth.ts';
import { ROLE_MEI, page } from './layout.ts';
import { html, type Html } from './html.ts';

/** ログインの失敗の文言は 1 つだけ。ID がない、パスワードが違う、ロック中のどれかは分からない */
export const LOGIN_SHIPPAI_MESSAGE = 'ログイン ID またはパスワードが違います。';

export function loginPage(loginId: string, failed: boolean): Html {
  return page({
    title: 'ログイン',
    user: null,
    flash: null,
    body: html`${failed ? html`<div class="errors" role="alert">${LOGIN_SHIPPAI_MESSAGE}</div>` : ''}
<form method="post" action="/login" class="form">
  <div class="row"><label for="f-login_id">ログイン ID</label><input type="text" id="f-login_id" name="login_id" value="${loginId}" maxlength="64" autocomplete="username" autofocus></div>
  <div class="row"><label for="f-password">パスワード</label><input type="password" id="f-password" name="password" maxlength="256" autocomplete="current-password"></div>
  <p class="hint">続けて失敗すると、しばらくログインできなくなります。</p>
  <div class="actions"><button type="submit">ログイン</button></div>
</form>`,
  });
}

type MenuItem = readonly [href: string, name: string, note: string];

const MENU: readonly (readonly [group: string, items: readonly MenuItem[]])[] = [
  ['出荷', [
    ['/shukka/yotei', '出荷予定', '日ごとの予定の登録と修正'],
    ['/shukka/jisseki', '出荷実績', '伝票の登録、納入書の PDF'],
    ['/shukka/dokaju', '動荷重', 'バッチごとの設定値・計量値・表面水率'],
    ['/report/tanniryo', '単位量計量印字記録', '出力条件の指定、プレビュー、PDF'],
  ]],
  ['マスタと設定', [
    ['/master/keiyaku', '契約マスタ', '施工者・現場'],
    ['/master/haigo', '配合情報', '配合と単位量'],
    ['/master/bin', '計量ビンマスタ', '計量するビンの材料と小数桁'],
    ['/admin/settei', '設定', '合否判定基準・差の小数桁'],
  ]],
];

export function menuPage(user: SessionUser, flash: string | null): Html {
  return page({
    title: 'メニュー',
    user,
    flash,
    body: html`<p class="lead">${user.shimei} さん（${ROLE_MEI[user.role]}）</p>
${MENU.map(([group, items]) => html`<section class="menu-group">
  <h2>${group}</h2>
  <ul class="menu">${items.map(([href, name, note]) => html`<li><a href="${href}"><strong>${name}</strong><span>${note}</span></a></li>`)}</ul>
</section>`)}`,
  });
}
