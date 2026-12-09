// G12 配合情報 (設計書 6.4)。「配合表単位量に反映」はサーバーで計算して入力欄に入れて返す (保存しない)。
// 登録のとき、サーバーは送られた配合表単位量が反映の結果と合うかを確かめる (usecase)。
import { Hono, type Context } from 'hono';
import { hanei, haneiHenko } from '../../domain/haigo-hanei.ts';
import type { KekkaError } from '../../domain/kekka.ts';
import { parseHaigoNo, type HaigoNo } from '../../domain/primitives.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { haneiMessage, hyojiSuchi, parseHaigo, parseTanni, TANNI_FIELD, YOSEKI_WARIMASHI_SHOKICHI, type TanniBin } from '../../domain/rules/haigo.ts';
import { createHaigo, deleteHaigo, findHaigo, listHaigo, listTanniBins, storedTanni, tanniKensu, updateHaigo } from '../../usecase/haigo.ts';
import { requireCan } from '../auth.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { haigoToValues, readForm, tanniToValues } from '../forms/values.ts';
import { failureErrors, failureState, failureStatus, FORM, parseVersion } from '../respond.ts';
import { emptyState, type FormState } from '../views/form.ts';
import { haigoPage } from '../views/haigo.ts';

const LIST_URL = '/master/haigo';
const WHAT = 'この配合';
/** 反映の確認に出す行の数 (これより多ければ「など」を付ける。02 H-8) */
const HENKO_MAX_GYO = 3;

type Status = 200 | 404 | 409 | 422;

