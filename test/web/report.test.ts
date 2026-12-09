import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, get, IPPAN, loginAs, makeWorld, type World } from './helpers.ts';
import { seedSample } from '../usecase/report-seed.ts';
import { extractPdfText } from '../pdf/pdf-text.ts';

let w: World;
let cookie: string;
beforeEach(async () => {
  w = await makeWorld();
  seedSample(w.db);
  cookie = await loginAs(w, ADMIN);
});

const BASE_QUERY = {
  bi_from: '2026-12-01', bi_to: '2026-12-01', no_from: '', no_to: '', kijun_inji: 'on',
  hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '0',
};
const query = (o: Record<string, string> = {}): string => new URLSearchParams({ ...BASE_QUERY, ...o }).toString();
const PREVIEW = (o?: Record<string, string>): string => `/report/tanniryo/preview?${query(o)}`;
const PDF = (o?: Record<string, string>): string => `/report/tanniryo.pdf?${query(o)}`;
const NONYUSHO = '/shukka/jisseki/2026-12-01/001-01-01/nonyusho';

const bytesOf = async (res: Response): Promise<Uint8Array> => new Uint8Array(await res.arrayBuffer());
const pdfText = async (res: Response) => extractPdfText(await bytesOf(res));
const settei = (): unknown => w.db.prepare('SELECT * FROM m_settei').get();

describe('帳票: ログインが要る', () => {
  it.each([
    ['G31', '/report/tanniryo'],
    ['G32', PREVIEW()],
    ['単位量計量印字記録の PDF', PDF()],
    ['G33', NONYUSHO],
    ['納入書の PDF', `${NONYUSHO}.pdf`],
  ])('未ログインで %s を開くと、ログイン画面へ戻される', async (_name, url) => {
    const res = await get(w.app, url);
    expect([res.status, res.headers.get('location')]).toEqual([303, '/login']);
  });

  it('一般の利用者も出力できる (帳票の出力は全員。設計書 7.2)', async () => {
    const ippan = await loginAs(w, IPPAN);
    expect((await get(w.app, '/report/tanniryo', ippan)).status).toBe(200);
    expect((await get(w.app, PDF(), ippan)).status).toBe(200);
    expect((await get(w.app, `${NONYUSHO}.pdf`, ippan)).status).toBe(200);
  });
});

