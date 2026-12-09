import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, get, inputValue, loginAs, makeWorld, post, type World } from './helpers.ts';
import { seedShukka } from '../usecase/helpers.ts';

let w: World;
let cookie: string;
beforeEach(async () => {
  w = await makeWorld();
  cookie = await loginAs(w, ADMIN);
});

const rows = (sql: string): unknown[] => w.db.prepare(sql).all();
const text = async (res: Response): Promise<string> => res.text();
const K001 = { keiyaku_cd: 'k001', sekosha_mei: '架空建設', genba_mei: '市民ホール', genba_jusho: '架空市1-2-3', tel: '000-111-2222', biko: '', yuko: 'on' };

/** 登録後のリダイレクト先を読んで、1 回だけ出る完了のメッセージを取る */
async function followFlash(res: Response): Promise<string> {
  expect(res.status).toBe(303);
  const flashCookie = res.headers.getSetCookie().find((l) => l.startsWith('shukka_flash='))?.split(';')[0] ?? '';
  const page = await text(await get(w.app, res.headers.get('Location') ?? '/', `${cookie}; ${flashCookie}`));
  return /<div class="flash"[^>]*>([^<]*)</.exec(page)?.[1] ?? '';
}

describe('G11 契約マスタ', () => {
  it('K-1 新規登録 → 完了のメッセージは 1 回だけ。コードは大文字になる。同じコードは上書きせず 422', async () => {
    const res = await post(w.app, '/master/keiyaku', K001, { cookie });
    expect(await followFlash(res)).toBe('登録しました（契約コード K001）。');
    expect(rows('SELECT keiyaku_cd, sekosha_mei, version FROM m_keiyaku')).toEqual([{ keiyaku_cd: 'K001', sekosha_mei: '架空建設', version: 1 }]);
    // 読んだらクッキーは消える
    const again = await get(w.app, '/master/keiyaku', cookie);
    expect(await text(again)).not.toContain('class="flash"');

    const dup = await post(w.app, '/master/keiyaku', { ...K001, sekosha_mei: '上書き' }, { cookie });
    expect(dup.status).toBe(422);
    expect(await text(dup)).toContain('契約コード K001 はすでに登録されています');
    expect(rows('SELECT sekosha_mei FROM m_keiyaku')).toEqual([{ sekosha_mei: '架空建設' }]);
  });

  it('K-3、K-4、K-5 形の誤りは、まとめて 422 で欄の横に出す。入力した値は残る', async () => {
    const res = await post(w.app, '/master/keiyaku', { keiyaku_cd: 'K 1', sekosha_mei: '', genba_mei: '', tel: 'abc', yuko: 'on' }, { cookie });
    const page = await text(res);
    expect(res.status).toBe(422);
    for (const m of ['契約コードは半角英数字とハイフン', '施工者名を入力してください', '現場名を入力してください', '電話は半角数字とハイフン']) expect(page).toContain(m);
    expect(inputValue(page, 'keiyaku_cd')).toBe('K 1');
    expect(rows('SELECT * FROM m_keiyaku')).toEqual([]);
  });

  it('K-2 一覧から選ぶと、その契約の更新の入力欄が出る。コードは読み取り専用。更新できる', async () => {
    await post(w.app, '/master/keiyaku', K001, { cookie });
    const page = await text(await get(w.app, '/master/keiyaku?cd=K001', cookie));
    expect(inputValue(page, 'keiyaku_cd')).toBe('K001');
    expect(page).toMatch(/name="keiyaku_cd"[^>]*readonly/);
    expect(inputValue(page, 'version')).toBe('1');

    const res = await post(w.app, '/master/keiyaku/K001', { ...K001, keiyaku_cd: 'ZZZ', sekosha_mei: '変更後', version: '1' }, { cookie });
    expect(await followFlash(res)).toBe('更新しました（契約コード K001）。');
    expect(rows('SELECT keiyaku_cd, sekosha_mei, version FROM m_keiyaku')).toEqual([{ keiyaku_cd: 'K001', sekosha_mei: '変更後', version: 2 }]);
  });

  it('同じ行を 2 つの version で更新すると、後の方は 409 (kyogo)。最新の内容を入力欄に、送った値を読み取り専用で出す', async () => {
    await post(w.app, '/master/keiyaku', K001, { cookie });
    expect((await post(w.app, '/master/keiyaku/K001', { ...K001, sekosha_mei: '先の人', version: '1' }, { cookie })).status).toBe(303);

    const res = await post(w.app, '/master/keiyaku/K001', { ...K001, sekosha_mei: '後の人', biko: '後の備考', version: '1' }, { cookie });
    const page = await text(res);

    expect(res.status).toBe(409);
    expect(page).toContain('ほかの人が先に更新しました');
    expect(inputValue(page, 'sekosha_mei')).toBe('先の人'); // 最新の内容
    expect(inputValue(page, 'version')).toBe('2');
    expect(page).toMatch(/<dt>施工者名<\/dt><dd>後の人<\/dd>/); // 送った値は読み取り専用
    expect(rows('SELECT sekosha_mei, version FROM m_keiyaku')).toEqual([{ sekosha_mei: '先の人', version: 2 }]);

    // 最新の version で送り直せば更新できる
    expect((await post(w.app, '/master/keiyaku/K001', { ...K001, sekosha_mei: '後の人', version: '2' }, { cookie })).status).toBe(303);
  });

  it('ほかの人が消した契約を更新・削除しようとすると 404 で、新規の入力欄に送った値を戻す', async () => {
    await post(w.app, '/master/keiyaku', K001, { cookie });
    w.db.prepare('DELETE FROM m_keiyaku').run();
    const res = await post(w.app, '/master/keiyaku/K001', { ...K001, version: '1' }, { cookie });
    expect(res.status).toBe(404);
    const page = await text(res);
    expect(page).toContain('この契約はほかの人が削除しました');
    expect(inputValue(page, 'sekosha_mei')).toBe('架空建設');
    expect((await post(w.app, '/master/keiyaku/K001/delete', { version: '1' }, { cookie })).status).toBe(404);
  });

  it('K-6 使われている契約の削除は 409 で件数を出す。K-7 使われていなければ削除できる。version がなければ 400', async () => {
    await post(w.app, '/master/keiyaku', K001, { cookie });
    w.db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    seedShukka(w.db, false);
    const blocked = await post(w.app, '/master/keiyaku/K001/delete', { version: '1' }, { cookie });
    expect(blocked.status).toBe(409);
    expect(await text(blocked)).toContain('この契約は出荷予定（1 件）で使われているため、削除できません。');

    w.db.prepare('DELETE FROM t_yotei').run();
    w.db.prepare('DELETE FROM t_shukka').run();
    expect((await post(w.app, '/master/keiyaku/K001/delete', {}, { cookie })).status).toBe(400);
    expect(await followFlash(await post(w.app, '/master/keiyaku/K001/delete', { version: '1' }, { cookie }))).toBe('削除しました（契約コード K001）。');
    expect(rows('SELECT * FROM m_keiyaku')).toEqual([]);
  });

  it('不正なコードの URL (…/<script>) は 400。選んだ契約がなければ 404', async () => {
    expect((await post(w.app, '/master/keiyaku/%3Cscript%3E', { ...K001, version: '1' }, { cookie })).status).toBe(400);
    expect((await get(w.app, '/master/keiyaku?cd=K999', cookie)).status).toBe(404);
    expect((await get(w.app, '/master/keiyaku?cd=%3Cscript%3Ealert(1)', cookie)).status).toBe(404);
  });
});

