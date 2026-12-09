// G22 出荷実績 (設計書 6.1、6.3)。画面のモードは URL: 新規は ?bi=…&yotei=001-01、更新は ?bi=…&denpyo=001-01-02。権限は全員 (設計書 7.2)。
import { Hono, type Context } from 'hono';
import type { KekkaError } from '../../domain/kekka.ts';
import { parseShukkaBi, type ShukkaBi } from '../../domain/primitives.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { parseJisseki } from '../../domain/rules/jisseki.ts';
import { shukkaBiField } from '../../domain/rules/yotei.ts';
import { formatDenpyo, formatYotei, nihonBi, parseDenpyoKey, parseYoteiKey, type DenpyoKey, type YoteiKey } from '../../domain/shukka-key.ts';
import { createJisseki, deleteJisseki, findJisseki, listJisseki, mokuteki, saishinJissekiBi, updateJisseki } from '../../usecase/jisseki.ts';
import { findYotei, listYotei } from '../../usecase/yotei.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { jissekiToValues, readForm } from '../forms/values.ts';
import { failureErrors, failureState, failureStatus, FORM, parseVersion } from '../respond.ts';
import { emptyState, type FormState } from '../views/form.ts';
import { denpyoUrl, jissekiListUrl, jissekiPage, type Mode } from '../views/jisseki.ts';

type Status = 200 | 404 | 409 | 422;

const SHINKI: FormValues = { sha_ban: '', seizo_ryo: '', hatsu_jikoku: '' };

export function jissekiRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();

  /** 出荷日の初期値。伝票がある最新の日。1 件もなければ今日 (01 §1.2) */
  const defaultBi = (): ShukkaBi => saishinJissekiBi(db) ?? nihonBi(deps.now());

  const render = (c: Context<Env>, bi: ShukkaBi, state: FormState, mode: Mode, status: Status = 200) =>
    c.html(jissekiPage({ user: c.get('user'), flash: takeFlash(c), bi, rows: listJisseki(db, bi), yoteiRows: listYotei(db, bi), state, mode }), status);

  /** 新規の状態。選んだ予定があれば、その契約・配合と番号の目安を出す */
  const shinkiMode = (key: YoteiKey | null): Mode => {
    const yotei = key === null ? null : findYotei(db, key);
    return { kind: 'shinki', yotei, mokuteki: yotei === null ? null : mokuteki(db, yotei.key) };
  };

  // 更新と削除の失敗
  const fail = (c: Context<Env>, error: KekkaError, key: DenpyoKey, submitted: FormValues | null, version: number) => {
    const row = error.kind === 'nai' ? null : findJisseki(db, key);
    const latest = row === null ? null : { values: jissekiToValues(row), version: row.version };
    const { state, isEdit } = failureState(error, { what: 'この伝票', submitted, version, latest, shinki: SHINKI });
    return render(c, key.shukkaBi, state, row !== null && isEdit ? { kind: 'koshin', row } : shinkiMode(null), failureStatus(error));
  };

  app.get('/', (c) => {
    const raw = c.req.query('bi');
    const given = raw === undefined ? null : shukkaBiField(raw);
    if (given !== null && !given.ok) {
      return render(c, defaultBi(), { ...emptyState(SHINKI), errors: [{ field: 'bi', message: given.message }] }, shinkiMode(null), 422);
    }
    const bi = given?.value ?? defaultBi();
    const denpyoRaw = c.req.query('denpyo');
    if (denpyoRaw !== undefined) {
      const key = parseDenpyoKey(bi, denpyoRaw);
      const row = key === null ? null : findJisseki(db, key);
      if (row === null) return render(c, bi, { ...emptyState(SHINKI), errors: [{ field: FORM, message: '選んだ伝票はありません。' }] }, shinkiMode(null), 404);
      return render(c, bi, { ...emptyState(jissekiToValues(row)), version: row.version }, { kind: 'koshin', row });
    }
    const yoteiRaw = c.req.query('yotei');
    if (yoteiRaw === undefined || yoteiRaw === '') return render(c, bi, emptyState(SHINKI), shinkiMode(null));
    const key = parseYoteiKey(bi, yoteiRaw);
    const mode = shinkiMode(key);
    if (mode.kind === 'shinki' && mode.yotei === null) return render(c, bi, { ...emptyState(SHINKI), errors: [{ field: FORM, message: '選んだ予定はありません。' }] }, mode, 404);
    return render(c, bi, emptyState(SHINKI), mode);
  });

  app.post('/', async (c) => {
    const values = await readForm(c);
    const bi = parseShukkaBi(values['shukka_bi'] ?? '');
    const yotei = bi === null ? null : parseYoteiKey(bi, values['yotei'] ?? '');
    if (bi === null || yotei === null) return c.text('Bad Request', 400);
    const parsed = parseJisseki(values);
    if (!parsed.ok) return render(c, bi, { ...emptyState(values), errors: parsed.errors }, shinkiMode(yotei), 422);
    const result = createJisseki(db, yotei, parsed.value);
    if (!result.ok) return render(c, bi, { ...emptyState(values), errors: failureErrors(result.error, 'この予定') }, shinkiMode(yotei), failureStatus(result.error));
    // 画面に出していた番号は目安。実際に振った番号を知らせる (01 R-J03)
    const { key, tojitsuRuikeiDaisu } = result.value;
    setFlash(c, `登録しました（出荷日 ${bi}　出荷No ${formatYotei(key)}　伝票No ${key.ruikeiDaisu}　当日伝票累計台数 ${tojitsuRuikeiDaisu}）。`);
    return c.redirect(denpyoUrl(key), 303);
  });

  /** URL の出荷日と伝票番号を伝票のキーにする。読めなければ null */
  const keyOf = (c: Context<Env>): DenpyoKey | null => {
    const bi = parseShukkaBi(c.req.param('bi') ?? '');
    return bi === null ? null : parseDenpyoKey(bi, c.req.param('denpyo') ?? '');
  };

  app.post('/:bi/:denpyo', async (c) => {
    const key = keyOf(c);
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (key === null || version === null) return c.text('Bad Request', 400);
    const parsed = parseJisseki(values);
    if (!parsed.ok) {
      const row = findJisseki(db, key);
      return render(c, key.shukkaBi, { ...emptyState(values), version, errors: parsed.errors }, row === null ? shinkiMode(null) : { kind: 'koshin', row }, 422);
    }
    const result = updateJisseki(db, key, parsed.value, version);
    if (!result.ok) return fail(c, result.error, key, values, version);
    setFlash(c, `更新しました（出荷日 ${key.shukkaBi}　伝票 ${formatDenpyo(key)}）。`);
    return c.redirect(denpyoUrl(key), 303);
  });

  app.post('/:bi/:denpyo/delete', async (c) => {
    const key = keyOf(c);
    const version = parseVersion((await readForm(c))['version']);
    if (key === null || version === null) return c.text('Bad Request', 400);
    const result = deleteJisseki(db, key, version);
    if (!result.ok) return fail(c, result.error, key, null, version);
    setFlash(c, `削除しました（出荷日 ${key.shukkaBi}　伝票 ${formatDenpyo(key)}）。`);
    return c.redirect(jissekiListUrl(key.shukkaBi), 303);
  });

  return app;
}
