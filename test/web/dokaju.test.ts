// G23 動荷重の結合テスト (app.request())。題名の R-D 番号は 01 のルール。R-D04 の例外 (番号を変えていなければ調べない) と R-D11 の作り直しは
// 設計書 8 章で直したので、R-D04 は重なりを止める側、R-D11 は nai になる側のテストにしている。
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, cookiesOf, get, inputValue, IPPAN, loginAs, makeWorld, post, type World } from './helpers.ts';
import { batchShinki, jisseki, seedMasters, yotei } from '../usecase/helpers.ts';
import { createBatch } from '../../src/usecase/dokaju.ts';
import { createJisseki } from '../../src/usecase/jisseki.ts';
import { createYotei } from '../../src/usecase/yotei.ts';
import { parseShukkaBi, type ShukkaBi } from '../../src/domain/primitives.ts';
import { parseDenpyoKey, parseYoteiKey, type DenpyoKey } from '../../src/domain/shukka-key.ts';

let w: World;
let cookie: string;
beforeEach(async () => {
  w = await makeWorld(); // 細骨材 S1〜S3 (4〜6 番、桁 0) が入っている
  seedMasters(w.db);
  w.db.prepare("INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo) VALUES (1, 1, 'セメント', 0, 1, 'C1'), (3, 3, '水', 1, 1, 'W1')").run();
  cookie = await loginAs(w, ADMIN);
  createYotei(w.db, yotei()); // 001-01 K001 A04163
  createYotei(w.db, yotei({ keiyaku_cd: 'K002' })); // 002-01 K002
  createJisseki(w.db, yKey('001-01'), jisseki()); // 001-01-01
  createJisseki(w.db, yKey('002-01'), jisseki({ seizo_ryo: '2.5' })); // 002-01-01
});

const text = async (res: Response): Promise<string> => res.text();
const rows = (sql: string): unknown[] => w.db.prepare(sql).all();
const URL_D = '/shukka/dokaju';
const DAY = parseShukkaBi('2026-12-01') as ShukkaBi;
function yKey(no: string) {
  const k = parseYoteiKey(DAY, no);
  if (k === null) throw new Error('キー');
  return k;
}
const dKey = (no: string): DenpyoKey => {
  const k = parseDenpyoKey(DAY, no);
  if (k === null) throw new Error('キー');
  return k;
};
const NEW = {
  shukka_bi: '2026-12-01', denpyo: '001-01-01', batch_no: '1', ruikei_batch_no: '1', keiryo_jikoku: '08:30', neri_ryo: '2.00',
  settei_1: '614', keiryo_1: '613', settei_4: '698', keiryo_4: '700', hyomensui_4: '2.6',
};
const UPDATE = `${URL_D}/2026-12-01/001-01-01-01`;
/** 画面を通さず、バッチを 1 つ登録しておく */
function addBatch(denpyo: string, o: Record<string, string> = {}): void {
  const r = createBatch(w.db, dKey(denpyo), batchShinki(w.db, o));
  if (!r.ok) throw new Error(JSON.stringify(r.error));
}

describe('G23 動荷重: ログインと権限と CSRF', () => {
  it('未ログインは画面も登録も更新も削除もログイン画面へ戻され、何も書かれない', async () => {
    addBatch('001-01-01');
    for (const res of [
      await get(w.app, URL_D),
      await post(w.app, URL_D, NEW),
      await post(w.app, UPDATE, { ruikei_batch_no: '1', version: '1' }),
      await post(w.app, `${UPDATE}/delete`, { version: '1' }),
    ]) expect([res.status, res.headers.get('location')]).toEqual([303, '/login']);
    expect(rows('SELECT neri_ryo, version FROM t_batch')).toEqual([{ neri_ryo: '2', version: 1 }]);
  });

  it('一般の利用者も、バッチの登録・更新・削除ができる (設計書 7.2)', async () => {
    const ippan = await loginAs(w, IPPAN);
    expect((await post(w.app, URL_D, NEW, { cookie: ippan })).status).toBe(303);
    const upd = { ruikei_batch_no: '1', keiryo_jikoku: '09:00', neri_ryo: '1.50', settei_1: '600', keiryo_1: '601', version: '1' };
    expect((await post(w.app, UPDATE, upd, { cookie: ippan })).status).toBe(303);
    expect((await post(w.app, `${UPDATE}/delete`, { version: '2' }, { cookie: ippan })).status).toBe(303);
    expect(rows('SELECT * FROM t_batch')).toEqual([]);
  });

  it('別の出どころ (Origin) からの POST は 403 で、何も書かれない', async () => {
    expect((await post(w.app, URL_D, NEW, { cookie, origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(w.app, URL_D, NEW, { cookie, origin: null })).status).toBe(403);
    addBatch('001-01-01');
    expect((await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie, origin: 'http://evil.example' })).status).toBe(403);
    expect(rows('SELECT * FROM t_batch')).toHaveLength(1);
  });
});