describe('XSS: 入力した文字は HTML としてエスケープして出す', () => {
  const evil = '<script>alert(1)</script>"\'><img src=x onerror=alert(2)>';
  const notRaw = (page: string): void => {
    expect(page).not.toContain('<script>alert(1)');
    expect(page).not.toContain('<img src=x');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  };

  it('契約の施工者名・備考は、一覧、入力欄、誤りの再表示のどこでも生の HTML にならない', async () => {
    await post(w.app, '/master/keiyaku', { ...K001, sekosha_mei: evil.slice(0, 50), biko: evil }, { cookie });
    notRaw(await text(await get(w.app, '/master/keiyaku', cookie)));
    const edit = await text(await get(w.app, '/master/keiyaku?cd=K001', cookie));
    notRaw(edit);
    expect(edit).toContain('value="&lt;script&gt;');
    // 誤りの再表示 (電話の誤りで戻る)
    notRaw(await text(await post(w.app, '/master/keiyaku', { ...K001, keiyaku_cd: 'K002', genba_mei: evil.slice(0, 50), tel: 'x' }, { cookie })));
  });

  it('ビンの材料名、配合の呼び方、設定の会社名も同じ', async () => {
    await post(w.app, '/master/bin', { bin_no: '1', zairyo_kbn: '1', zairyo_mei: evil.slice(0, 20), keiryo_keta: '0', shiyo: 'on', bin_kigo: 'C1' }, { cookie });
    await post(w.app, '/master/bin/4', { bin_no: '4', zairyo_kbn: '4', zairyo_mei: '<b>x</b>', keiryo_keta: '0', shiyo: 'on', bin_kigo: 'S1', version: '1' }, { cookie });
    const binPage = await text(await get(w.app, '/master/bin', cookie));
    expect(binPage).not.toContain('<b>x</b>');
    expect(binPage).toContain('&lt;b&gt;x&lt;/b&gt;');

    const haigo = { haigo_no: 'A1', yobikata: evil.slice(0, 30), yoseki_warimashi: '1.015', yuko: 'on' };
    await post(w.app, '/master/haigo', haigo, { cookie });
    notRaw((await text(await get(w.app, '/master/haigo?no=A1', cookie))).replace('alert(1)&lt;/script&gt;', 'alert(1)&lt;/script&gt;'));

    const settei = { version: '1', kaisha_mei: evil.slice(0, 50), kojo_mei: '', hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '0' };
    await post(w.app, '/admin/settei', settei, { cookie });
    notRaw(await text(await get(w.app, '/admin/settei', cookie)));
  });

  it('完了のメッセージ (クッキー経由) もエスケープされる', async () => {
    const page = await text(await get(w.app, '/', `${cookie}; shukka_flash=${encodeURIComponent('<script>alert(1)</script>')}`));
    expect(page).not.toContain('<script>alert(1)');
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });
});

