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

export function menuPage(user: SessionUser, flash: string | null): Html {
  return page({
    title: 'メニュー',
    user,
    flash,
    body: html`<p>${user.shimei} さん（${ROLE_MEI[user.role]}）</p>
<ul class="menu">
  <li><a href="/shukka/yotei">出荷予定</a></li>
  <li><a href="/shukka/jisseki">出荷実績</a></li>
  <li><a href="/report/tanniryo">単位量計量印字記録</a></li>
  <li><a href="/master/keiyaku">契約マスタ</a></li>
  <li><a href="/master/haigo">配合情報</a></li>
  <li><a href="/master/bin">計量ビンマスタ</a></li>
  <li><a href="/admin/settei">設定（合否判定基準・差の小数桁）</a></li>
</ul>`,
  });
}