describe('G23 動荷重: 開いたときと新規の画面', () => {
  it('出荷日の初期値は、伝票がある最新の日。1 件もなければ今日 (日本時間)', async () => {
    expect(inputValue(await text(await get(w.app, URL_D, cookie)), 'bi')).toBe('2026-12-01');
    w.db.prepare('DELETE FROM t_jisseki').run();
    expect(inputValue(await text(await get(w.app, URL_D, cookie)), 'bi')).toBe('2026-12-09');
  });

  it('R-D14 その日の伝票が 0 件なら、出荷実績の画面への案内を出し、入力欄は出さない', async () => {
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-05`, cookie));
    expect(page).toContain('この出荷日の出荷実績がありません。先に「出荷実績」の画面で伝票を登録してください。');
    expect(page).toContain('href="/shukka/jisseki?bi=2026-12-05"');
    expect(page).not.toContain('name="neri_ryo"');
  });

  it('開いたときは一覧だけ。更新の入力欄を自動で開かない。伝票を選ぶ欄は出る (設計書 6.4、8 章 No.22)', async () => {
    addBatch('001-01-01');
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-01`, cookie));
    expect(page).not.toContain('name="neri_ryo"');
    expect(page).toContain('<option value="001-01-01"');
    expect(page).toContain(`href="${URL_D}?bi=2026-12-01&amp;batch=001-01-01-01"`);
    expect(page).toContain('市民ホール新築');
  });

  it('R-D01 R-D02 伝票を選ぶと入力欄が出る。バッチ数の初期値は伝票の最大 + 1、当日累計バッチ数はその日の最大 + 1', async () => {
    addBatch('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    addBatch('002-01-01', { batch_no: '1', ruikei_batch_no: '2' });
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-01&denpyo=001-01-01`, cookie));
    expect(inputValue(page, 'batch_no')).toBe('2');
    expect(inputValue(page, 'ruikei_batch_no')).toBe('3');
    expect(inputValue(page, 'denpyo')).toBe('001-01-01');
    expect(inputValue(page, 'version')).toBeNull();
    expect(page).toContain('配合 A04163');
    expect(page).toContain('3.75');
  });

  it('R-D09 明細は使用中のビンが、ビン番号順に空欄で並ぶ。R-D08 表面水率の欄は骨材のビン (4、5、6 番) だけ', async () => {
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-01&denpyo=001-01-01`, cookie));
    const order = ['settei_1', 'settei_3', 'settei_4', 'settei_5', 'settei_6'].map((n) => page.indexOf(`name="${n}"`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(inputValue(page, 'settei_4')).toBe('');
    for (const n of ['hyomensui_4', 'hyomensui_5', 'hyomensui_6']) expect(page, n).toContain(`name="${n}"`);
    for (const n of ['hyomensui_1', 'hyomensui_3']) expect(page, n).not.toContain(`name="${n}"`);
    // 使用をやめたビンは、登録済みでなければ出ない
    w.db.prepare('UPDATE m_bin SET shiyo = 0 WHERE bin_no = 6').run();
    expect(await text(await get(w.app, `${URL_D}?bi=2026-12-01&denpyo=001-01-01`, cookie))).not.toContain('name="settei_6"');
  });

  it('存在しない伝票・バッチの指定は 404、不正な出荷日は 422', async () => {
    expect((await get(w.app, `${URL_D}?bi=2026-12-01&denpyo=009-01-01`, cookie)).status).toBe(404);
    expect((await get(w.app, `${URL_D}?bi=2026-12-01&batch=001-01-01-09`, cookie)).status).toBe(404);
    expect((await get(w.app, `${URL_D}?bi=2026-13-01`, cookie)).status).toBe(422);
  });
});