describe('G13 計量ビンマスタ', () => {
  const S4 = { bin_no: '4', zairyo_kbn: '4', zairyo_mei: '陸砂', keiryo_keta: '0', shiyo: 'on', bin_kigo: 'S1' };

  it('B-9 新規の入力欄は「使用する」にチェックが入っている', async () => {
    const page = await text(await get(w.app, '/master/bin', cookie));
    expect(page).toMatch(/name="shiyo" value="on" checked/);
  });

  it('B-1、B-3、B-5 形の誤りは 422。B-2、B-4、B-6 は DB を見て 422', async () => {
    const bad = await post(w.app, '/master/bin', { bin_no: '14', zairyo_kbn: '1', zairyo_mei: 'x', keiryo_keta: '5', bin_kigo: 'ABCDEF' }, { cookie });
    expect(bad.status).toBe(422);
    const page = await text(bad);
    for (const m of ['ビン番号は1〜13', 'ビン記号は半角英数字 5 文字以内', '計量値の小数桁は0〜4']) expect(page).toContain(m);

    expect(await text(await post(w.app, '/master/bin', { ...S4, bin_kigo: 'x1' }, { cookie }))).toContain('ビン番号 4 はすでに登録されています');
    expect(await text(await post(w.app, '/master/bin', { ...S4, bin_no: '7', bin_kigo: 's2' }, { cookie }))).toContain('ビン記号 S2 はほかのビンで使われています');
    const over = await post(w.app, '/master/bin', { ...S4, bin_no: '7', bin_kigo: 'S9' }, { cookie });
    expect(over.status).toBe(422);
    expect(await text(over)).toContain('細骨材のビンは 3 つまで');
  });

  it('登録できる (記号は大文字)。同じ version の 2 回目の更新は 409', async () => {
    const res = await post(w.app, '/master/bin', { bin_no: '1', zairyo_kbn: '1', zairyo_mei: 'セメント', keiryo_keta: '0', shiyo: 'on', bin_kigo: 'c1' }, { cookie });
    expect(await followFlash(res)).toBe('登録しました（ビン番号 1）。');
    expect(rows('SELECT bin_kigo FROM m_bin WHERE bin_no = 1')).toEqual([{ bin_kigo: 'C1' }]);

    expect((await post(w.app, '/master/bin/4', { ...S4, zairyo_mei: '先', version: '1' }, { cookie })).status).toBe(303);
    const late = await post(w.app, '/master/bin/4', { ...S4, zairyo_mei: '後', version: '1' }, { cookie });
    expect(late.status).toBe(409);
    expect(inputValue(await text(late), 'zairyo_mei')).toBe('先');
  });

  it('B-7 使われているビンの小数桁を減らすと、警告を出して保存しない。確認の印つきで送り直すと保存する', async () => {
    w.db.prepare("UPDATE m_bin SET keiryo_keta = 2 WHERE bin_no = 4").run();
    w.db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    w.db.prepare("INSERT INTO m_haigo_tanni (haigo_no, bin_no, tanni_ryo) VALUES ('A04163', 4, '337.25')").run();

    const warn = await post(w.app, '/master/bin/4', { ...S4, keiryo_keta: '0', version: '1' }, { cookie });
    const page = await text(warn);
    expect(warn.status).toBe(200);
    expect(page).toContain('小数桁を減らしても既存のデータは変更されません');
    expect(inputValue(page, 'kakunin')).toBe('1');
    expect(rows('SELECT keiryo_keta FROM m_bin WHERE bin_no = 4')).toEqual([{ keiryo_keta: 2 }]);

    expect((await post(w.app, '/master/bin/4', { ...S4, keiryo_keta: '0', version: '1', kakunin: '1' }, { cookie })).status).toBe(303);
    expect(rows('SELECT keiryo_keta FROM m_bin WHERE bin_no = 4')).toEqual([{ keiryo_keta: 0 }]);
    expect(rows("SELECT tanni_ryo FROM m_haigo_tanni")).toEqual([{ tanni_ryo: '337.25' }]);
  });

  it('B-8 使われているビンの削除は 409。使われていなければ削除できる', async () => {
    w.db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi) VALUES ('A04163', '普通', '1.015')").run();
    w.db.prepare("INSERT INTO m_haigo_tanni (haigo_no, bin_no, tanni_ryo) VALUES ('A04163', 4, '337')").run();
    const blocked = await post(w.app, '/master/bin/4/delete', { version: '1' }, { cookie });
    expect(blocked.status).toBe(409);
    expect(await text(blocked)).toContain('配合表単位量（1 件）で使われているため、削除できません');

    expect((await post(w.app, '/master/bin/5/delete', { version: '1' }, { cookie })).status).toBe(303);
    expect(rows('SELECT bin_no FROM m_bin ORDER BY bin_no')).toEqual([{ bin_no: 4 }, { bin_no: 6 }]);
  });
});