export function haigoRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();
  const edit = requireCan('haigo-edit');

  const shinki = (bins: readonly TanniBin[]): FormValues => ({ yoseki_warimashi: YOSEKI_WARIMASHI_SHOKICHI, yuko: 'on', ...tanniToValues(bins, new Map()) });

  const render = (c: Context<Env>, bins: readonly TanniBin[], state: FormState, selected: HaigoNo | null, status: Status = 200) =>
    c.html(haigoPage({ user: c.get('user'), flash: takeFlash(c), rows: listHaigo(db), bins, state, selected, tanniKensu: selected === null ? 0 : tanniKensu(db, selected) }), status);

  const latestOf = (no: HaigoNo, bins: readonly TanniBin[]) => {
    const row = findHaigo(db, no);
    return row === null ? null : { values: haigoToValues(row, bins, storedTanni(db, no)), version: row.version };
  };

  const fail = (c: Context<Env>, error: KekkaError, no: HaigoNo, bins: readonly TanniBin[], submitted: FormValues | null, version: number) => {
    const latest = error.kind === 'nai' ? null : latestOf(no, bins);
    const { state, isEdit } = failureState(error, { what: WHAT, submitted, version, latest, shinki: shinki(bins) });
    return render(c, bins, state, isEdit ? no : null, failureStatus(error));
  };

  app.get('/', (c) => {
    const bins = listTanniBins(db);
    const raw = c.req.query('no');
    if (raw === undefined) return render(c, bins, emptyState(shinki(bins)), null);
    const no = parseHaigoNo(raw);
    const row = no === null ? null : findHaigo(db, no);
    if (no === null || row === null) return render(c, bins, { ...emptyState(shinki(bins)), errors: [{ field: FORM, message: '選んだ配合はありません。' }] }, null, 404);
    return render(c, bins, { ...emptyState(haigoToValues(row, bins, storedTanni(db, no))), version: row.version }, no);
  });

  /** 反映。入力した単位量を比率で分けた結果を入力欄に入れて返す。保存しない (02 §3.3) */
  const haneiResponse = (c: Context<Env>, bins: readonly TanniBin[], submitted: FormValues, stored: ReturnType<typeof storedTanni>, version: number | null, selected: HaigoNo | null) => {
    const state = { ...emptyState(submitted), version };
    const tanni = parseTanni(submitted, bins, stored);
    if (!tanni.ok) return render(c, bins, { ...state, errors: tanni.errors }, selected, 422);
    const result = hanei(tanni.value);
    if (!result.ok) return render(c, bins, { ...state, errors: [{ field: 'tanni', message: haneiMessage(result.error) }] }, selected, 422);
    const ketaByBin = new Map(bins.map((b) => [b.binNo, b] as const));
    const values = { ...submitted, ...Object.fromEntries(result.kekka.map((k) => [TANNI_FIELD.tanniRyo(k.binNo), hyojiSuchi(k.tanniRyo, ketaByBin.get(k.binNo)?.keta ?? 0)])) };
    const henko = haneiHenko(tanni.value, result.kekka);
    const gyo = henko.slice(0, HENKO_MAX_GYO).map((h) => `${ketaByBin.get(h.binNo)?.zairyoMei ?? h.binNo} ${hyojiSuchi(h.mae, ketaByBin.get(h.binNo)?.keta ?? 0)}→${h.ato === null ? '空欄' : hyojiSuchi(h.ato, ketaByBin.get(h.binNo)?.keta ?? 0)}`);
    const notice = henko.length > 0 ? `配合表単位量が変わる行があります（${gyo.join('、')}${henko.length > HENKO_MAX_GYO ? ' など' : ''}）。確認して「登録」を押してください。` : null;
    return render(c, bins, { ...state, values, notice }, selected);
  };

  app.post('/', edit, async (c) => {
    const values = await readForm(c);
    const bins = listTanniBins(db);
    if (values['action'] === 'hanei') return haneiResponse(c, bins, values, new Map(), null, null);
    const haigo = parseHaigo(values);
    const tanni = parseTanni(values, bins, new Map());
    if (!haigo.ok || !tanni.ok) {
      return render(c, bins, { ...emptyState(values), errors: [...(haigo.ok ? [] : haigo.errors), ...(tanni.ok ? [] : tanni.errors)] }, null, 422);
    }
    const result = createHaigo(db, haigo.value, tanni.value);
    if (!result.ok) return render(c, bins, { ...emptyState(values), errors: failureErrors(result.error, WHAT) }, null, failureStatus(result.error));
    setFlash(c, `登録しました（配合番号 ${haigo.value.haigoNo}）。`);
    return c.redirect(LIST_URL, 303);
  });

  app.post('/:no', edit, async (c) => {
    const no = parseHaigoNo(c.req.param('no'));
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (no === null || version === null) return c.text('Bad Request', 400);
    const bins = listTanniBins(db);
    const stored = storedTanni(db, no);
    const submitted = { ...values, haigo_no: no };
    if (values['action'] === 'hanei') return haneiResponse(c, bins, submitted, stored, version, no);
    const haigo = parseHaigo(submitted);
    const tanni = parseTanni(submitted, bins, stored);
    if (!haigo.ok || !tanni.ok) {
      return render(c, bins, { ...emptyState(submitted), version, errors: [...(haigo.ok ? [] : haigo.errors), ...(tanni.ok ? [] : tanni.errors)] }, no, 422);
    }
    const result = updateHaigo(db, haigo.value, tanni.value, version);
    if (!result.ok) return fail(c, result.error, no, bins, submitted, version);
    setFlash(c, `更新しました（配合番号 ${no}）。`);
    return c.redirect(LIST_URL, 303);
  });

  app.post('/:no/delete', edit, async (c) => {
    const no = parseHaigoNo(c.req.param('no'));
    const version = parseVersion((await readForm(c))['version']);
    if (no === null || version === null) return c.text('Bad Request', 400);
    const result = deleteHaigo(db, no, version);
    if (!result.ok) return fail(c, result.error, no, listTanniBins(db), null, version);
    setFlash(c, `削除しました（配合番号 ${no}）。`);
    return c.redirect(LIST_URL, 303);
  });

  return app;
}