describe('G23 動荷重: 登録と更新の画面', () => {
  it('R-D10 登録すると、更新の状態の URL へ 303。登録した番号を 1 回だけ知らせる。見出しと明細が書かれる', async () => {
    const res = await post(w.app, URL_D, NEW, { cookie });
    expect([res.status, res.headers.get('location')]).toEqual([303, '/shukka/dokaju?bi=2026-12-01&batch=001-01-01-01']);
    expect(rows('SELECT ruikei_batch_no, keiryo_jikoku, neri_ryo, version FROM t_batch')).toEqual([{ ruikei_batch_no: 1, keiryo_jikoku: '08:30', neri_ryo: '2', version: 1 }]);
    expect(rows('SELECT bin_no, settei_chi, keiryo_chi, hyomensui_ritsu FROM t_batch_meisai ORDER BY bin_no')).toEqual([
      { bin_no: 1, settei_chi: '614', keiryo_chi: '613', hyomensui_ritsu: null },
      { bin_no: 4, settei_chi: '698', keiryo_chi: '700', hyomensui_ritsu: '2.6' },
    ]);
    const withFlash = cookiesOf(res, cookie);
    const afterRes = await get(w.app, '/shukka/dokaju?bi=2026-12-01&batch=001-01-01-01', withFlash);
    expect(await text(afterRes)).toContain('登録しました（出荷日 2026-12-01　出荷No 001-01　伝票No 1　バッチ数 1　当日累計バッチ数 1）。');
    expect(await text(await get(w.app, '/shukka/dokaju?bi=2026-12-01&batch=001-01-01-01', cookiesOf(afterRes, withFlash)))).not.toContain('登録しました');
  });

  it('更新の状態は version を持ち、伝票とバッチ数は表示だけ。練量は小数 2 桁で出し、保存した設定値は丸めない', async () => {
    addBatch('001-01-01', { neri_ryo: '1.75' });
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-01&batch=001-01-01-01`, cookie));
    expect(inputValue(page, 'version')).toBe('1');
    expect(inputValue(page, 'neri_ryo')).toBe('1.75');
    expect(inputValue(page, 'keiryo_jikoku')).toBe('08:30');
    expect(inputValue(page, 'ruikei_batch_no')).toBe('1');
    expect(inputValue(page, 'settei_4')).toBe('698');
    expect(inputValue(page, 'hyomensui_4')).toBe('2.6');
    expect(inputValue(page, 'settei_5')).toBe('');
    expect(page).toContain(`action="${UPDATE}"`);
    expect(page).not.toContain('name="batch_no"');
  });

  it('R-D07 ビンの桁を減らした後も、保存した値は丸めずに出し、変えずに更新できる (表面水率も)', async () => {
    addBatch('001-01-01');
    // 旧データ: 細骨材 S1 (桁 0) に 698.25、表面水率 2.55 が保存されている
    w.db.prepare("UPDATE t_batch_meisai SET settei_chi = '698.25', hyomensui_ritsu = '2.55' WHERE bin_no = 4").run();
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-01&batch=001-01-01-01`, cookie));
    expect(inputValue(page, 'settei_4')).toBe('698.25');
    expect(inputValue(page, 'hyomensui_4')).toBe('2.55');
    const same = { ruikei_batch_no: '1', keiryo_jikoku: '08:30', neri_ryo: '2.00', settei_1: '614', keiryo_1: '613', settei_4: '698.25', keiryo_4: '700', hyomensui_4: '2.55', version: '1' };
    expect((await post(w.app, UPDATE, same, { cookie })).status).toBe(303);
    // 打ち直した値は、今の桁まで
    expect((await post(w.app, UPDATE, { ...same, settei_4: '698.5', version: '2' }, { cookie })).status).toBe(422);
  });

  it('R-D10 更新すると明細は入れ直す。値を空にしたビンの行は消え、骨材以外の設定値も直せる', async () => {
    addBatch('001-01-01');
    const upd = { ruikei_batch_no: '1', keiryo_jikoku: '09:00', neri_ryo: '1.5', settei_1: '', keiryo_1: '', settei_3: '273.1', keiryo_3: '272.9', settei_4: '698', keiryo_4: '700', hyomensui_4: '', version: '1' };
    const res = await post(w.app, UPDATE, upd, { cookie });
    expect([res.status, res.headers.get('location')]).toEqual([303, '/shukka/dokaju?bi=2026-12-01&batch=001-01-01-01']);
    expect(rows('SELECT bin_no, settei_chi, hyomensui_ritsu FROM t_batch_meisai ORDER BY bin_no')).toEqual([
      { bin_no: 3, settei_chi: '273.1', hyomensui_ritsu: null }, { bin_no: 4, settei_chi: '698', hyomensui_ritsu: null },
    ]);
    expect(rows('SELECT keiryo_jikoku, neri_ryo, version FROM t_batch')).toEqual([{ keiryo_jikoku: '09:00', neri_ryo: '1.5', version: 2 }]);
  });

  it('R-D15 計量時刻が空の旧データのバッチは、一覧の先頭に出て、開ける。計量時刻を入れて直せる', async () => {
    addBatch('001-01-01', { batch_no: '1', ruikei_batch_no: '1', keiryo_jikoku: '07:00' });
    w.db.prepare('UPDATE t_batch SET keiryo_jikoku = NULL').run();
    addBatch('002-01-01', { batch_no: '1', ruikei_batch_no: '2', keiryo_jikoku: '06:00' });
    const page = await text(await get(w.app, `${URL_D}?bi=2026-12-01`, cookie));
    expect(page.indexOf('batch=001-01-01-01')).toBeLessThan(page.indexOf('batch=002-01-01-01'));
    const open = await text(await get(w.app, `${URL_D}?bi=2026-12-01&batch=001-01-01-01`, cookie));
    expect(inputValue(open, 'keiryo_jikoku')).toBe('');
    // 計量時刻は新しく書くときは必須
    expect((await post(w.app, UPDATE, { ruikei_batch_no: '1', keiryo_jikoku: '', neri_ryo: '2', settei_1: '1', keiryo_1: '1', version: '1' }, { cookie })).status).toBe(422);
  });
});

