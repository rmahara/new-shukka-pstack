// 通しの確認 (設計書 9 章 P8) のシナリオ。HTTP だけで、ログイン → マスタ → 予定 → 実績 → 動荷重 → 帳票の PDF → 削除の連動 → 権限 → ログアウトを通す。
// 送り先 (app.request() か実サーバー) と DB の写しは呼ぶ側が渡す。DB は読むだけ (書くのは HTTP の先のアプリだけ)。
// 使う契約・配合・ビンは、移行したサンプル DB にも、小さな架空データにもあるもの (ビン 1 砕石、4 陸砂、7 水、8 セメント、桁は 0・0・1・0)。
import type Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { Browser, inputsByPrefix, inputValue } from './browser.ts';
import { checkNewDbConsistency } from '../migrate/compare.ts';
import { extractPdfText } from '../pdf/pdf-text.ts';

export type Credentials = { readonly loginId: string; readonly password: string };

export type ScenarioContext = {
  readonly browser: () => Browser;
  readonly db: Database.Database;
  readonly admin: Credentials;
  readonly ippan: Credentials;
  /** ログインの失敗でロックされる専用の利用者 (管理者を巻き込まないため) */
  readonly lockUser: Credentials;
  /** すでに予定がある出荷日 (出荷No の続きを確かめる) と、何もない出荷日 */
  readonly existingDay: string;
  readonly freshDay: string;
};

export type Step = (title: string, run: () => Promise<void>) => Promise<void>;

/** 順に走らせ、失敗したら、どの段階かを誤りの文に足して投げ直す。onDone は段階が通るたびに呼ぶ */
export const sequentialStep = (onDone: (title: string) => void = () => undefined): Step => async (title, run) => {
  try {
    await run();
  } catch (error) {
    if (error instanceof Error) error.message = `[${title}] ${error.message}`;
    throw error;
  }
  onDone(title);
};

const pad = (n: number, width: number): string => String(n).padStart(width, '0');
const text = (res: Response): Promise<string> => res.text();
const count = (db: Database.Database, sql: string, ...p: (string | number)[]): number => (db.prepare(sql).get(...p) as { c: number }).c;
const rows = (db: Database.Database, sql: string, ...p: (string | number)[]): unknown[] => db.prepare(sql).all(...p);

function expectStatus(res: Response, status: number, what: string): void {
  assert.equal(res.status, status, `${what}: 期待 ${status}、実際 ${res.status} (${res.headers.get('location') ?? ''})`);
}

/** 303 の Location (パスとクエリー) */
function redirectTo(res: Response, what: string): URL {
  expectStatus(res, 303, what);
  return new URL(res.headers.get('location') ?? '', 'http://x');
}

async function login(b: Browser, who: Credentials): Promise<void> {
  expectStatus(await b.post('/login', { login_id: who.loginId, password: who.password }), 303, `ログイン ${who.loginId}`);
}

const PLAN = { quantity: '10', start: '08:00' } as const;

/** 配合 E2EH1 の登録。反映 (サーバーが配合表単位量を計算) の結果をそのまま登録に使う (設計書 8 章 No.38) */
async function registerHaigo(b: Browser): Promise<void> {
  const base = {
    haigo_no: 'e2eh1', yobikata: '通し確認 24-18-20', yobi_kyodo: '24', slump: '18', saidai_sunpo: '20', cement_shurui: '', yoseki_warimashi: '1.015', biko: '',
    saikotsuzai_ritsu: '', yuko: 'on', hiritsu_4: '100', haigo_ryo_4: '800', haigo_ryo_7: '170.0', haigo_ryo_8: '300', haigo_ryo_1: '900',
  };
  const hanei = await b.post('/master/haigo', { ...base, action: 'hanei' });
  expectStatus(hanei, 200, '配合の反映');
  const page = await text(hanei);
  const tanni = Object.fromEntries([...inputsByPrefix(page, 'tanni_ryo_')].map(([n, v]) => [`tanni_ryo_${n}`, v]));
  assert.equal(tanni['tanni_ryo_8'], '300', 'セメントの配合表単位量');
  expectStatus(await b.post('/master/haigo', { ...base, ...tanni, action: 'toroku' }), 303, '配合の登録');
}

