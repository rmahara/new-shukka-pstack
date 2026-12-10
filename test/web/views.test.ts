// 見た目に関わる共通部品の、画面に出る振る舞い (現在地の強調、競合の差分、空の一覧、状態の札)。色や配置そのものは確かめない。
import { describe, expect, it } from 'vitest';
import { emptyState, staleBlock } from '../../src/web/views/form.ts';
import { html } from '../../src/web/views/html.ts';
import { messagePage, page } from '../../src/web/views/layout.ts';
import { emptyRow, shiyoBadge, yukoBadge } from '../../src/web/views/table.ts';

const user = { userId: 1, loginId: 'admin', shimei: '管理 太郎', role: 'kanri' } as const;
const render = (title: string, signedIn = true): string => String(page({ title, user: signedIn ? user : null, flash: null, body: html`` }));
const currentLinks = (out: string): string[] => [...out.matchAll(/<a href="([^"]+)" aria-current="page">/g)].map((m) => m[1] ?? '');

describe('ナビゲーションの現在地', () => {
  it.each([
    ['メニュー', '/'],
    ['出荷予定', '/shukka/yotei'],
    ['出荷実績', '/shukka/jisseki'],
    ['納入書 プレビュー', '/shukka/jisseki'],
    ['動荷重（表面水含む）', '/shukka/dokaju'],
    ['単位量計量印字記録 出力条件', '/report/tanniryo'],
    ['契約マスタ', '/master/keiyaku'],
    ['配合情報', '/master/haigo'],
    ['計量ビンマスタ', '/master/bin'],
    ['設定', '/admin/settei'],
  ])('題が「%s」の画面では、%s の 1 つだけを現在地にする', (title, href) => {
    expect(currentLinks(render(title))).toEqual([href]);
  });

  it('どの項目でもない画面 (エラーなど) では、現在地を出さない', () => {
    expect(currentLinks(render('エラー'))).toEqual([]);
  });

  it('ログイン前の画面にはナビゲーションとログアウトを出さず、中央の 1 枚の枠にする', () => {
    const out = render('ログイン', false);
    expect(out).toContain('<body class="guest">');
    expect(out).not.toContain('<nav');
    expect(out).not.toContain('/logout');
  });

  it('ログイン中は利用者名と権限を出す', () => {
    expect(render('メニュー')).toContain('<span class="user-name">管理 太郎</span><span class="badge badge-role">管理者</span>');
  });

  it('短い画面 (権限がない、など) は、本文を枠に入れてメニューへの戻りを出す', () => {
    const out = String(messagePage('権限がありません', 'この操作をする権限がありません。', user));
    expect(out).toContain('<div class="panel"><p>この操作をする権限がありません。</p><p><a href="/">メニューへ戻る</a></p></div>');
  });
});

describe('409 の競合の表示 (staleBlock)', () => {
  const labels = [['sekosha_mei', '施工者名'], ['genba_mei', '現場名']] as const;
  const state = { ...emptyState({ sekosha_mei: '最新の施工者', genba_mei: '同じ現場' }), submitted: { sekosha_mei: '送った施工者', genba_mei: '同じ現場' } };

  it('送った値と最新の値が違う項目だけ、最新の値を添える。同じ項目は送った値だけ', () => {
    const out = String(staleBlock(state, labels));
    expect(out).toContain('<div class="differs"><dt>施工者名</dt><dd>送った施工者</dd><dd class="latest">最新の施工者</dd></div>');
    expect(out).toContain('<div class="same"><dt>現場名</dt><dd>同じ現場</dd></div>');
  });

  it('競合でないとき (送った値がない) は何も出さない', () => {
    expect(String(staleBlock(emptyState({}), labels))).toBe('');
  });
});

describe('一覧の部品', () => {
  it('行がないときの 1 行は、表の列をまたいで理由を示す', () => {
    expect(String(emptyRow(9, 'まだ登録されていません。'))).toBe('<tr class="empty-row"><td colspan="9">まだ登録されていません。</td></tr>');
  });

  it('状態の札は、色に頼らず文字で有効/無効、使用/未使用を示す', () => {
    expect(String(yukoBadge(true))).toContain('有効');
    expect(String(yukoBadge(false))).toContain('無効');
    expect(String(shiyoBadge(true))).toContain('>使用<');
    expect(String(shiyoBadge(false))).toContain('>未使用<');
  });
});
