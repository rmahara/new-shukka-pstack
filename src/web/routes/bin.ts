// G13 計量ビンマスタ (設計書 6.1、7.2)。見るだけは全員、編集は管理者 (サーバーで確かめる)。
import { Hono, type Context } from 'hono';
import { can } from '../../domain/auth-policy.ts';
import type { KekkaError } from '../../domain/kekka.ts';
import { parseBinNo, type BinNo } from '../../domain/primitives.ts';
import { parseBin } from '../../domain/rules/bin.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { createBin, deleteBin, findBin, ketaGenshoKeikoku, listBins, updateBin } from '../../usecase/bin.ts';
import { requireCan } from '../auth.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { binToValues, readForm } from '../forms/values.ts';
import { failureErrors, failureState, failureStatus, FORM, parseVersion } from '../respond.ts';
import { binPage } from '../views/bin.ts';
import { emptyState, type FormState } from '../views/form.ts';

const LIST_URL = '/master/bin';
// 新規の初期値は「使用する」にチェックが入った状態 (02 B-9)
const SHINKI: FormValues = { shiyo: 'on', zairyo_kbn: '1', keiryo_keta: '0' };
const WHAT = 'このビン';

type Status = 200 | 404 | 409 | 422;

export function binRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();
  const edit = requireCan('bin-edit');

  const render = (c: Context<Env>, state: FormState, selected: number | null, status: Status = 200, kakunin = false) => {
    const user = c.get('user');
    return c.html(binPage({ user, flash: takeFlash(c), rows: listBins(db), state, selected, canEdit: can(user.role, 'bin-edit'), kakunin }), status);
  };

  const fail = (c: Context<Env>, error: KekkaError, binNo: BinNo, submitted: FormValues | null, version: number) => {
    const row = error.kind === 'nai' ? null : findBin(db, binNo);
    const latest = row === null ? null : { values: binToValues(row), version: row.version };
    const { state, isEdit } = failureState(error, { what: WHAT, submitted, version, latest, shinki: SHINKI });
    return render(c, state, isEdit ? binNo : null, failureStatus(error));
  };

  app.get('/', (c) => {
    const raw = c.req.query('no');
    if (raw === undefined) return render(c, emptyState(SHINKI), null);
    const binNo = parseBinNo(raw);
    const row = binNo === null ? null : findBin(db, binNo);
    if (row === null) return render(c, { ...emptyState(SHINKI), errors: [{ field: FORM, message: '選んだビンはありません。' }] }, null, 404);
    return render(c, { ...emptyState(binToValues(row)), version: row.version }, row.binNo);
  });

  app.post('/', edit, async (c) => {
    const values = await readForm(c);
    const parsed = parseBin(values);
    if (!parsed.ok) return render(c, { ...emptyState(values), errors: parsed.errors }, null, 422);
    const result = createBin(db, parsed.value);
    if (!result.ok) return render(c, { ...emptyState(values), errors: failureErrors(result.error, WHAT) }, null, failureStatus(result.error));
    setFlash(c, `登録しました（ビン番号 ${parsed.value.binNo}）。`);
    return c.redirect(LIST_URL, 303);
  });

  app.post('/:no', edit, async (c) => {
    const binNo = parseBinNo(c.req.param('no'));
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (binNo === null || version === null) return c.text('Bad Request', 400);
    const submitted = { ...values, bin_no: String(binNo) };
    const parsed = parseBin(submitted);
    if (!parsed.ok) return render(c, { ...emptyState(submitted), version, errors: parsed.errors }, binNo, 422);

    // 使われているビンの小数桁を減らすときは、警告を出して、もう一度「登録」を押すと保存する (02 B-7。旧は既定を「いいえ」にした確認)
    const keikoku = values['kakunin'] === '1' ? null : ketaGenshoKeikoku(db, parsed.value);
    if (keikoku !== null) {
      const notice = `${keikoku}よろしければ、もう一度「登録」を押してください。`;
      return render(c, { ...emptyState(submitted), version, notice }, binNo, 200, true);
    }
    const result = updateBin(db, parsed.value, version);
    if (!result.ok) return fail(c, result.error, binNo, submitted, version);
    setFlash(c, `更新しました（ビン番号 ${binNo}）。`);
    return c.redirect(LIST_URL, 303);
  });

  app.post('/:no/delete', edit, async (c) => {
    const binNo = parseBinNo(c.req.param('no'));
    const version = parseVersion((await readForm(c))['version']);
    if (binNo === null || version === null) return c.text('Bad Request', 400);
    const result = deleteBin(db, binNo, version);
    if (!result.ok) return fail(c, result.error, binNo, null, version);
    setFlash(c, `削除しました（ビン番号 ${binNo}）。`);
    return c.redirect(LIST_URL, 303);
  });

  return app;
}
