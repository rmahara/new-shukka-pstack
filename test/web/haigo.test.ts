import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, get, inputValue, loginAs, makeWorld, post, type World } from './helpers.ts';
import { seedShukka } from '../usecase/helpers.ts';

let w: World;
let cookie: string;
beforeEach(async () => {
  w = await makeWorld();
  cookie = await loginAs(w, ADMIN);
});

const text = async (res: Response): Promise<string> => res.text();
const rows = (sql: string): unknown[] => w.db.prepare(sql).all();

// 02 §3.3 の A04163。細骨材 843、比率 40・35・25 で 337、295、211
const A04163 = { haigo_no: 'a04163', yobikata: '普通 24-18-20 N', yobi_kyodo: '24', slump: '18', saidai_sunpo: '20', yoseki_warimashi: '1.015', yuko: 'on' };
const tanniMae = { hiritsu_4: '40', hiritsu_5: '35', hiritsu_6: '25', haigo_ryo_4: '843', haigo_ryo_5: '', haigo_ryo_6: '' };

describe('G12 配合情報', () => {
  it('H-1 新規の入力欄は容積割増が 1.015。使用中のビンが空欄で並ぶ', async () => {
    const page = await text(await get(w.app, '/master/haigo', cookie));
    expect(inputValue(page, 'yoseki_warimashi')).toBe('1.015');
    for (const n of [4, 5, 6]) expect(inputValue(page, `haigo_ryo_${n}`)).toBe('');
    expect(page).not.toContain('name="haigo_ryo_1"');
  });

  it('H-13 反映 → 登録。反映は保存せず、結果を入力欄に入れて返す。配合表の列の名前が出る (H-17)', async () => {
    const res = await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, action: 'hanei' }, { cookie });
    const page = await text(res);

    expect(res.status).toBe(200);
    expect([4, 5, 6].map((n) => inputValue(page, `tanni_ryo_${n}`))).toEqual(['337', '295', '211']);
    expect(page).toMatch(/<td>細骨材①<\/td>/);
    expect(page).toMatch(/<td>細骨材③<\/td>/);
    expect(rows('SELECT * FROM m_haigo')).toEqual([]); // 保存しない

    const saved = await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211', action: 'toroku' }, { cookie });
    expect(saved.status).toBe(303);
    expect(rows('SELECT haigo_no, version FROM m_haigo')).toEqual([{ haigo_no: 'A04163', version: 1 }]);
    expect(rows('SELECT bin_no, tanni_ryo FROM m_haigo_tanni ORDER BY bin_no')).toEqual([{ bin_no: 4, tanni_ryo: '337' }, { bin_no: 5, tanni_ryo: '295' }, { bin_no: 6, tanni_ryo: '211' }]);
  });

  it('H-9 反映せずに登録すると 422 で止まる。サーバーが反映の結果と照らす (画面の値を信じない)', async () => {
    const res = await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '1', tanni_ryo_5: '2', tanni_ryo_6: '3' }, { cookie });
    expect(res.status).toBe(422);
    expect(await text(res)).toContain('配合表単位量に反映してから登録してください。');
    expect(rows('SELECT * FROM m_haigo')).toEqual([]);
  });

  it('H-7 比率の合計が 100 でないと、反映も登録も 422', async () => {
    const wrong = { ...A04163, ...tanniMae, hiritsu_6: '20' };
    const hanei = await post(w.app, '/master/haigo', { ...wrong, action: 'hanei' }, { cookie });
    expect(hanei.status).toBe(422);
    expect(await text(hanei)).toContain('細骨材の比率の合計が 100 になっていません（合計 95）');
    expect((await post(w.app, '/master/haigo', { ...wrong, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211' }, { cookie })).status).toBe(422);
  });

  it('H-3、H-4、H-5、H-6 形の誤りは、上段と一覧をまとめて 422 で返す。入力は残る', async () => {
    const res = await post(w.app, '/master/haigo', { ...A04163, yoseki_warimashi: '0', saikotsuzai_ritsu: '101', hiritsu_4: '0', haigo_ryo_4: '843.5', haigo_ryo_5: '123456' }, { cookie });
    const page = await text(res);
    expect(res.status).toBe(422);
    for (const m of ['容積割増は 0 より大きい値', '細骨材率は 0〜100', '陸砂の比率は 0 より大きく 100 以下', '陸砂の単位量は整数 5 桁以内の数値', '砕砂の単位量は整数 5 桁以内の数値']) expect(page).toContain(m);
    expect(inputValue(page, 'haigo_ryo_4')).toBe('843.5');
  });

  it('H-2 同じ配合番号は上書きせず 422。H-11 単位量なしの配合は登録できる', async () => {
    expect((await post(w.app, '/master/haigo', A04163, { cookie })).status).toBe(303);
    const dup = await post(w.app, '/master/haigo', { ...A04163, yobikata: '上書き' }, { cookie });
    expect(dup.status).toBe(422);
    expect(rows('SELECT yobikata FROM m_haigo')).toEqual([{ yobikata: '普通 24-18-20 N' }]);
    expect(rows('SELECT * FROM m_haigo_tanni')).toEqual([]);
  });

  it('更新は version で守る。同じ version の 2 回目は 409 で、最新の内容と単位量を出す', async () => {
    await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211' }, { cookie });
    const edit = await text(await get(w.app, '/master/haigo?no=A04163', cookie));
    expect(inputValue(edit, 'version')).toBe('1');
    expect([4, 5, 6].map((n) => inputValue(edit, `hiritsu_${n}`))).toEqual(['40.0', '35.0', '25.0']);
    expect(inputValue(edit, 'haigo_ryo_4')).toBe('843');

    const body = { ...A04163, ...tanniMae, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211', version: '1' };
    expect((await post(w.app, '/master/haigo/A04163', { ...body, yobikata: '先の人' }, { cookie })).status).toBe(303);
    const late = await post(w.app, '/master/haigo/A04163', { ...body, yobikata: '後の人' }, { cookie });
    const page = await text(late);
    expect(late.status).toBe(409);
    expect(inputValue(page, 'yobikata')).toBe('先の人');
    expect(page).toMatch(/<dt>呼び方<\/dt><dd>後の人<\/dd>/);
    expect(inputValue(page, 'version')).toBe('2');
    expect(rows('SELECT yobikata, version FROM m_haigo')).toEqual([{ yobikata: '先の人', version: 2 }]);
  });

  it('H-10 上段だけ直して登録できる (登録済みの値から変えていない。前の版から移した配合)', async () => {
    await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211' }, { cookie });
    w.db.prepare("UPDATE m_haigo_tanni SET tanni_ryo = '340' WHERE bin_no = 4").run();
    const page = await text(await get(w.app, '/master/haigo?no=A04163', cookie));
    const sent = Object.fromEntries(['haigo_no', 'yobikata', 'yoseki_warimashi', 'hiritsu_4', 'hiritsu_5', 'hiritsu_6', 'haigo_ryo_4', 'haigo_ryo_5', 'haigo_ryo_6', 'tanni_ryo_4', 'tanni_ryo_5', 'tanni_ryo_6', 'version'].map((n) => [n, inputValue(page, n) ?? '']));
    expect(sent['tanni_ryo_4']).toBe('340');

    const res = await post(w.app, '/master/haigo/A04163', { ...sent, yobikata: '上段だけ直す', yuko: 'on' }, { cookie });
    expect(res.status).toBe(303);
    expect(rows('SELECT yobikata FROM m_haigo')).toEqual([{ yobikata: '上段だけ直す' }]);
  });

  it('H-14 (暫定) 未使用のビンの単位量は消えない。H-12 出荷実績がある配合の配合表単位量は空欄にできない', async () => {
    await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211' }, { cookie });
    w.db.prepare('UPDATE m_bin SET shiyo = 0 WHERE bin_no = 6').run();
    const keep = { ...A04163, hiritsu_4: '50', hiritsu_5: '50', haigo_ryo_4: '843', haigo_ryo_5: '', tanni_ryo_4: '422', tanni_ryo_5: '421', version: '1' };
    expect((await post(w.app, '/master/haigo/A04163', keep, { cookie })).status).toBe(303);
    expect(rows('SELECT tanni_ryo FROM m_haigo_tanni WHERE bin_no = 6')).toEqual([{ tanni_ryo: '211' }]);

    w.db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', 'a', 'b')").run();
    seedShukka(w.db, true);
    const blank = { ...A04163, haigo_ryo_4: '', haigo_ryo_5: '', version: '2' };
    const res = await post(w.app, '/master/haigo/A04163', blank, { cookie });
    expect(res.status).toBe(409);
    expect(await text(res)).toContain('出荷実績（1 件）で使われているため、配合表単位量を削除できません');
    expect(rows('SELECT bin_no FROM m_haigo_tanni ORDER BY bin_no')).toEqual([{ bin_no: 4 }, { bin_no: 5 }, { bin_no: 6 }]);
  });

  it('H-8 反映で、表示中の値とも入力した値とも違う値に変わる行があると、前→後を知らせる', async () => {
    const res = await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '340', tanni_ryo_5: '295', tanni_ryo_6: '213', action: 'hanei' }, { cookie });
    const page = await text(res);
    expect(page).toContain('配合表単位量が変わる行があります（陸砂 340→337、海砂 213→211）');
    expect(inputValue(page, 'tanni_ryo_4')).toBe('337');
  });

  it('H-15、H-16 使われている配合は削除できない。削除の確認には単位量の件数が出る。消せば単位量も消える', async () => {
    await post(w.app, '/master/haigo', { ...A04163, ...tanniMae, tanni_ryo_4: '337', tanni_ryo_5: '295', tanni_ryo_6: '211' }, { cookie });
    expect(await text(await get(w.app, '/master/haigo?no=A04163', cookie))).toContain('この配合の配合表単位量（3 件）もいっしょに削除します。');

    w.db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', 'a', 'b')").run();
    seedShukka(w.db, false);
    const blocked = await post(w.app, '/master/haigo/A04163/delete', { version: '1' }, { cookie });
    expect(blocked.status).toBe(409);
    expect(await text(blocked)).toContain('この配合は出荷予定（1 件）で使われているため、削除できません。');

    w.db.prepare('DELETE FROM t_yotei').run();
    expect((await post(w.app, '/master/haigo/A04163/delete', { version: '1' }, { cookie })).status).toBe(303);
    expect([rows('SELECT * FROM m_haigo').length, rows('SELECT * FROM m_haigo_tanni').length]).toEqual([0, 0]);
  });
});