describe('G23 動荷重: 入力の誤りの戻し表示', () => {
  it('R-D05 R-D06 形の誤りはまとめて 422。入力した値と、選んだ伝票は残る。何も書かれない', async () => {
    const res = await post(w.app, URL_D, { ...NEW, ruikei_batch_no: '0', batch_no: '', keiryo_jikoku: '25:00', neri_ryo: '0', settei_1: 'x', keiryo_1: '', settei_4: '1', keiryo_4: '', hyomensui_4: '2.55' }, { cookie });
    const page = await text(res);
    expect(res.status).toBe(422);
    for (const m of [
      '当日累計バッチ数は 1 以上', 'バッチ数を入力してください', '計量時刻は HH:mm', '練量は整数 2 桁・小数 2 桁以内で、0 より大きい',
      'セメントの設定値は整数 5 桁以内の数値', '陸砂の計量値を入力してください', '陸砂の表面水率は整数 2 桁・小数 1 桁以内',
    ]) expect(page).toContain(m);
    expect(inputValue(page, 'neri_ryo')).toBe('0');
    expect(inputValue(page, 'settei_1')).toBe('x');
    expect(inputValue(page, 'denpyo')).toBe('001-01-01');
    expect(rows('SELECT * FROM t_batch')).toEqual([]);
  });

  it('R-D06 設定値と計量値を入れたビンが 1 つもなければ 422', async () => {
    const res = await post(w.app, URL_D, { ...NEW, settei_1: '', keiryo_1: '', settei_4: '', keiryo_4: '', hyomensui_4: '' }, { cookie });
    expect(res.status).toBe(422);
    expect(await text(res)).toContain('設定値と計量値を 1 ビン以上入力してください。');
  });

  it('R-D08 骨材以外のビンで表面水率が送られたら入力の誤り (設計書 9 章 P6)。何も書かれない', async () => {
    const res = await post(w.app, URL_D, { ...NEW, hyomensui_1: '1.0' }, { cookie });
    expect(res.status).toBe(422);
    expect(await text(res)).toContain('セメントの表面水率は骨材（細骨材・粗骨材）のビンだけに入力できます。');
    expect(rows('SELECT * FROM t_batch')).toEqual([]);
    const upd = await post(w.app, UPDATE, { ruikei_batch_no: '1', keiryo_jikoku: '08:30', neri_ryo: '2', settei_3: '1', keiryo_3: '1', hyomensui_3: '0.5', version: '1' }, { cookie });
    expect(upd.status).toBe(422); // バッチがまだなくても、形の誤りが先に返る
  });

  it('R-D03 R-D04 バッチ数と当日累計バッチ数の重なりは 422。旧と同じ文言で次の番号を示し、既存のバッチは変わらない', async () => {
    addBatch('001-01-01', { batch_no: '1', ruikei_batch_no: '1' });
    const res = await post(w.app, URL_D, { ...NEW, settei_1: '999', keiryo_1: '999' }, { cookie });
    const page = await text(res);
    expect(res.status).toBe(422);
    expect(page).toContain('バッチ数 1 は、出荷No 001-01 の伝票No 1 ですでに使っています。バッチ数は伝票の中の番号です。ほかの番号（次の番号は 2）を入力してください。');
    expect(page).toContain('当日累計バッチ数 1 は、この出荷日に 出荷No 001-01 の伝票No 1 で使っています。当日累計バッチ数は1日の通し番号です。ほかの番号（次の番号は 2）を入力してください。');
    expect(rows('SELECT settei_chi FROM t_batch_meisai WHERE bin_no = 1')).toEqual([{ settei_chi: '614' }]);
    // 更新で、ほかのバッチが使っている当日累計バッチ数にしても同じ
    addBatch('002-01-01', { batch_no: '1', ruikei_batch_no: '2' });
    const upd = await post(w.app, UPDATE, { ruikei_batch_no: '2', keiryo_jikoku: '08:30', neri_ryo: '2', settei_1: '1', keiryo_1: '1', version: '1' }, { cookie });
    expect(upd.status).toBe(422);
    expect(await text(upd)).toContain('当日累計バッチ数 2 は、この出荷日に 出荷No 002-01 の伝票No 1 で使っています。');
  });

  it('R-D12 選んだ伝票がもうなければ 404 で、伝票がないと知らせる。壊れた伝票番号は 400', async () => {
    w.db.prepare("DELETE FROM t_jisseki WHERE shukka_no = 1").run();
    const res = await post(w.app, URL_D, NEW, { cookie });
    expect(res.status).toBe(404);
    expect(await text(res)).toContain('この伝票はほかの人が削除しました。');
    expect((await post(w.app, URL_D, { ...NEW, denpyo: 'xyz' }, { cookie })).status).toBe(400);
  });

  it('入力した値と DB の値は HTML にエスケープして出す (XSS)', async () => {
    const evil = '<script>alert(1)</script>';
    const bad = await text(await post(w.app, URL_D, { ...NEW, neri_ryo: evil, settei_1: '"><img src=x onerror=alert(2)>' }, { cookie }));
    expect(bad).not.toContain(evil);
    expect(bad).not.toContain('<img src=x');
    expect(bad).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    // マスタの材料名と現場名も、誤りの文と明細に出る
    w.db.prepare("UPDATE m_bin SET zairyo_mei = '<b>砂</b>' WHERE bin_no = 4").run();
    w.db.prepare("UPDATE m_keiyaku SET genba_mei = '<i>現場</i>' WHERE keiyaku_cd = 'K001'").run();
    addBatch('001-01-01');
    const page = await text(await post(w.app, URL_D, { ...NEW, batch_no: '2', ruikei_batch_no: '2', keiryo_4: '' }, { cookie }));
    expect(page).toContain('&lt;b&gt;砂&lt;/b&gt;の計量値を入力してください。');
    expect(page).not.toContain('<b>砂</b>');
    expect(await text(await get(w.app, URL_D + '?bi=2026-12-01', cookie))).not.toContain('<i>現場</i>');
  });
});

