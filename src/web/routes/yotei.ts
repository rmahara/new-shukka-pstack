// G21 出荷予定 (設計書 6.1、6.3)。画面のモードは URL: 新規は ?bi=…、更新は ?bi=…&yotei=001-01。
// 登録・更新・削除は POST で送り、終わったらリダイレクトする。権限は全員 (設計書 7.2)。
import { Hono, type Context } from 'hono';
import type { KekkaError } from '../../domain/kekka.ts';
import { parseShukkaBi, type ShukkaBi } from '../../domain/primitives.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { parseYoteiKoshin, parseYoteiShinki, shukkaBiField } from '../../domain/rules/yotei.ts';
import { formatYotei, nihonBi, parseYoteiKey, type YoteiKey } from '../../domain/shukka-key.ts';
import { listHaigo } from '../../usecase/haigo.ts';
import { listKeiyaku } from '../../usecase/keiyaku.ts';
import { createYotei, deleteYotei, findYotei, hasYotei, listYotei, saishinYoteiBi, updateYotei } from '../../usecase/yotei.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { readForm, yoteiToValues } from '../forms/values.ts';
import { failureErrors, failureState, failureStatus, FORM, parseVersion } from '../respond.ts';
import { emptyState, type FormState } from '../views/form.ts';
import { yoteiListUrl, yoteiPage, yoteiUrl } from '../views/yotei.ts';

const WHAT = 'この予定';

type Status = 200 | 404 | 409 | 422;

export function yoteiRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();

  /** 出荷日の初期値。今日の予定があれば今日、なければ予定がある最新の日 (予定が 1 件もなければ今日。01 §1.1) */
  const defaultBi = (): ShukkaBi => {
    const today = nihonBi(deps.now());
    return hasYotei(db, today) ? today : (saishinYoteiBi(db) ?? today);
  };

  const shinki = (bi: string): FormValues => ({ shukka_bi: bi, yotei_suryo: '', kaishi_jikoku: '', biko: '' });

  const render = (c: Context<Env>, bi: ShukkaBi, state: FormState, selected: YoteiKey | null, status: Status = 200) =>
    c.html(yoteiPage({ user: c.get('user'), flash: takeFlash(c), bi, rows: listYotei(db, bi), state, selected, keiyaku: listKeiyaku(db), haigo: listHaigo(db) }), status);

  // 更新と削除の失敗
  const fail = (c: Context<Env>, error: KekkaError, key: YoteiKey, submitted: FormValues | null, version: number) => {
    const row = error.kind === 'nai' ? null : findYotei(db, key);
    const latest = row === null ? null : { values: yoteiToValues(row), version: row.version };
    const { state, isEdit } = failureState(error, { what: WHAT, submitted, version, latest, shinki: shinki(key.shukkaBi) });
    return render(c, key.shukkaBi, state, isEdit ? key : null, failureStatus(error));
  };

  app.get('/', (c) => {
    const raw = c.req.query('bi');
    const given = raw === undefined ? null : shukkaBiField(raw);
    if (given !== null && !given.ok) {
      const bi = defaultBi();
      return render(c, bi, { ...emptyState(shinki(bi)), errors: [{ field: 'bi', message: given.message }] }, null, 422);
    }
    const bi = given?.value ?? defaultBi();
    const yoteiRaw = c.req.query('yotei');
    if (yoteiRaw === undefined) return render(c, bi, emptyState(shinki(bi)), null);
    const key = parseYoteiKey(bi, yoteiRaw);
    const row = key === null ? null : findYotei(db, key);
    if (row === null) return render(c, bi, { ...emptyState(shinki(bi)), errors: [{ field: FORM, message: '選んだ予定はありません。' }] }, null, 404);
    return render(c, bi, { ...emptyState(yoteiToValues(row)), version: row.version }, row.key);
  });

  app.post('/', async (c) => {
    const values = await readForm(c);
    const bi = parseShukkaBi(values['shukka_bi'] ?? '') ?? defaultBi();
    const parsed = parseYoteiShinki(values);
    if (!parsed.ok) return render(c, bi, { ...emptyState(values), errors: parsed.errors }, null, 422);
    const result = createYotei(db, parsed.value);
    if (!result.ok) return render(c, bi, { ...emptyState(values), errors: failureErrors(result.error, WHAT) }, null, failureStatus(result.error));
    setFlash(c, `登録しました（出荷日 ${bi}　出荷No ${formatYotei(result.value)}）。`);
    return c.redirect(yoteiUrl(result.value), 303);
  });

  /** URL の出荷日と予定番号を予定のキーにする。読めなければ null */
  const keyOf = (c: Context<Env>): YoteiKey | null => {
    const bi = parseShukkaBi(c.req.param('bi') ?? '');
    return bi === null ? null : parseYoteiKey(bi, c.req.param('yotei') ?? '');
  };

  app.post('/:bi/:yotei', async (c) => {
    const key = keyOf(c);
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (key === null || version === null) return c.text('Bad Request', 400);
    const parsed = parseYoteiKoshin(values);
    // 出荷日・契約・配合は直せない。送られた値は信じず、登録済みの値を出す
    const row = findYotei(db, key);
    const submitted: FormValues = { ...(row === null ? shinki(key.shukkaBi) : yoteiToValues(row)), yotei_suryo: values['yotei_suryo'] ?? '', kaishi_jikoku: values['kaishi_jikoku'] ?? '', biko: values['biko'] ?? '' };
    if (!parsed.ok) return render(c, key.shukkaBi, { ...emptyState(submitted), version, errors: parsed.errors }, row === null ? null : key, 422);
    const result = updateYotei(db, key, parsed.value, version);
    if (!result.ok) return fail(c, result.error, key, submitted, version);
    setFlash(c, `更新しました（出荷日 ${key.shukkaBi}　出荷No ${formatYotei(key)}）。`);
    return c.redirect(yoteiUrl(key), 303);
  });

  app.post('/:bi/:yotei/delete', async (c) => {
    const key = keyOf(c);
    const version = parseVersion((await readForm(c))['version']);
    if (key === null || version === null) return c.text('Bad Request', 400);
    const result = deleteYotei(db, key, version);
    if (!result.ok) return fail(c, result.error, key, null, version);
    setFlash(c, `削除しました（出荷日 ${key.shukkaBi}　出荷No ${formatYotei(key)}）。`);
    return c.redirect(yoteiListUrl(key.shukkaBi), 303);
  });

  return app;
}
