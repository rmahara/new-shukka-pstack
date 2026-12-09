import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, cookiesOf, get, inputValue, IPPAN, loginAs, makeWorld, post, type World } from './helpers.ts';
import { jisseki, seedMasters, yotei } from '../usecase/helpers.ts';
import { createYotei } from '../../src/usecase/yotei.ts';
import { createJisseki } from '../../src/usecase/jisseki.ts';
import { parseShukkaBi, type ShukkaBi } from '../../src/domain/primitives.ts';
import { parseYoteiKey } from '../../src/domain/shukka-key.ts';

let w: World;
let cookie: string;
beforeEach(async () => {
  w = await makeWorld();
  seedMasters(w.db);
  cookie = await loginAs(w, ADMIN);
});

const text = async (res: Response): Promise<string> => res.text();
const rows = (sql: string): unknown[] => w.db.prepare(sql).all();
const URL_Y = '/shukka/yotei';
const NEW = { shukka_bi: '2026-12-01', keiyaku_cd: 'k001', haigo_no: 'a04163', yotei_suryo: '10.5', kaishi_jikoku: '08:30', biko: '' };
const DAY = parseShukkaBi('2026-12-01') as ShukkaBi;
const firstKey = () => {
  const k = parseYoteiKey(DAY, '001-01');
  if (k === null) throw new Error('キー');
  return k;
};

describe('G21 出荷予定: ログインと権限と CSRF', () => {
  it('未ログインは画面も登録もログイン画面へ戻され、何も書かれない', async () => {
    const res = await get(w.app, URL_Y);
    expect([res.status, res.headers.get('location')]).toEqual([303, '/login']);
    const posted = await post(w.app, URL_Y, NEW);
    expect([posted.status, posted.headers.get('location')]).toEqual([303, '/login']);
    expect(rows('SELECT * FROM t_yotei')).toEqual([]);
  });

  it('一般の利用者も、予定の登録・更新・削除ができる (設計書 7.2)', async () => {
    const ippan = await loginAs(w, IPPAN);
    expect((await post(w.app, URL_Y, NEW, { cookie: ippan })).status).toBe(303);
    expect((await post(w.app, `${URL_Y}/2026-12-01/001-01`, { yotei_suryo: '3', kaishi_jikoku: '09:00', biko: '', version: '1' }, { cookie: ippan })).status).toBe(303);
    expect((await post(w.app, `${URL_Y}/2026-12-01/001-01/delete`, { version: '2' }, { cookie: ippan })).status).toBe(303);
    expect(rows('SELECT * FROM t_yotei')).toEqual([]);
  });

  it('別の出どころ (Origin) からの POST は 403 で、何も書かれない', async () => {
    const res = await post(w.app, URL_Y, NEW, { cookie, origin: 'http://evil.example' });
    expect(res.status).toBe(403);
    const noOrigin = await post(w.app, URL_Y, NEW, { cookie, origin: null });
    expect(noOrigin.status).toBe(403);
    expect(rows('SELECT * FROM t_yotei')).toEqual([]);
  });
});