describe('G23 動荷重: 更新と削除、同時編集 (設計書 7.3)', () => {
  const body = (o: Record<string, string> = {}) => ({ ruikei_batch_no: '1', keiryo_jikoku: '08:30', neri_ryo: '2.00', settei_1: '614', keiryo_1: '613', version: '1', ...o });
  beforeEach(() => addBatch('001-01-01'));

  it('同じ version で 2 回更新すると 2 回目は 409。最新の内容を入力欄に出し、送った内容は読み取り専用で並べる。先の更新が残る', async () => {
    expect((await post(w.app, UPDATE, body({ neri_ryo: '1.10' }), { cookie })).status).toBe(303);
    const second = await post(w.app, UPDATE, body({ neri_ryo: '1.20', keiryo_jikoku: '10:00' }), { cookie });
    const page = await text(second);
    expect(second.status).toBe(409);
    expect(page).toContain('ほかの人が先に更新しました');
    expect(inputValue(page, 'neri_ryo')).toBe('1.10');
    expect(inputValue(page, 'version')).toBe('2');
    expect(page).toContain('<dd>1.20</dd>');
    expect(page).toContain('<dd>10:00</dd>');
    expect(rows('SELECT neri_ryo, version FROM t_batch')).toEqual([{ neri_ryo: '1.1', version: 2 }]);
  });

  it('R-D11 更新しようとしたバッチがほかの人に消されていたら 404 (作り直さない)。送った値は新規の入力欄に戻る', async () => {
    expect((await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie })).status).toBe(303);
    const res = await post(w.app, UPDATE, body({ neri_ryo: '1.20' }), { cookie });
    const page = await text(res);
    expect(res.status).toBe(404);
    expect(page).toContain('このバッチはほかの人が削除しました。');
    expect(rows('SELECT * FROM t_batch')).toEqual([]);
    expect(rows('SELECT * FROM t_batch_meisai')).toEqual([]);
    expect(inputValue(page, 'neri_ryo')).toBe('1.20');
  });

  it('R-D13 削除は 303 で一覧へ。明細も消える。version が古ければ 409、もうなければ 404', async () => {
    expect((await post(w.app, `${UPDATE}/delete`, { version: '9' }, { cookie })).status).toBe(409);
    expect(rows('SELECT * FROM t_batch')).toHaveLength(1);
    const res = await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie });
    expect([res.status, res.headers.get('location')]).toEqual([303, '/shukka/dokaju?bi=2026-12-01']);
    expect(rows('SELECT * FROM t_batch_meisai')).toEqual([]);
    expect((await post(w.app, `${UPDATE}/delete`, { version: '1' }, { cookie })).status).toBe(404);
  });

  it('壊れた URL や version は 400', async () => {
    expect((await post(w.app, `${URL_D}/2026-12-01/xyz`, body(), { cookie })).status).toBe(400);
    expect((await post(w.app, UPDATE, body({ version: '' }), { cookie })).status).toBe(400);
    expect((await post(w.app, `${UPDATE}/delete`, {}, { cookie })).status).toBe(400);
  });
});

describe('G22 から G23 へ', () => {
  it('出荷実績の一覧の行に「動荷重へ」のリンクがあり、メニューの上のリンクにも動荷重がある', async () => {
    const page = await text(await get(w.app, '/shukka/jisseki?bi=2026-12-01', cookie));
    expect(page).toContain('href="/shukka/dokaju?bi=2026-12-01&amp;denpyo=001-01-01"');
    expect(page).toContain('href="/shukka/dokaju"');
  });
});
