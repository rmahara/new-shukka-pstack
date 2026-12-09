// G11 契約マスタ (設計書 6.1、6.3)。登録・更新・削除は POST で送り、終わったら一覧の URL へリダイレクトする。
import { Hono, type Context } from 'hono';
import { parseKeiyakuCd, type KeiyakuCd } from '../../domain/primitives.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { parseKeiyaku } from '../../domain/rules/keiyaku.ts';
import type { KekkaError } from '../../domain/kekka.ts';
import { createKeiyaku, deleteKeiyaku, findKeiyaku, listKeiyaku, updateKeiyaku } from '../../usecase/keiyaku.ts';
import { requireCan } from '../auth.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { keiyakuToValues, readForm } from '../forms/values.ts';
import { failureErrors, failureState, failureStatus, FORM, parseVersion } from '../respond.ts';
import { emptyState, type FormState } from '../views/form.ts';
import { keiyakuPage } from '../views/keiyaku.ts';

const LIST_URL = '/master/keiyaku';
const SHINKI: FormValues = { yuko: 'on' };
const WHAT = 'この契約';

type Status = 200 | 404 | 409 | 422;

export function keiyakuRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();
  const edit = requireCan('keiyaku-edit');

  // selected は更新の状態で開いた契約 (null なら新規)
  const render = (c: Context<Env>, state: FormState, selected: string | null, status: Status = 200) =>
    c.html(keiyakuPage({ user: c.get('user'), flash: takeFlash(c), rows: listKeiyaku(db), state, selected }), status);

  const find = (raw: string): ReturnType<typeof findKeiyaku> => {
    const cd = parseKeiyakuCd(raw);
    return cd === null ? null : findKeiyaku(db, cd);
  };

  // 更新と削除の失敗
  const fail = (c: Context<Env>, error: KekkaError, cd: KeiyakuCd, submitted: FormValues | null, version: number) => {
    const row = error.kind === 'nai' ? null : findKeiyaku(db, cd);
    const latest = row === null ? null : { values: keiyakuToValues(row), version: row.version };
    const { state, isEdit } = failureState(error, { what: WHAT, submitted, version, latest, shinki: SHINKI });
    return render(c, state, isEdit ? cd : null, failureStatus(error));
  };

  app.get('/', (c) => {
    const raw = c.req.query('cd');
    if (raw === undefined) return render(c, emptyState(SHINKI), null);
    const row = find(raw);
    if (row === null) return render(c, { ...emptyState(SHINKI), errors: [{ field: FORM, message: '選んだ契約はありません。' }] }, null, 404);
    return render(c, { ...emptyState(keiyakuToValues(row)), version: row.version }, row.keiyakuCd);
  });

  app.post('/', edit, async (c) => {
    const values = await readForm(c);
    const parsed = parseKeiyaku(values);
    if (!parsed.ok) return render(c, { ...emptyState(values), errors: parsed.errors }, null, 422);
    const result = createKeiyaku(db, parsed.value);
    if (!result.ok) return render(c, { ...emptyState(values), errors: failureErrors(result.error, WHAT) }, null, failureStatus(result.error));
    setFlash(c, `登録しました（契約コード ${parsed.value.keiyakuCd}）。`);
    return c.redirect(LIST_URL, 303);
  });

  app.post('/:cd', edit, async (c) => {
    const cd = parseKeiyakuCd(c.req.param('cd'));
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (cd === null || version === null) return c.text('Bad Request', 400);
    const submitted = { ...values, keiyaku_cd: cd };
    const parsed = parseKeiyaku(submitted);
    if (!parsed.ok) return render(c, { ...emptyState(submitted), version, errors: parsed.errors }, cd, 422);
    const result = updateKeiyaku(db, parsed.value, version);
    if (!result.ok) return fail(c, result.error, cd, submitted, version);
    setFlash(c, `更新しました（契約コード ${cd}）。`);
    return c.redirect(LIST_URL, 303);
  });

  app.post('/:cd/delete', edit, async (c) => {
    const cd = parseKeiyakuCd(c.req.param('cd'));
    const version = parseVersion((await readForm(c))['version']);
    if (cd === null || version === null) return c.text('Bad Request', 400);
    const result = deleteKeiyaku(db, cd, version);
    if (!result.ok) return fail(c, result.error, cd, null, version);
    setFlash(c, `削除しました（契約コード ${cd}）。`);
    return c.redirect(LIST_URL, 303);
  });

  return app;
}