describe('G21 出荷予定: 登録と画面', () => {
  it('R-Y10 登録すると、更新の状態の URL へ 303。完了の文は 1 回だけ出て、振った番号を知らせる', async () => {
    const res = await post(w.app, URL_Y, NEW, { cookie });
    expect([res.status, res.headers.get('location')]).toEqual([303, '/shukka/yotei?bi=2026-12-01&yotei=001-01']);
    expect(rows('SELECT shukka_no, edaban, haigo_no, yotei_suryo FROM t_yotei')).toEqual([{ shukka_no: 1, edaban: 1, haigo_no: 'A04163', yotei_suryo: '10.5' }]);

    const withFlash = cookiesOf(res, cookie);
    const afterRes = await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=001-01', withFlash);
    expect(await text(afterRes)).toContain('登録しました（出荷日 2026-12-01　出荷No 001-01）。');
    const again = await text(await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=001-01', cookiesOf(afterRes, withFlash)));
    expect(again).not.toContain('登録しました');
  });

  it('更新の状態 (URL に yotei) は version を隠し項目に持ち、出荷日・契約・配合は読み取り専用。数量は小数 2 桁で出す', async () => {
    createYotei(w.db, yotei());
    const page = await text(await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=001-01', cookie));
    expect(inputValue(page, 'version')).toBe('1');
    expect(inputValue(page, 'yotei_suryo')).toBe('10.00');
    for (const name of ['shukka_bi', 'keiyaku_cd', 'haigo_no']) expect(page).toMatch(new RegExp(`<input[^>]*name="${name}"[^>]*readonly`));
    expect(page).toContain('action="/shukka/yotei/2026-12-01/001-01"');
  });

  it('新しい予定の状態 (URL に yotei なし) は空の入力欄で、出荷日は表示している日。version を持たない。無効の契約・配合は選択肢に出さない', async () => {
    const page = await text(await get(w.app, '/shukka/yotei?bi=2026-12-05', cookie));
    expect(inputValue(page, 'shukka_bi')).toBe('2026-12-05');
    expect(inputValue(page, 'version')).toBeNull();
    expect(page).toContain('<option value="K001"');
    expect(page).not.toContain('K009');
    expect(page).not.toContain('Z00009');
  });

  it('出荷日の初期値は、今日 (日本時間) の予定があれば今日、なければ予定がある最新の日、予定が 1 件もなければ今日', async () => {
    expect(inputValue(await text(await get(w.app, URL_Y, cookie)), 'bi')).toBe('2026-12-09'); // 時計は UTC 09:00 = 日本時間 18:00
    createYotei(w.db, yotei({ shukka_bi: '2026-12-03' }));
    createYotei(w.db, yotei({ shukka_bi: '2026-12-01' }));
    expect(inputValue(await text(await get(w.app, URL_Y, cookie)), 'bi')).toBe('2026-12-03');
    createYotei(w.db, yotei({ shukka_bi: '2026-12-09' }));
    createYotei(w.db, yotei({ shukka_bi: '2026-12-10' }));
    expect(inputValue(await text(await get(w.app, URL_Y, cookie)), 'bi')).toBe('2026-12-09');
    w.clock.now = new Date('2026-12-09T15:30:00.000Z'); // 日本時間ではもう 12-10
    expect(inputValue(await text(await get(w.app, URL_Y, cookie)), 'bi')).toBe('2026-12-10');
  });

  it('一覧は選んだ日の予定だけ。行から更新と「実績へ」の画面に進める', async () => {
    createYotei(w.db, yotei());
    createYotei(w.db, yotei({ shukka_bi: '2026-12-02', keiyaku_cd: 'K002' }));
    const page = await text(await get(w.app, '/shukka/yotei?bi=2026-12-01', cookie));
    expect(page).toContain('<td>市民ホール新築</td>');
    expect(page).not.toContain('<td>駅前ビル</td>'); // 選択肢 (datalist) には出るが、一覧の行には出ない
    expect(page).toContain('href="/shukka/yotei?bi=2026-12-01&amp;yotei=001-01"');
    expect(page).toContain('href="/shukka/jisseki?bi=2026-12-01&amp;yotei=001-01"');
  });

  it('不正な出荷日の指定は 422 で誤りを出し、初期の日の一覧を出す。存在しない予定の指定は 404', async () => {
    const bad = await get(w.app, '/shukka/yotei?bi=2026-02-30', cookie);
    expect(bad.status).toBe(422);
    expect(await text(bad)).toContain('出荷日は yyyy-MM-dd');
    expect((await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=009-01', cookie)).status).toBe(404);
    expect((await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=x', cookie)).status).toBe(404);
  });
});

describe('G21 出荷予定: 入力の誤りの戻し表示 (設計書 6.3)', () => {
  it('形の誤りはまとめて 422。入力した値は残る。何も書かれない', async () => {
    const res = await post(w.app, URL_Y, { ...NEW, yotei_suryo: '0', kaishi_jikoku: '8:30', biko: 'メモ', keiyaku_cd: 'k 001' }, { cookie });
    const page = await text(res);
    expect(res.status).toBe(422);
    for (const m of ['契約コードは半角英数字とハイフン', '予定数量は整数 3 桁・小数 2 桁以内で、0 より大きい数値', '開始時刻は HH:mm']) expect(page).toContain(m);
    expect(inputValue(page, 'biko')).toBe('メモ');
    expect(inputValue(page, 'kaishi_jikoku')).toBe('8:30');
    expect(rows('SELECT * FROM t_shukka')).toEqual([]);
  });

  it('R-Y09 未登録の契約は 422 で欄の誤りになる。R-Y05 同じ日・契約・配合は 422 で既存の予定番号を示す', async () => {
    const unknown = await post(w.app, URL_Y, { ...NEW, keiyaku_cd: 'K777' }, { cookie });
    expect(unknown.status).toBe(422);
    expect(await text(unknown)).toContain('未登録の契約コードです（K777）');

    await post(w.app, URL_Y, NEW, { cookie });
    const dup = await post(w.app, URL_Y, NEW, { cookie });
    expect(dup.status).toBe(422);
    expect(await text(dup)).toContain('同じ契約・配合の出荷予定（出荷No 001-01）がすでにあります');
    expect(rows('SELECT * FROM t_yotei')).toHaveLength(1);
  });
});

describe('G21 出荷予定: 更新と削除、同時編集 (設計書 7.3)', () => {
  const UPDATE = `${URL_Y}/2026-12-01/001-01`;
  beforeEach(() => {
    createYotei(w.db, yotei());
  });

  it('同じ version で 2 回更新すると 2 回目は 409。最新の内容を入力欄に出し、送った内容は読み取り専用で並べる。先の更新が残る', async () => {
    const first = await post(w.app, UPDATE, { yotei_suryo: '11', kaishi_jikoku: '09:00', biko: '先の人', version: '1' }, { cookie });
    expect(first.status).toBe(303);

    const second = await post(w.app, UPDATE, { yotei_suryo: '22', kaishi_jikoku: '10:00', biko: '後の人', version: '1' }, { cookie });
    const page = await text(second);
    expect(second.status).toBe(409);
    expect(page).toContain('ほかの人が先に更新しました');
    expect(inputValue(page, 'biko')).toBe('先の人'); // 入力欄は最新
    expect(inputValue(page, 'version')).toBe('2');
    expect(page).toMatch(/<dt>備考<\/dt><dd>後の人<\/dd>/); // 送った内容は読み取り専用
    expect(rows('SELECT biko, version FROM t_yotei')).toEqual([{ biko: '先の人', version: 2 }]);
  });

  it('更新の入力の誤りは 422 で、version を保ったまま戻す。対象がもうなければ 404', async () => {
    const bad = await post(w.app, UPDATE, { yotei_suryo: '', kaishi_jikoku: '09:00', biko: '', version: '1' }, { cookie });
    expect(bad.status).toBe(422);
    expect(inputValue(await text(bad), 'version')).toBe('1');
    w.db.prepare('DELETE FROM t_yotei').run();
    w.db.prepare('DELETE FROM t_shukka').run();
    const gone = await post(w.app, UPDATE, { yotei_suryo: '1', kaishi_jikoku: '09:00', biko: '', version: '1' }, { cookie });
    expect(gone.status).toBe(404);
    expect(await text(gone)).toContain('ほかの人が削除しました');
  });

  it('R-Y07 実績がある予定は、削除ボタンを押せない状態にし、サーバーでも 409 で止める。実績がなくなれば消せる', async () => {
    createJisseki(w.db, firstKey(), jisseki());
    const page = await text(await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=001-01', cookie));
    expect(page).toMatch(/<button type="submit" disabled>削除<\/button>/);

    const res = await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie });
    expect(res.status).toBe(409);
    expect(await text(res)).toContain('この予定には出荷実績（1 件）があるため、削除できません。');
    expect(rows('SELECT * FROM t_yotei')).toHaveLength(1);

    w.db.prepare('DELETE FROM t_jisseki').run();
    const ok = await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie });
    expect([ok.status, ok.headers.get('location')]).toEqual([303, '/shukka/yotei?bi=2026-12-01']);
    expect(rows('SELECT * FROM t_yotei')).toEqual([]);
  });

  it('壊れた URL や version は 400', async () => {
    expect((await post(w.app, UPDATE, { yotei_suryo: '1', kaishi_jikoku: '09:00', biko: '' }, { cookie })).status).toBe(400);
    expect((await post(w.app, `${URL_Y}/2026-02-30/001-01`, { version: '1' }, { cookie })).status).toBe(400);
    expect((await post(w.app, `${URL_Y}/2026-12-01/abc/delete`, { version: '1' }, { cookie })).status).toBe(400);
  });
});

describe('G21 出荷予定: HTML のエスケープ (XSS)', () => {
  it('備考、現場名、契約・配合の選択肢の HTML は文字として出し、実行されない', async () => {
    const xss = '<script>alert(1)</script>';
    w.db.prepare("UPDATE m_keiyaku SET genba_mei = '<img src=x onerror=alert(2)>' WHERE keiyaku_cd = 'K001'").run();
    await post(w.app, URL_Y, { ...NEW, biko: xss }, { cookie });

    const list = await text(await get(w.app, '/shukka/yotei?bi=2026-12-01', cookie));
    const edit = await text(await get(w.app, '/shukka/yotei?bi=2026-12-01&yotei=001-01', cookie));
    for (const page of [list, edit]) {
      expect(page).not.toContain('<script>alert');
      expect(page).not.toContain('<img src=x');
      expect(page).toContain('&lt;img src=x onerror=alert(2)&gt;');
    }
    expect(inputValue(edit, 'biko')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});