describe('G31 出力条件', () => {
  it('初期値は、設定の基準と差の桁、実績がある最新の日〜同じ日。印字するにチェック', async () => {
    w.db.prepare("UPDATE m_settei SET hantei_kijun_2 = '2.5', sa_keta = 1").run();
    const html = await (await get(w.app, '/report/tanniryo', cookie)).text();
    expect(html).toContain('name="bi_from" value="2026-12-01"');
    expect(html).toContain('name="bi_to" value="2026-12-01"');
    expect(html).toContain('name="hantei_kijun_2" value="2.5"');
    expect(html).toContain('<option value="1" selected>1</option>');
    expect(html).toMatch(/name="kijun_inji" value="on" checked/);
  });

  it('動荷重の画面からのリンクのクエリー (1 伝票だけ) は、その欄だけを初期値にする', async () => {
    const html = await (await get(w.app, '/report/tanniryo?bi_from=2026-12-01&bi_to=2026-12-01&no_from=001-01-01&no_to=001-01-01', cookie)).text();
    expect(html).toContain('name="no_from" value="001-01-01"');
    expect(html).toContain('name="hantei_kijun_1" value="1"');
  });

  it('入力の誤りは欄に戻して再表示する (422)。送った値も戻る', async () => {
    const res = await get(w.app, PREVIEW({ bi_from: '2026-12-05', no_from: '1' }), cookie);
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain('出荷No は 001、001-01、001-01-02 の形');
    expect(html).toContain('name="bi_from" value="2026-12-05"');
    // 欄の形が正しければ、開始と終了の前後を調べる
    const range = await get(w.app, PREVIEW({ bi_from: '2026-12-05' }), cookie);
    expect(range.status).toBe(422);
    expect(await range.text()).toContain('出荷日の開始が終了より後になっています。');
  });

  it('入力の値は HTML としてエスケープして戻す', async () => {
    const res = await get(w.app, PREVIEW({ no_from: '"><script>alert(1)</script>' }), cookie);
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('条件に合う伝票がなければ、メッセージを出して条件の画面に留まる', async () => {
    const res = await get(w.app, PREVIEW({ bi_from: '2026-11-01', bi_to: '2026-11-30' }), cookie);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('条件に合う出荷実績がありません。');
    expect(html).toContain('name="bi_from" value="2026-11-01"');
    expect((await get(w.app, PDF({ bi_from: '2026-11-01', bi_to: '2026-11-30' }), cookie)).status).toBe(404);
  });
});

describe('G32 プレビュー', () => {
  it('件数と、同じ条件の PDF を iframe で埋め込む。条件を変えるリンクつき', async () => {
    const res = await get(w.app, PREVIEW(), cookie);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('1 件の伝票を出力します。');
    expect(html).toContain(`<iframe class="pdf-frame" src="/report/tanniryo.pdf?${query().replaceAll('&', '&amp;')}"`);
    expect(html).toContain(`href="/report/tanniryo?${query().replaceAll('&', '&amp;')}"`);
    expect(html).not.toContain('帳票に出していません');
  });

  it('帳票に出さないビンがある伝票では、PDF の上に警告の一覧を出す (03 §1.4)', async () => {
    w.db.prepare('UPDATE m_bin SET shiyo = 0 WHERE bin_no = 6').run();
    const html = await (await get(w.app, PREVIEW(), cookie)).text();
    expect(html).toContain('動荷重に値があるのに帳票に出していないビンがあります。');
    expect(html).toContain('2026-12-01 出荷No 001-01 の伝票No 1: ビン 6（細骨材）は計量ビンマスタで未使用のため、帳票に出していません。');
  });

  it('プレビューで基準と差の桁を変えても、設定 (m_settei) は変わらない', async () => {
    const before = settei();
    const res = await get(w.app, PREVIEW({ hantei_kijun_3: '0', sa_keta: '2', kijun_inji: '' }), cookie);
    expect(res.status).toBe(200);
    await get(w.app, PDF({ hantei_kijun_3: '0', sa_keta: '2' }), cookie);
    expect(settei()).toEqual(before);
  });
});

describe('単位量計量印字記録の PDF', () => {
  it('application/pdf で、%PDF で始まり、1 ページ。見えるのは画面の中 (inline)、保存の名前は日付つき', async () => {
    const res = await get(w.app, PDF(), cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="report\.pdf"; filename\*=UTF-8''/);
    expect(decodeURIComponent((res.headers.get('content-disposition') ?? '').split("UTF-8''")[1] ?? '')).toBe('単位量計量印字記録_2026-12-01.pdf');
    const bytes = await bytesOf(res);
    expect(Buffer.from(bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
  });

  it('PDF から、ヘッダー・値・合否・会社名・計算式を取り出せる', async () => {
    w.db.prepare("UPDATE m_settei SET kaisha_mei = '架空生コン株式会社'").run();
    const { pageCount, pages } = await pdfText(await get(w.app, PDF(), cookie));
    expect(pageCount).toBe(1); // バッチ 2 つ: 表も計算式の説明も 1 ページに入る
    const all = pages.join('\n');
    for (const s of ['単位量計量印字記録', '架空生コン株式会社', 'A04163', '302.4', '136.72', '868.3', '±3%', '合格', 'kg/m3', '合否判定基準', '計算式']) expect(all, s).toContain(s);
  });

  it('基準を印字しないにすると、合否判定基準の行がない。判定そのものはする', async () => {
    const text = (await pdfText(await get(w.app, PDF({ kijun_inji: '' }), cookie))).pages.join('\n');
    expect(text).not.toContain('合否判定基準');
    expect(text).toContain('合否判定');
    expect(text).not.toContain('±3%');
  });

  it('画面で変えた基準が判定に使われる (水の基準 0 なら、水は不合格)', async () => {
    const ok = (await pdfText(await get(w.app, PDF(), cookie))).pages.join('\n');
    expect(ok).not.toContain('不合格');
    const ng = (await pdfText(await get(w.app, PDF({ hantei_kijun_3: '0' }), cookie))).pages.join('\n');
    expect(ng).toContain('不合格');
  });

  it('条件の誤りの PDF は、HTML のメッセージ (422)。PDF ではない', async () => {
    const res = await get(w.app, PDF({ bi_from: 'abc' }), cookie);
    expect(res.status).toBe(422);
    expect(res.headers.get('content-type')).toContain('text/html');
  });

  it('PDF の応答は iframe で表示できる CSP (object-src なし)、HTML の画面は object-src none のまま', async () => {
    const pdf = await get(w.app, PDF(), cookie);
    expect(pdf.headers.get('content-security-policy')).not.toContain('object-src');
    expect(pdf.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    expect(pdf.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(pdf.headers.get('x-content-type-options')).toBe('nosniff');
    const page = await get(w.app, PREVIEW(), cookie);
    expect(page.headers.get('content-security-policy')).toContain("object-src 'none'");
  });
});

describe('G33 納入書', () => {
  it('プレビューは PDF を iframe で埋め込む。「PDF を保存」と出荷実績へ戻るリンク', async () => {
    const res = await get(w.app, NONYUSHO, cookie);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`<iframe class="pdf-frame pdf-frame-nonyusho" src="${NONYUSHO}.pdf"`);
    expect(html).toContain(`href="${NONYUSHO}.pdf?save=1"`);
    expect(html).toContain('href="/shukka/jisseki?bi=2026-12-01&amp;denpyo=001-01-01"');
  });

  it('PDF は application/pdf の A5 横 1 ページ。宛先の殿、m³、配合表の値、備考を取り出せる', async () => {
    const res = await get(w.app, `${NONYUSHO}.pdf`, cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toMatch(/^inline;/);
    const { pageCount, pages } = await pdfText(res);
    expect(pageCount).toBe(1);
    const all = pages[0] ?? '';
    for (const s of ['レディーミクストコンクリート納入書', '架空建設 殿', '3.75 m³', '配合表(kg/m³)', '172.0', '57.0', '47.0', '配合の種別: 標準配合', '基礎']) expect(all, s).toContain(s);
  });

  it('「PDF を保存」(?save=1) は attachment で、ファイル名は旧と同じ 納入書_{出荷日}_{出荷No-枝番}_{伝票No}.pdf (03 §2.1)', async () => {
    const res = await get(w.app, `${NONYUSHO}.pdf?save=1`, cookie);
    const disposition = res.headers.get('content-disposition') ?? '';
    expect(disposition).toMatch(/^attachment;/);
    expect(decodeURIComponent(disposition.split("UTF-8''")[1] ?? '')).toBe('納入書_2026-12-01_001-01_1.pdf');
  });

  it('ない伝票、読めない URL は 404', async () => {
    for (const url of ['/shukka/jisseki/2026-12-01/009-01-01/nonyusho', '/shukka/jisseki/2026-12-01/xyz/nonyusho.pdf', '/shukka/jisseki/2026-13-01/001-01-01/nonyusho']) {
      expect((await get(w.app, url, cookie)).status, url).toBe(404);
    }
  });
});

describe('導線 (設計書 6.2)', () => {
  it('動荷重の画面の「この伝票の印字記録」から、その伝票だけの出力条件へ', async () => {
    const html = await (await get(w.app, '/shukka/dokaju?bi=2026-12-01&denpyo=001-01-01', cookie)).text();
    expect(html).toContain('この伝票の印字記録');
    expect(html).toContain('href="/report/tanniryo?bi_from=2026-12-01&amp;bi_to=2026-12-01&amp;no_from=001-01-01&amp;no_to=001-01-01"');
    const batch = await (await get(w.app, '/shukka/dokaju?bi=2026-12-01&batch=001-01-01-01', cookie)).text();
    expect(batch).toContain('この伝票の印字記録');
  });

  it('メニューとナビに印字記録、出荷実績の一覧に納入書へのリンク', async () => {
    expect(await (await get(w.app, '/', cookie)).text()).toContain('href="/report/tanniryo"');
    const list = await (await get(w.app, '/shukka/jisseki?bi=2026-12-01', cookie)).text();
    expect(list).toContain(`href="${NONYUSHO}"`);
  });
});
