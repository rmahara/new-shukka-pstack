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
const URL_J = '/shukka/jisseki';
const NEW = { shukka_bi: '2026-12-01', yotei: '001-01', sha_ban: '1234', seizo_ryo: '4.5', hatsu_jikoku: '08:30' };
const DAY = parseShukkaBi('2026-12-01') as ShukkaBi;
const yKey = (no: string) => {
  const k = parseYoteiKey(DAY, no);
  if (k === null) throw new Error('キー');
  return k;
};
const yoteiKey = () => yKey('001-01');
beforeEach(() => {
  createYotei(w.db, yotei()); // 001-01 K001 A04163
});

describe('G22 出荷実績: ログインと権限と CSRF', () => {
  it('未ログインは画面も登録もログイン画面へ戻され、何も書かれない', async () => {
    const res = await get(w.app, URL_J);
    expect([res.status, res.headers.get('location')]).toEqual([303, '/login']);
    const posted = await post(w.app, URL_J, NEW);
    expect([posted.status, posted.headers.get('location')]).toEqual([303, '/login']);
    expect(rows('SELECT * FROM t_jisseki')).toEqual([]);
  });

  it('一般の利用者も、伝票の登録・更新・削除ができる (設計書 7.2)', async () => {
    const ippan = await loginAs(w, IPPAN);
    expect((await post(w.app, URL_J, NEW, { cookie: ippan })).status).toBe(303);
    expect((await post(w.app, `${URL_J}/2026-12-01/001-01-01`, { sha_ban: '5678', seizo_ryo: '3', hatsu_jikoku: '09:00', version: '1' }, { cookie: ippan })).status).toBe(303);
    expect((await post(w.app, `${URL_J}/2026-12-01/001-01-01/delete`, { version: '2' }, { cookie: ippan })).status).toBe(303);
    expect(rows('SELECT * FROM t_jisseki')).toEqual([]);
  });

  it('別の出どころ (Origin) からの POST は 403 で、何も書かれない', async () => {
    expect((await post(w.app, URL_J, NEW, { cookie, origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(w.app, URL_J, NEW, { cookie, origin: null })).status).toBe(403);
    expect(rows('SELECT * FROM t_jisseki')).toEqual([]);
  });
});

describe('G22 出荷実績: 画面と登録', () => {
  it('出荷日の初期値は、伝票がある最新の日。1 件もなければ今日 (日本時間)', async () => {
    expect(inputValue(await text(await get(w.app, URL_J, cookie)), 'bi')).toBe('2026-12-09');
    createJisseki(w.db, yoteiKey(), jisseki());
    expect(inputValue(await text(await get(w.app, URL_J, cookie)), 'bi')).toBe('2026-12-01');
  });

  it('R-J05 その日の予定が 0 件なら、出荷予定の画面への案内を出し、入力欄は出さない', async () => {
    const page = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-05', cookie));
    expect(page).toContain('この出荷日の出荷予定がありません。先に「出荷予定」の画面で予定を登録してください。');
    expect(page).toContain('href="/shukka/yotei?bi=2026-12-05"');
    expect(page).not.toContain('name="sha_ban"');
  });

  it('予定を選ぶまでは入力欄を出さない。選ぶと、予定の契約・配合と、伝票No・当日伝票累計台数の目安を出す (R-J03、R-J04)', async () => {
    const none = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01', cookie));
    expect(none).not.toContain('name="sha_ban"');
    expect(none).toContain('<option value="001-01"');

    const page = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01&yotei=001-01', cookie));
    expect(page).toContain('K001');
    expect(page).toContain('市民ホール新築');
    expect(page).toContain('A04163');
    expect(page).toMatch(/伝票No（目安）[^0-9]*1[^0-9]/);
    expect(page).toMatch(/当日伝票累計台数（目安）[^0-9]*1[^0-9]/);
    expect(inputValue(page, 'yotei')).toBe('001-01');
    expect(inputValue(page, 'version')).toBeNull();
  });

  it('R-J03 登録すると、更新の状態の URL へ 303。目安ではなく、登録したときに振った番号を 1 回だけ知らせる', async () => {
    createYotei(w.db, yotei({ keiyaku_cd: 'K002' })); // 002-01
    // 画面に目安 (1、1) が出た後で、ほかの人が先に 2 件登録した
    createJisseki(w.db, yKey('002-01'), jisseki());
    createJisseki(w.db, yoteiKey(), jisseki());

    const res = await post(w.app, URL_J, NEW, { cookie });
    expect([res.status, res.headers.get('location')]).toEqual([303, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-02']);
    expect(rows('SELECT ruikei_daisu, tojitsu_ruikei_daisu, sha_ban FROM t_jisseki ORDER BY tojitsu_ruikei_daisu')).toEqual([
      { ruikei_daisu: 1, tojitsu_ruikei_daisu: 1, sha_ban: '1234' }, { ruikei_daisu: 1, tojitsu_ruikei_daisu: 2, sha_ban: '1234' }, { ruikei_daisu: 2, tojitsu_ruikei_daisu: 3, sha_ban: '1234' },
    ]);

    const withFlash = cookiesOf(res, cookie);
    const afterRes = await get(w.app, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-02', withFlash);
    expect(await text(afterRes)).toContain('登録しました（出荷日 2026-12-01　出荷No 001-01　伝票No 2　当日伝票累計台数 3）。');
    expect(await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-02', cookiesOf(afterRes, withFlash)))).not.toContain('登録しました');
  });

  it('更新の状態 (URL に denpyo) は version を持ち、予定と番号は表示だけ。製造量は小数 2 桁で出す', async () => {
    createJisseki(w.db, yoteiKey(), jisseki({ seizo_ryo: '4.5' }));
    const page = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-01', cookie));
    expect(inputValue(page, 'version')).toBe('1');
    expect(inputValue(page, 'seizo_ryo')).toBe('4.50');
    expect(inputValue(page, 'sha_ban')).toBe('1234');
    expect(page).toContain('action="/shukka/jisseki/2026-12-01/001-01-01"');
    expect(page).toContain('K001');
  });

  it('存在しない予定・伝票の指定は 404、不正な出荷日は 422', async () => {
    expect((await get(w.app, '/shukka/jisseki?bi=2026-12-01&yotei=009-01', cookie)).status).toBe(404);
    expect((await get(w.app, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-09', cookie)).status).toBe(404);
    expect((await get(w.app, '/shukka/jisseki?bi=2026-13-01', cookie)).status).toBe(422);
  });
});

describe('G22 出荷実績: 入力の誤りの戻し表示', () => {
  it('形の誤りはまとめて 422。入力した値と、選んだ予定は残る。何も書かれない', async () => {
    const res = await post(w.app, URL_J, { ...NEW, sha_ban: '', seizo_ryo: '100', hatsu_jikoku: '25:00' }, { cookie });
    const page = await text(res);
    expect(res.status).toBe(422);
    for (const m of ['車番を入力してください', '製造量は整数 2 桁・小数 2 桁以内', '発時刻は HH:mm']) expect(page).toContain(m);
    expect(inputValue(page, 'seizo_ryo')).toBe('100');
    expect(inputValue(page, 'yotei')).toBe('001-01');
    expect(rows('SELECT * FROM t_jisseki')).toEqual([]);
  });

  it('R-J05 選んだ予定がもうなければ 404 で、予定がないと知らせる。壊れた予定番号は 400', async () => {
    w.db.prepare('DELETE FROM t_yotei').run();
    w.db.prepare('DELETE FROM t_shukka').run();
    const res = await post(w.app, URL_J, NEW, { cookie });
    expect(res.status).toBe(404);
    expect(await text(res)).toContain('この予定はほかの人が削除しました。');
    expect((await post(w.app, URL_J, { ...NEW, yotei: 'xyz' }, { cookie })).status).toBe(400);
  });
});

describe('G22 出荷実績: 更新と削除、同時編集 (設計書 7.3)', () => {
  const UPDATE = `${URL_J}/2026-12-01/001-01-01`;
  beforeEach(() => {
    createJisseki(w.db, yoteiKey(), jisseki());
  });

  it('同じ version で 2 回更新すると 2 回目は 409。最新の内容を入力欄に出し、送った内容は読み取り専用で並べる。先の更新が残る', async () => {
    expect((await post(w.app, UPDATE, { sha_ban: '先の車', seizo_ryo: '5', hatsu_jikoku: '09:00', version: '1' }, { cookie })).status).toBe(303);
    const second = await post(w.app, UPDATE, { sha_ban: '後の車', seizo_ryo: '6', hatsu_jikoku: '10:00', version: '1' }, { cookie });
    const page = await text(second);
    expect(second.status).toBe(409);
    expect(page).toContain('ほかの人が先に更新しました');
    expect(inputValue(page, 'sha_ban')).toBe('先の車');
    expect(inputValue(page, 'version')).toBe('2');
    expect(page).toMatch(/<dt>車番<\/dt><dd>後の車<\/dd>/);
    expect(rows('SELECT sha_ban, version FROM t_jisseki')).toEqual([{ sha_ban: '先の車', version: 2 }]);
  });

  it('更新の入力の誤りは 422 で version を保つ。対象がもうなければ 404', async () => {
    const bad = await post(w.app, UPDATE, { sha_ban: '', seizo_ryo: '5', hatsu_jikoku: '09:00', version: '1' }, { cookie });
    expect(bad.status).toBe(422);
    expect(inputValue(await text(bad), 'version')).toBe('1');
    w.db.prepare('DELETE FROM t_jisseki').run();
    const gone = await post(w.app, UPDATE, { sha_ban: 'x', seizo_ryo: '5', hatsu_jikoku: '09:00', version: '1' }, { cookie });
    expect(gone.status).toBe(404);
    expect(await text(gone)).toContain('ほかの人が削除しました');
  });

  it('R-J08 動荷重のバッチがある伝票は、削除ボタンを押せない状態にし、サーバーでも 409 で止める。なくなれば消せる', async () => {
    w.db.prepare("INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES ('2026-12-01', 1, 1, 1, 1, 1, '08:20', '1.5')").run();
    const page = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-01', cookie));
    expect(page).toMatch(/<button type="submit" disabled>削除<\/button>/);

    const res = await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie });
    expect(res.status).toBe(409);
    expect(await text(res)).toContain('動荷重（1 バッチ）が登録されているため、削除できません');
    expect(rows('SELECT * FROM t_jisseki')).toHaveLength(1);

    w.db.prepare('DELETE FROM t_batch').run();
    const ok = await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie });
    expect([ok.status, ok.headers.get('location')]).toEqual([303, '/shukka/jisseki?bi=2026-12-01']);
    expect(rows('SELECT * FROM t_jisseki')).toEqual([]);
  });

  it('壊れた URL や version は 400', async () => {
    expect((await post(w.app, UPDATE, { sha_ban: 'x', seizo_ryo: '5', hatsu_jikoku: '09:00' }, { cookie })).status).toBe(400);
    expect((await post(w.app, `${URL_J}/2026-12-01/001-01/delete`, { version: '1' }, { cookie })).status).toBe(400);
  });
});

describe('G22 出荷実績: HTML のエスケープ (XSS)', () => {
  it('車番と現場名の HTML は文字として出し、実行されない', async () => {
    w.db.prepare("UPDATE m_keiyaku SET genba_mei = '<img src=x onerror=alert(2)>' WHERE keiyaku_cd = 'K001'").run();
    await post(w.app, URL_J, { ...NEW, sha_ban: '<b>x</b>' }, { cookie });

    const list = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01', cookie));
    const edit = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01&denpyo=001-01-01', cookie));
    for (const page of [list, edit]) {
      expect(page).not.toContain('<img src=x');
      expect(page).not.toContain('<b>x</b>');
      expect(page).toContain('&lt;img src=x onerror=alert(2)&gt;');
    }
    expect(inputValue(edit, 'sha_ban')).toBe('&lt;b&gt;x&lt;/b&gt;');
  });
});