/** 動荷重の入力 (配合 E2EH1 の単位量 ×練量 2.00 に近い値)。骨材 (陸砂) だけ表面水率がある */
const batchValues = (o: Record<string, string>): Record<string, string> => ({
  keiryo_jikoku: '08:30', neri_ryo: '2.00', settei_8: '600', keiryo_8: '601', settei_7: '340.0', keiryo_7: '338.5',
  settei_4: '1600', keiryo_4: '1596', hyomensui_4: '2.5', settei_1: '1800', keiryo_1: '1805', ...o,
});

export async function runScenario(ctx: ScenarioContext, step: Step): Promise<void> {
  const { db, existingDay: dayA, freshDay: dayB } = ctx;
  const admin = ctx.browser();
  const ippan = ctx.browser();
  let yotei1 = '';
  let yotei2 = '';
  const denpyo: string[] = [];
  const batchKeys: string[] = [];
  const addedKey = (day: string): { no: number } => ({ no: count(db, 'SELECT COALESCE(MAX(shukka_no), 0) AS c FROM t_shukka WHERE shukka_bi = ?', day) + 1 });

  await step('未ログインはログイン画面へ戻される。ログインの失敗はメッセージだけで、IDの存在を教えない', async () => {
    const anon = ctx.browser();
    for (const path of ['/', '/shukka/yotei', '/master/bin', '/report/tanniryo', '/shukka/jisseki/2026-12-01/001-01-01/nonyusho.pdf']) {
      assert.equal(redirectTo(await anon.get(path), path).pathname, '/login', path);
    }
    const bad = await anon.post('/login', { login_id: ctx.admin.loginId, password: 'wrong-password-xx' });
    const none = await anon.post('/login', { login_id: 'no-such-user', password: 'wrong-password-xx' });
    expectStatus(bad, 401, '誤ったパスワード');
    expectStatus(none, 401, '存在しない ID');
    const noValue = async (r: Response): Promise<string> => (await text(r)).replace(/value="[^"]*"/, "");
    assert.equal(await noValue(bad), await noValue(none), "メッセージは ID の有無で変わらない");
    expectStatus(await anon.post('/shukka/yotei', { shukka_bi: dayA }), 303, '未ログインの POST'); // ログイン画面へ。何も書かれない
  });

  await step('ログインの失敗が 5 回続くと、正しいパスワードでも入れない', async () => {
    const b = ctx.browser();
    for (let i = 0; i < 5; i++) expectStatus(await b.post('/login', { login_id: ctx.lockUser.loginId, password: `wrong-password-${i}` }), 401, `失敗 ${i + 1}`);
    expectStatus(await b.post('/login', { login_id: ctx.lockUser.loginId, password: ctx.lockUser.password }), 401, 'ロック中の正しいパスワード');
  });

  await step('管理者のログインとメニュー。セッションのクッキーは HttpOnly と SameSite を持つ', async () => {
    const res = await admin.post('/login', { login_id: ctx.admin.loginId, password: ctx.admin.password });
    const cookie = res.headers.getSetCookie().find((l) => l.startsWith('shukka_session=')) ?? '';
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.equal(redirectTo(res, 'ログイン').pathname, '/');
    const menu = await admin.get('/');
    expectStatus(menu, 200, 'メニュー');
    assert.match(await text(menu), /出荷予定/);
  });

  await step('マスタ: 契約を登録・更新する。古い version の更新は 409 (kyogo)', async () => {
    const k = { keiyaku_cd: 'e2e1', sekosha_mei: '通し確認建設', genba_mei: '通し確認現場', genba_jusho: '', tel: '', biko: '', yuko: 'on' };
    expectStatus(await admin.post('/master/keiyaku', k), 303, '契約の登録');
    assert.deepEqual(rows(db, "SELECT keiyaku_cd, version FROM m_keiyaku WHERE keiyaku_cd = 'E2E1'"), [{ keiyaku_cd: 'E2E1', version: 1 }]);
    expectStatus(await admin.post('/master/keiyaku/E2E1', { ...k, genba_mei: '通し確認現場(更新)', version: '1' }), 303, '契約の更新');
    expectStatus(await admin.post('/master/keiyaku/E2E1', { ...k, genba_mei: '遅れた更新', version: '1' }), 409, '古い version');
    assert.deepEqual(rows(db, "SELECT genba_mei, version FROM m_keiyaku WHERE keiyaku_cd = 'E2E1'"), [{ genba_mei: '通し確認現場(更新)', version: 2 }]);
    expectStatus(await admin.post('/master/keiyaku', k), 422, '同じコードの登録');
  });

  await step('マスタ: 配合を反映 → 登録し、2 件目 (単位量なし) も登録する。ビンを更新する', async () => {
    await registerHaigo(admin);
    expectStatus(await admin.post('/master/haigo', {
      haigo_no: 'E2EH2', yobikata: '通し確認 2 件目', yoseki_warimashi: '1.015', yuko: 'on',
    }), 303, '単位量なしの配合');
    assert.equal(count(db, "SELECT COUNT(*) AS c FROM m_haigo_tanni WHERE haigo_no = 'E2EH1'"), 4,'配合表単位量 (砕石・陸砂・水・セメント)');

    const bin = await text(await admin.get('/master/bin?no=7'));
    const version = inputValue(bin, 'version') ?? '';
    const values = { bin_no: '7', zairyo_kbn: '3', zairyo_mei: '上水道水(通し)', keiryo_keta: '1', shiyo: 'on', bin_kigo: inputValue(bin, 'bin_kigo') ?? '', version };
    expectStatus(await admin.post('/master/bin/7', values), 303, 'ビンの更新');
    assert.deepEqual(rows(db, 'SELECT zairyo_mei, version FROM m_bin WHERE bin_no = 7'), [{ zairyo_mei: '上水道水(通し)', version: Number(version) + 1 }]);
  });

  await step('出荷予定: 出荷No は最大 + 1。同じ契約の 2 件目は同じ出荷No の枝番 2。別の日は 1 から', async () => {
    const next = addedKey(dayA).no;
    const r1 = redirectTo(await admin.post('/shukka/yotei', { shukka_bi: dayA, keiyaku_cd: 'E2E1', haigo_no: 'E2EH1', yotei_suryo: PLAN.quantity, kaishi_jikoku: PLAN.start, biko: '通し' }), '予定 1');
    yotei1 = r1.searchParams.get('yotei') ?? '';
    assert.equal(yotei1, `${pad(next, 3)}-01`);
    const r2 = redirectTo(await admin.post('/shukka/yotei', { shukka_bi: dayA, keiyaku_cd: 'E2E1', haigo_no: 'E2EH2', yotei_suryo: '5', kaishi_jikoku: '09:00', biko: '' }), '予定 2');
    yotei2 = r2.searchParams.get('yotei') ?? '';
    assert.equal(yotei2, `${pad(next, 3)}-02`);
    const r3 = redirectTo(await admin.post('/shukka/yotei', { shukka_bi: dayB, keiyaku_cd: 'E2E1', haigo_no: 'E2EH1', yotei_suryo: '3', kaishi_jikoku: '07:30', biko: '' }), '別の日の予定');
    assert.equal(r3.searchParams.get('yotei'), '001-01');
    expectStatus(await admin.post('/shukka/yotei', { shukka_bi: dayA, keiyaku_cd: 'E2E1', haigo_no: 'E2EH1', yotei_suryo: '1', kaishi_jikoku: '10:00', biko: '' }), 422, '同じ契約・同じ配合の重複');
    const list = await text(await admin.get(`/shukka/yotei?bi=${dayA}`));
    assert.ok(list.includes(yotei1) && list.includes(yotei2), '一覧に出る');
  });

  await step('出荷実績: 伝票No と当日伝票累計台数は最大 + 1。予定ごとの累計台数も続く', async () => {
    const tojitsu = count(db, 'SELECT COALESCE(MAX(tojitsu_ruikei_daisu), 0) AS c FROM t_jisseki WHERE shukka_bi = ?', dayA);
    const post = async (yotei: string, o: Record<string, string> = {}) => redirectTo(await admin.post('/shukka/jisseki', { shukka_bi: dayA, yotei, sha_ban: '1234', seizo_ryo: '2.00', hatsu_jikoku: '08:10', ...o }), `実績 ${yotei}`).searchParams.get('denpyo') ?? '';
    denpyo.push(await post(yotei1), await post(yotei1, { sha_ban: '5678', hatsu_jikoku: '08:40' }), await post(yotei2, { seizo_ryo: '1.50' }));
    assert.deepEqual(denpyo, [`${yotei1}-01`, `${yotei1}-02`, `${yotei2}-01`]);
    assert.deepEqual(rows(db, 'SELECT tojitsu_ruikei_daisu AS t FROM t_jisseki WHERE shukka_bi = ? AND tojitsu_ruikei_daisu > ? ORDER BY 1', dayA, tojitsu), [1, 2, 3].map((i) => ({ t: tojitsu + i })));
    expectStatus(await admin.post('/shukka/jisseki', { shukka_bi: dayA, yotei: yotei1, sha_ban: '', seizo_ryo: 'abc', hatsu_jikoku: '25:00' }), 422, '入力の誤り (まとめて返す)');
    const update = await text(await admin.get(`/shukka/jisseki?bi=${dayA}&denpyo=${denpyo[0]}`));
    expectStatus(await admin.post(`/shukka/jisseki/${dayA}/${denpyo[0]}`, { sha_ban: '1234', seizo_ryo: '2.00', hatsu_jikoku: '08:15', version: inputValue(update, 'version') ?? '' }), 303, '実績の更新');
  });

  await step('動荷重: バッチの初期値は最大 + 1。更新は version で守る。骨材以外の表面水率は入力の誤り', async () => {
    const ruikei = count(db, 'SELECT COALESCE(MAX(ruikei_batch_no), 0) AS c FROM t_batch WHERE shukka_bi = ?', dayA);
    const page = await text(await admin.get(`/shukka/dokaju?bi=${dayA}&denpyo=${denpyo[0]}`));
    assert.equal(inputValue(page, 'batch_no'), '1');
    assert.equal(inputValue(page, 'ruikei_batch_no'), String(ruikei + 1));
    const post = async (d: string, no: number, o: Record<string, string> = {}) => {
      const ruikeiNo = count(db, 'SELECT COALESCE(MAX(ruikei_batch_no), 0) AS c FROM t_batch WHERE shukka_bi = ?', dayA) + 1;
      const res = await admin.post('/shukka/dokaju', { shukka_bi: dayA, denpyo: d, batch_no: String(no), ruikei_batch_no: String(ruikeiNo), ...batchValues(o) });
      return redirectTo(res, `バッチ ${d}-${no}`).searchParams.get('batch') ?? '';
    };
    batchKeys.push(await post(denpyo[0] ?? '', 1), await post(denpyo[0] ?? '', 2, { keiryo_jikoku: '08:45' }), await post(denpyo[1] ?? '', 1, { keiryo_jikoku: '09:00' }));
    expectStatus(await admin.post('/shukka/dokaju', { shukka_bi: dayA, denpyo: denpyo[0] ?? '', batch_no: '3', ruikei_batch_no: String(ruikei + 4), ...batchValues({ hyomensui_8: '1.0' }) }), 422, 'セメントの表面水率');
    expectStatus(await admin.post('/shukka/dokaju', { shukka_bi: dayA, denpyo: denpyo[0] ?? '', batch_no: '3', ruikei_batch_no: String(ruikei + 1), ...batchValues({}) }), 422, '当日累計バッチ数の重なり');
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM t_batch WHERE shukka_bi = ?', dayA), ruikei + 3);

    const edit = await text(await admin.get(`/shukka/dokaju?bi=${dayA}&batch=${batchKeys[0]}`));
    const version = inputValue(edit, 'version') ?? '';
    const update = { ruikei_batch_no: String(ruikei + 1), ...batchValues({ neri_ryo: '2.10', keiryo_8: '602' }), version };
    expectStatus(await admin.post(`/shukka/dokaju/${dayA}/${batchKeys[0]}`, update), 303, 'バッチの更新');
    expectStatus(await admin.post(`/shukka/dokaju/${dayA}/${batchKeys[0]}`, update), 409, '古い version のバッチの更新');
    const [no, edaban, ruikeiDaisu, batchNo] = (batchKeys[0] ?? '').split('-').map(Number);
    assert.deepEqual(
      rows(db, 'SELECT m.keiryo_chi AS keiryo, b.neri_ryo AS neri, b.version AS v FROM t_batch b JOIN t_batch_meisai m USING (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no) WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ? AND batch_no = ? AND m.bin_no = 8', dayA, no ?? 0, edaban ?? 0, ruikeiDaisu ?? 0, batchNo ?? 0),
      [{ keiryo: '602', neri: '2.1', v: 2 }],
    );
  });

  const query = (o: Record<string, string> = {}): string => new URLSearchParams({
    bi_from: dayA, bi_to: dayA, no_from: denpyo[0] ?? '', no_to: denpyo[1] ?? '', kijun_inji: 'on',
    hantei_kijun_1: '1', hantei_kijun_2: '2', hantei_kijun_3: '1', hantei_kijun_4: '3', hantei_kijun_5: '3', hantei_kijun_6: '3', sa_keta: '0', ...o,
  }).toString();

  await step('帳票: 単位量計量印字記録の PDF と納入書の PDF。基準を変えても設定は変わらない', async () => {
    const before = rows(db, 'SELECT * FROM m_settei');
    const preview = await admin.get(`/report/tanniryo/preview?${query({ hantei_kijun_1: '9' })}`);
    expectStatus(preview, 200, 'プレビュー');
    assert.deepEqual(rows(db, 'SELECT * FROM m_settei'), before, 'プレビューで設定が変わった');

    const pdf = await admin.get(`/report/tanniryo.pdf?${query()}`);
    expectStatus(pdf, 200, '印字記録の PDF');
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.match(pdf.headers.get('content-disposition') ?? '', /^inline; filename="report\.pdf"; filename\*=UTF-8''[A-Za-z0-9%._-]+$/);
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
    const body = await extractPdfText(bytes);
    const all = body.pages.join('\n');
    assert.match(all, /通し確認建設/);
    assert.ok(all.includes('通し確認現場(更新)'), '更新した現場名が印字される (帳票は今のマスタで作り直す)');
    assert.ok(all.includes(denpyo[0]?.slice(0, 6) ?? '?'), '出荷No');

    const nonyusho = await admin.get(`/shukka/jisseki/${dayA}/${denpyo[0]}/nonyusho.pdf?save=1`);
    expectStatus(nonyusho, 200, '納入書の PDF');
    assert.match(nonyusho.headers.get('content-disposition') ?? '', /^attachment; filename="report\.pdf"; filename\*=UTF-8''/);
    const nbytes = new Uint8Array(await nonyusho.arrayBuffer());
    assert.equal(new TextDecoder().decode(nbytes.slice(0, 5)), '%PDF-');
    assert.match((await extractPdfText(nbytes)).pages.join('\n'), /通し確認建設/);
    expectStatus(await admin.get(`/shukka/jisseki/${dayA}/${denpyo[0]}/nonyusho`), 200, '納入書のプレビュー');
    expectStatus(await admin.get(`/shukka/jisseki/${dayA}/999-99-99/nonyusho.pdf`), 404, 'ない伝票の納入書');
    expectStatus(await admin.get(`/report/tanniryo.pdf?${query({ bi_from: '2026-02-30' })}`), 422, '誤った出荷日');
  });

  await step('整合 (SQL): 外部キー違反なし、integrity_check、出荷No・枝番・伝票No・当日累計に欠番も重なりもない', async () => {
    assert.deepEqual(checkNewDbConsistency(db), []);
    assert.deepEqual(rows(db, 'PRAGMA foreign_key_check'), []);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM (SELECT shukka_bi, tojitsu_ruikei_daisu FROM t_jisseki GROUP BY 1, 2 HAVING COUNT(*) > 1)'), 0);
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM (SELECT shukka_bi, ruikei_batch_no FROM t_batch GROUP BY 1, 2 HAVING COUNT(*) > 1)'), 0);
  });

  await step('権限: 一般は日々の業務と帳票ができ、ビンと設定は見るだけ。管理者は設定を直せる', async () => {
    await login(ippan, ctx.ippan);
    for (const path of ['/shukka/yotei', '/shukka/jisseki', '/shukka/dokaju', '/master/keiyaku', '/master/haigo', '/master/bin', '/admin/settei', '/report/tanniryo']) expectStatus(await ippan.get(path), 200, `一般 GET ${path}`);
    expectStatus(await ippan.get(`/report/tanniryo.pdf?${query()}`), 200, '一般の帳票');
    const bin = await text(await ippan.get('/master/bin?no=7'));
    const sent = { bin_no: '7', zairyo_kbn: '3', zairyo_mei: '一般が直した', keiryo_keta: '1', shiyo: 'on', bin_kigo: inputValue(bin, 'bin_kigo') ?? '', version: inputValue(bin, 'version') ?? '' };
    expectStatus(await ippan.post('/master/bin/7', sent), 403, '一般のビン更新');
    expectStatus(await ippan.post('/master/bin/7/delete', { version: sent.version }), 403, '一般のビン削除');
    expectStatus(await ippan.post('/master/bin', { ...sent, bin_no: '13' }), 403, '一般のビン登録');
    const settei = await text(await ippan.get('/admin/settei'));
    const setteiValues = Object.fromEntries(['kaisha_mei', 'kojo_mei', 'hantei_kijun_1', 'hantei_kijun_2', 'hantei_kijun_3', 'hantei_kijun_4', 'hantei_kijun_5', 'hantei_kijun_6', 'version'].map((n) => [n, inputValue(settei, n) ?? '']));
    const sa = /<select[^>]*name="sa_keta"[\s\S]*?<option value="(\d)" selected/.exec(settei)?.[1] ?? inputValue(settei, 'sa_keta') ?? '0';
    expectStatus(await ippan.post('/admin/settei', { ...setteiValues, sa_keta: sa, kaisha_mei: '一般が直した' }), 403, '一般の設定更新');
    assert.notEqual((rows(db, 'SELECT kaisha_mei FROM m_settei')[0] as { kaisha_mei: string }).kaisha_mei, '一般が直した');
    assert.equal(rows(db, 'SELECT zairyo_mei FROM m_bin WHERE bin_no = 7').length, 1);
    expectStatus(await ippan.post('/master/keiyaku', { keiyaku_cd: 'e2e2', sekosha_mei: '一般の登録', genba_mei: '現場', yuko: 'on' }), 303, '一般の契約登録');
    expectStatus(await admin.post('/admin/settei', { ...setteiValues, sa_keta: sa, kaisha_mei: '通し確認会社' }), 303, '管理者の設定更新');
    assert.equal((rows(db, 'SELECT kaisha_mei FROM m_settei')[0] as { kaisha_mei: string }).kaisha_mei, '通し確認会社');
  });

  await step('CSRF: 別の出どころ (Origin) の POST は 403 で、何も書かれない', async () => {
    const before = count(db, 'SELECT COUNT(*) AS c FROM t_yotei');
    expectStatus(await admin.post('/shukka/yotei', { shukka_bi: dayB, keiyaku_cd: 'E2E1', haigo_no: 'E2EH2', yotei_suryo: '1', kaishi_jikoku: '10:00', biko: '' }, 'http://evil.example'), 403, '別の Origin');
    expectStatus(await admin.post('/shukka/yotei', { shukka_bi: dayB, keiyaku_cd: 'E2E1', haigo_no: 'E2EH2', yotei_suryo: '1', kaishi_jikoku: '10:00', biko: '' }, null), 403, 'Origin なし');
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM t_yotei'), before);
  });

  await step('削除の連動: 子があるうちは親を消せない (画面でも外部キーでも)。子から順に消すと、親が消せる', async () => {
    const del = async (path: string, version: string): Promise<Response> => admin.post(path, { version });
    const ver = (sql: string, ...p: (string | number)[]): string => String((db.prepare(sql).get(...p) as { version: number }).version);
    const [d1, d2, d3] = denpyo;
    // 実績があれば予定は消せない。バッチがあれば実績は消せない。使われていれば契約・配合・ビンは消せない
    const yoteiVersion = ver('SELECT version FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?', dayA, Number(yotei1.slice(0, 3)), Number(yotei1.slice(4)));
    expectStatus(await del(`/shukka/yotei/${dayA}/${yotei1}/delete`, yoteiVersion), 409, '実績がある予定の削除');
    const jissekiVersion = ver('SELECT version FROM t_jisseki WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ?', dayA, Number((d1 ?? '').slice(0, 3)), Number((d1 ?? '').slice(4, 6)), Number((d1 ?? '').slice(7)));
    expectStatus(await del(`/shukka/jisseki/${dayA}/${d1}/delete`, jissekiVersion), 409, 'バッチがある実績の削除');
    expectStatus(await del('/master/keiyaku/E2E1/delete', ver("SELECT version FROM m_keiyaku WHERE keiyaku_cd = 'E2E1'")), 409, '使われている契約の削除');
    expectStatus(await del('/master/haigo/E2EH1/delete', ver("SELECT version FROM m_haigo WHERE haigo_no = 'E2EH1'")), 409, '使われている配合の削除');
    expectStatus(await del('/master/bin/7/delete', ver('SELECT version FROM m_bin WHERE bin_no = 7')), 409, '使われているビンの削除');

    // 後ろから消す (番号に穴を作らない)
    for (const key of [...batchKeys].reverse()) {
      const [no, edaban, ruikei, batch] = key.split('-').map(Number) as [number, number, number, number];
      const v = ver('SELECT version FROM t_batch WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ? AND batch_no = ?', dayA, no, edaban, ruikei, batch);
      expectStatus(await del(`/shukka/dokaju/${dayA}/${key}/delete`, v), 303, `バッチ ${key} の削除`);
    }
    assert.equal(count(db, 'SELECT COUNT(*) AS c FROM t_batch_meisai WHERE shukka_bi = ? AND shukka_no = ?', dayA, Number((d1 ?? '').slice(0, 3))), 0, '明細も消える');
    for (const key of [d3, d2, d1].map((x) => x ?? '')) {
      const v = ver('SELECT version FROM t_jisseki WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ? AND ruikei_daisu = ?', dayA, Number(key.slice(0, 3)), Number(key.slice(4, 6)), Number(key.slice(7)));
      expectStatus(await del(`/shukka/jisseki/${dayA}/${key}/delete`, v), 303, `実績 ${key} の削除`);
    }
    // 実績が 0 件になっても、予定の枝番・当日の番号は次に使い回されない (旧の仕様。8 章 No.26 は番号を振り直さない)。いったん予定を全部消す
    for (const y of [yotei2, yotei1]) {
      const v = ver('SELECT version FROM t_yotei WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?', dayA, Number(y.slice(0, 3)), Number(y.slice(4)));
      expectStatus(await del(`/shukka/yotei/${dayA}/${y}/delete`, v), 303, `予定 ${y} の削除`);
    }
    assert.equal(count(db, "SELECT COUNT(*) AS c FROM t_shukka WHERE shukka_bi = ? AND keiyaku_cd = 'E2E1'", dayA), 0, '最後の予定を消すと出荷No の行も消える');
    const yotei3 = db.prepare("SELECT version FROM t_yotei WHERE shukka_bi = ? AND shukka_no = 1 AND edaban = 1").get(dayB) as { version: number };
    expectStatus(await del(`/shukka/yotei/${dayB}/001-01/delete`, String(yotei3.version)), 303, '別の日の予定の削除');
    // 親が空になったので、契約・配合が消せる (配合表単位量も消える)
    expectStatus(await del('/master/haigo/E2EH1/delete', ver("SELECT version FROM m_haigo WHERE haigo_no = 'E2EH1'")), 303, '配合の削除');
    expectStatus(await del('/master/haigo/E2EH2/delete', ver("SELECT version FROM m_haigo WHERE haigo_no = 'E2EH2'")), 303, '配合 2 の削除');
    expectStatus(await del('/master/keiyaku/E2E1/delete', ver("SELECT version FROM m_keiyaku WHERE keiyaku_cd = 'E2E1'")), 303, '契約の削除');
    expectStatus(await del('/master/keiyaku/E2E2/delete', ver("SELECT version FROM m_keiyaku WHERE keiyaku_cd = 'E2E2'")), 303, '契約 2 の削除');
    assert.equal(count(db, "SELECT COUNT(*) AS c FROM m_haigo_tanni WHERE haigo_no = 'E2EH1'"), 0);
    expectStatus(await del('/master/keiyaku/E2E1/delete', '1'), 404, 'もうない契約の削除');
    assert.deepEqual(checkNewDbConsistency(db), [], '消したあとも整合している');
  });

  await step('ログアウト: クッキーが消え、古いクッキーを使い回してもログインし直しになる (サーバー側で失効)', async () => {
    const old = admin.cookieHeader();
    const out = await admin.post('/logout', {});
    assert.equal(redirectTo(out, 'ログアウト').pathname, '/login');
    assert.equal(redirectTo(await admin.get('/'), 'ログアウト後').pathname, '/login');
    assert.equal(redirectTo(await ctx.browser().withCookie(old).get('/'), '古いクッキー').pathname, '/login');
    expectStatus(await ctx.browser().withCookie(old.replace(/=[^;]*/, '=forged.value')).get('/'), 303, '偽のクッキー');
  });
}
