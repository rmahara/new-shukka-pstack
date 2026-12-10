// 表示テーマの切り替え (システム / ライト / ダーク) の、HTTP レベルの確かめ。動きそのものは test/browser/theme.browser.ts。
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, get, loginAs, makeWorld, type World } from './helpers.ts';

let w: World;
beforeEach(async () => {
  w = await makeWorld();
});

const CHOICES = ['system', 'light', 'dark'];
const choicesIn = (body: string): string[] => [...body.matchAll(/data-theme-choice="(\w+)"/g)].map((m) => m[1] ?? '');

describe('表示テーマの切り替え (HTTP)', () => {
  it('ログイン前の画面にも、ログイン後の画面にも、3 択の切り替えが出る', async () => {
    const login = await (await get(w.app, '/login')).text();
    expect(choicesIn(login)).toEqual(CHOICES);
    expect(login).toContain('role="group" aria-label="表示テーマ"');
    const cookie = await loginAs(w, ADMIN);
    const menu = await (await get(w.app, '/', cookie)).text();
    expect(choicesIn(menu)).toEqual(CHOICES);
    expect(choicesIn(await (await get(w.app, '/no-such-page', cookie)).text())).toEqual(CHOICES);
  });

  it('theme.js は <head> に、defer なしの外部スクリプトで、描画前に読み込む。meta color-scheme もある', async () => {
    const html = await (await get(w.app, '/login')).text();
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
    expect(head).toContain('<script src="/theme.js"></script>');
    expect(head).toContain('<meta name="color-scheme" content="light dark">');
    expect(head.indexOf('/theme.js')).toBeLessThan(head.indexOf('/app.js'));
  });

  it('theme.js を配る。サーバーにも Cookie にも送らない', async () => {
    const res = await get(w.app, '/theme.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/javascript');
    expect(res.headers.get('Set-Cookie')).toBeNull();
    const js = await res.text();
    expect(js).toContain('localStorage');
    expect(js).not.toMatch(/document\.cookie|fetch\(|XMLHttpRequest|sendBeacon/);
  });

  it('CSP は script-src 自分の出どころだけのまま。インラインのスクリプトも on* 属性もない', async () => {
    const cookie = await loginAs(w, ADMIN);
    for (const [path, who] of [['/login', undefined], ['/no-such-page', cookie], ['/', cookie]] as const) {
      const res = await get(w.app, path, who);
      const csp = res.headers.get('Content-Security-Policy') ?? '';
      expect(csp).toMatch(/(^|; )script-src 'self'(;|$)/);
      expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
      const body = await res.text();
      expect(body).toContain('<script src="/theme.js">');
      expect(body).not.toMatch(/<script(?![^>]*src=)/);
      expect(body).not.toMatch(/\son[a-z]+=/);
    }
  });

  it('CSS は [data-theme] で明示し、属性なしは OS の設定に従う。外部の資源は使わない', async () => {
    const css = await (await get(w.app, '/app.css')).text();
    expect(css).toContain('color-scheme: light dark;');
    expect(css).toContain(':root[data-theme="light"] { color-scheme: light; }');
    expect(css).toContain(':root[data-theme="dark"] { color-scheme: dark; }');
    expect(css).not.toMatch(/url\(|@import|https?:\/\//);
  });
});
