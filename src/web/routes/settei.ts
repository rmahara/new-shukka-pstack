// G14 設定 (設計書 6.1、7.2)。見るだけは全員 (利用者の決定)、保存は管理者だけ。帳票の出力条件の画面では保存しない (設計書 0.2 の 4)。
import { Hono, type Context } from 'hono';
import { can } from '../../domain/auth-policy.ts';
import { parseSettei } from '../../domain/rules/settei.ts';
import { getSettei, updateSettei } from '../../usecase/settei.ts';
import { requireCan } from '../auth.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { readForm, setteiToValues } from '../forms/values.ts';
import { failureState, failureStatus, parseVersion } from '../respond.ts';
import { emptyState, type FormState } from '../views/form.ts';
import { setteiPage } from '../views/settei.ts';

const URL_SETTEI = '/admin/settei';

export function setteiRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();

  const render = (c: Context<Env>, state: FormState, status: 200 | 404 | 409 | 422 = 200) => {
    const user = c.get('user');
    return c.html(setteiPage({ user, flash: takeFlash(c), state, canEdit: can(user.role, 'settei-edit') }), status);
  };

  app.get('/', requireCan('settei-view'), (c) => {
    const s = getSettei(db);
    return render(c, { ...emptyState(setteiToValues(s)), version: s.version });
  });

  app.post('/', requireCan('settei-edit'), async (c) => {
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (version === null) return c.text('Bad Request', 400);
    const parsed = parseSettei(values);
    if (!parsed.ok) return render(c, { ...emptyState(values), version, errors: parsed.errors }, 422);
    const result = updateSettei(db, parsed.value, version);
    if (!result.ok) {
      const s = getSettei(db);
      const { state } = failureState(result.error, { what: '設定', submitted: values, version, latest: { values: setteiToValues(s), version: s.version }, shinki: {} });
      return render(c, state, failureStatus(result.error));
    }
    setFlash(c, '保存しました。');
    return c.redirect(URL_SETTEI, 303);
  });

  return app;
}
