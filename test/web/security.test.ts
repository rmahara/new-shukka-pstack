import { beforeEach, describe, expect, it } from 'vitest';
import { cookiesOf, get, IPPAN, loginAs, makeWorld, ORIGIN, post, ADMIN, SECRET, type World } from './helpers.ts';
import { LOGIN_SHIPPAI_MESSAGE } from '../../src/web/views/auth.ts';

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

const count = (table: string): number => (w.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
const keiyakuForm = { keiyaku_cd: 'K001', sekosha_mei: '架空建設', genba_mei: '市民ホール', yuko: 'on' };

describe('未ログインは拒否する (設計書 7.1)', () => {
  it.each(['/', '/master/keiyaku', '/master/haigo', '/master/bin', '/admin/settei', '/master/keiyaku?cd=K001'])('GET %s はログイン画面へ戻す', async (path) => {
    const res = await get(w.app, path);
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/login');
  });

  it('未ログインの POST は何も変えずにログイン画面へ戻す', async () => {
    for (const [path, values] of [
      ['/master/keiyaku', keiyakuForm],
      ['/master/keiyaku/K001', { ...keiyakuForm, version: '1' }],
      ['/master/keiyaku/K001/delete', { version: '1' }],
      ['/master/bin', { bin_no: '1', zairyo_kbn: '1', zairyo_mei: 'x', keiryo_keta: '0', bin_kigo: 'C1' }],
      ['/master/haigo', { haigo_no: 'A1', yobikata: 'x', yoseki_warimashi: '1.015' }],
      ['/admin/settei', { version: '1' }],
      ['/logout', {}],
    ] as const) {
      const res = await post(w.app, path, values);
      expect([path, res.status, res.headers.get('Location')]).toEqual([path, 303, '/login']);
    }
    expect([count('m_keiyaku'), count('m_haigo'), count('m_bin')]).toEqual([0, 0, 3]);
  });

  it('偽のクッキー (署名なし、署名が違う、別の秘密で署名、でたらめ) は受けない', async () => {
    const good = await loginAs(w, ADMIN);
    const value = good.split('=').slice(1).join('=');
    const [token] = decodeURIComponent(value).split('.');
    const forged = [`shukka_session=${token}`, `shukka_session=${value.slice(0, -3)}AAA`, 'shukka_session=abc.def', 'shukka_session='];
    for (const cookie of forged) {
      const res = await get(w.app, '/', cookie);
      expect([cookie, res.status]).toEqual([cookie, 303]);
    }
    expect((await get(w.app, '/', good)).status).toBe(200);
    expect(SECRET.length).toBeGreaterThan(32);
  });

  it('セッションの期限 (12 時間) を過ぎるとログイン画面へ戻す', async () => {
    const cookie = await loginAs(w, ADMIN);
    expect((await get(w.app, '/', cookie)).status).toBe(200);
    w.clock.now = new Date('2026-12-09T21:00:01.000Z');
    expect((await get(w.app, '/', cookie)).status).toBe(303);
  });
});

describe('ログイン', () => {
  it('成功するとメニューへ移り、クッキーは HttpOnly・SameSite=Lax・署名つき。値そのものは DB にない', async () => {
    const res = await post(w.app, '/login', { login_id: ADMIN.loginId, password: ADMIN.password });

    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/');
    const line = res.headers.getSetCookie().find((l) => l.startsWith('shukka_session='));
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(line).toMatch(/Path=\//);
    expect(line).not.toMatch(/Secure/i); // 既定は HTTP の社内 LAN。SHUKKA_COOKIE_SECURE=1 で付く
    const token = decodeURIComponent((line ?? '').split(';')[0]?.split('=').slice(1).join('=') ?? '').split('.')[0] ?? '';
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(JSON.stringify(w.db.prepare('SELECT * FROM t_session').all())).not.toContain(token);
  });

  it('ID がない場合とパスワードが違う場合は、同じ画面・同じ状態を返す (どちらか分からない)', async () => {
    const wrong = await post(w.app, '/login', { login_id: 'admin', password: 'wrong-password-1' });
    const unknown = await post(w.app, '/login', { login_id: 'ghost', password: 'wrong-password-1' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    const [a, b] = [await wrong.text(), await unknown.text()];
    expect(a).toContain(LOGIN_SHIPPAI_MESSAGE);
    expect(a.replace('value="admin"', 'value="ghost"')).toBe(b);
    expect(wrong.headers.getSetCookie()).toEqual([]);
  });

  it('入力した ID は画面に戻すが、パスワードは戻さない。ID は HTML としてエスケープする', async () => {
    const res = await post(w.app, '/login', { login_id: '"><script>alert(1)</script>', password: 'secret-value-xyz' });
    const body = await res.text();
    expect(body).not.toContain('<script>alert(1)');
    expect(body).toContain('&lt;script&gt;');
    expect(body).not.toContain('secret-value-xyz');
  });

  it('5 回失敗すると、正しいパスワードでも 15 分入れない。ロック中も同じ失敗の画面', async () => {
    for (let i = 0; i < 5; i++) expect((await post(w.app, '/login', { login_id: 'admin', password: 'wrong-password-1' })).status).toBe(401);

    const locked = await post(w.app, '/login', { login_id: 'admin', password: ADMIN.password });
    expect(locked.status).toBe(401);
    expect(await locked.text()).toContain(LOGIN_SHIPPAI_MESSAGE);

    w.clock.now = new Date(w.clock.now.getTime() + 15 * 60_000);
    expect((await post(w.app, '/login', { login_id: 'admin', password: ADMIN.password })).status).toBe(303);
  });

  it('ほかの利用者のロックに巻き込まれない', async () => {
    for (let i = 0; i < 5; i++) await post(w.app, '/login', { login_id: 'admin', password: 'wrong-password-1' });
    expect((await post(w.app, '/login', { login_id: IPPAN.loginId, password: IPPAN.password })).status).toBe(303);
  });

  it('ログアウトするとセッションが消え、前のクッキーは使えない', async () => {
    const cookie = await loginAs(w, ADMIN);
    const res = await post(w.app, '/logout', {}, { cookie });

    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/login');
    expect(cookiesOf(res, cookie)).toBe('');
    expect((await get(w.app, '/', cookie)).status).toBe(303);
    expect(count('t_session')).toBe(0);
  });

  it('ログイン済みで /login を開くとメニューへ移る', async () => {
    const cookie = await loginAs(w, ADMIN);
    const res = await get(w.app, '/login', cookie);
    expect([res.status, res.headers.get('Location')]).toEqual([303, '/']);
  });
});

describe('CSRF (設計書 7.1)', () => {
  it('別のサイトの Origin、Origin なしの POST は 403。何も変わらない', async () => {
    const cookie = await loginAs(w, ADMIN);
    for (const origin of ['http://evil.example', 'http://localhost:9999', 'null', null]) {
      const res = await post(w.app, '/master/keiyaku', keiyakuForm, { cookie, origin });
      expect([String(origin), res.status]).toEqual([String(origin), 403]);
    }
    const crossSite = await post(w.app, '/master/keiyaku', keiyakuForm, { cookie, origin: null, headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(crossSite.status).toBe(403);
    expect(count('m_keiyaku')).toBe(0);
  });

  it('同じ出どころなら受ける (Origin、または Sec-Fetch-Site: same-origin)', async () => {
    const cookie = await loginAs(w, ADMIN);
    expect((await post(w.app, '/master/keiyaku', keiyakuForm, { cookie, origin: ORIGIN })).status).toBe(303);
    const sameSite = await post(w.app, '/master/keiyaku', { ...keiyakuForm, keiyaku_cd: 'K002' }, { cookie, origin: null, headers: { 'Sec-Fetch-Site': 'same-origin' } });
    expect(sameSite.status).toBe(303);
    expect(count('m_keiyaku')).toBe(2);
  });

  it('ログインとログアウトも、別のサイトからの POST は受けない', async () => {
    const cookie = await loginAs(w, ADMIN);
    expect((await post(w.app, '/login', { login_id: ADMIN.loginId, password: ADMIN.password }, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(w.app, '/logout', {}, { cookie, origin: 'http://evil.example' })).status).toBe(403);
    expect(count('t_session')).toBe(1);
  });

  it('更新と削除の POST も同じ', async () => {
    const cookie = await loginAs(w, ADMIN);
    await post(w.app, '/master/keiyaku', keiyakuForm, { cookie });
    expect((await post(w.app, '/master/keiyaku/K001', { ...keiyakuForm, sekosha_mei: '書き換え', version: '1' }, { cookie, origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(w.app, '/master/keiyaku/K001/delete', { version: '1' }, { cookie, origin: 'http://evil.example' })).status).toBe(403);
    expect((w.db.prepare('SELECT sekosha_mei FROM m_keiyaku').get() as { sekosha_mei: string }).sekosha_mei).toBe('架空建設');
  });
});

describe('権限 (設計書 7.2)', () => {
  it('一般は G13 を見られるが、入力欄はなく、登録・更新・削除は 403 で何も変わらない', async () => {
    const cookie = await loginAs(w, IPPAN);
    const page = await (await get(w.app, '/master/bin', cookie)).text();
    expect(page).toContain('見るだけです');
    expect(page).not.toContain('name="bin_kigo"');

    expect((await post(w.app, '/master/bin', { bin_no: '1', zairyo_kbn: '1', zairyo_mei: 'セメント', keiryo_keta: '0', shiyo: 'on', bin_kigo: 'C1' }, { cookie })).status).toBe(403);
    expect((await post(w.app, '/master/bin/4', { bin_no: '4', zairyo_kbn: '4', zairyo_mei: '改ざん', keiryo_keta: '0', bin_kigo: 'S1', version: '1' }, { cookie })).status).toBe(403);
    expect((await post(w.app, '/master/bin/4/delete', { version: '1' }, { cookie })).status).toBe(403);
    expect(w.db.prepare('SELECT bin_no, zairyo_mei FROM m_bin ORDER BY bin_no').all()).toEqual([
      { bin_no: 4, zairyo_mei: '陸砂' }, { bin_no: 5, zairyo_mei: '砕砂' }, { bin_no: 6, zairyo_mei: '海砂' },
    ]);
  });

  it('一般は G14 (設定) を見るだけ。保存は 403 で、値は変わらない (利用者の決定)', async () => {
    const cookie = await loginAs(w, IPPAN);
    const view = await get(w.app, '/admin/settei', cookie);
    expect(view.status).toBe(200);
    const page = await view.text();
    expect(page).toContain('<fieldset disabled>');
    expect(page).not.toContain('>保存<');

    const res = await post(w.app, '/admin/settei', { version: '1', kaisha_mei: '', kojo_mei: '', hantei_kijun_1: '9', hantei_kijun_2: '9', hantei_kijun_3: '9', hantei_kijun_4: '9', hantei_kijun_5: '9', hantei_kijun_6: '9', sa_keta: '2' }, { cookie });
    expect(res.status).toBe(403);
    expect(w.db.prepare('SELECT hantei_kijun_1, sa_keta, version FROM m_settei').get()).toEqual({ hantei_kijun_1: '1', sa_keta: 0, version: 1 });
  });

  it('一般も契約と配合は編集できる (設計書 7.2)', async () => {
    const cookie = await loginAs(w, IPPAN);
    expect((await post(w.app, '/master/keiyaku', keiyakuForm, { cookie })).status).toBe(303);
    expect((await post(w.app, '/master/haigo', { haigo_no: 'A1', yobikata: '普通', yoseki_warimashi: '1.015' }, { cookie })).status).toBe(303);
  });

  it('管理者はビンと設定を編集できる', async () => {
    const cookie = await loginAs(w, ADMIN);
    expect((await post(w.app, '/master/bin', { bin_no: '1', zairyo_kbn: '1', zairyo_mei: 'セメント', keiryo_keta: '0', shiyo: 'on', bin_kigo: 'c1' }, { cookie })).status).toBe(303);
  });
});

describe('応答の守り', () => {
  it('CSP、X-Content-Type-Options、no-store を付ける。外のスクリプトを許さない', async () => {
    const res = await get(w.app, '/login');
    expect(res.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).not.toMatch(/<script(?![^>]*src=)/);
  });

  it('大きすぎる本文は 413 で、何も保存しない', async () => {
    const cookie = await loginAs(w, ADMIN);
    const res = await post(w.app, '/master/keiyaku', { ...keiyakuForm, biko: 'a'.repeat(100_000) }, { cookie });
    expect(res.status).toBe(413);
    expect(count('m_keiyaku')).toBe(0);
  });

  it('存在しない URL は 404。内部のエラーは詳細を出さない', async () => {
    expect((await get(w.app, '/nothing')).status).toBe(303); // 未ログインはまずログインへ
    const cookie = await loginAs(w, ADMIN);
    expect((await get(w.app, '/nothing', cookie)).status).toBe(404);
  });
});