describe('G14 設定', () => {
  const S = { version: '1', kaisha_mei: '架空生コン', kojo_mei: '架空工場', hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1.5', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '1' };

  it('管理者は保存できる。基準 6 つと差の桁を 1 回で更新し、version が上がる', async () => {
    expect(inputValue(await text(await get(w.app, '/admin/settei', cookie)), 'hantei_kijun_2')).toBe('2');
    const res = await post(w.app, '/admin/settei', S, { cookie });
    expect(await followFlash(res)).toBe('保存しました。');
    expect(rows('SELECT hantei_kijun_3, sa_keta, kaisha_mei, version FROM m_settei')).toEqual([{ hantei_kijun_3: '1.5', sa_keta: 1, kaisha_mei: '架空生コン', version: 2 }]);
  });

  it('誤りは 422 で、1 つも保存しない (一部だけ変わらない)。同じ version の 2 回目は 409', async () => {
    const bad = await post(w.app, '/admin/settei', { ...S, hantei_kijun_1: '-1', hantei_kijun_6: 'x', sa_keta: '3' }, { cookie });
    expect(bad.status).toBe(422);
    expect(rows('SELECT hantei_kijun_1, hantei_kijun_6, sa_keta, version FROM m_settei')).toEqual([{ hantei_kijun_1: '1', hantei_kijun_6: '3', sa_keta: 0, version: 1 }]);

    await post(w.app, '/admin/settei', S, { cookie });
    const late = await post(w.app, '/admin/settei', { ...S, hantei_kijun_1: '9' }, { cookie });
    expect(late.status).toBe(409);
    expect(inputValue(await text(late), 'hantei_kijun_1')).toBe('1');
  });
});
