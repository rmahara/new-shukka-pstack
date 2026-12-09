// G23 動荷重 (設計書 6.1、6.3)。画面のモードは URL: 新規は ?bi=…&denpyo=001-01-02、更新は ?bi=…&batch=001-01-02-03。権限は全員 (設計書 7.2)。
import { Hono, type Context } from 'hono';
import type { KekkaError } from '../../domain/kekka.ts';
import { parseShukkaBi, type ShukkaBi } from '../../domain/primitives.ts';
import { parseBatchKoshin, parseBatchShinki } from '../../domain/rules/dokaju.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { shukkaBiField } from '../../domain/rules/yotei.ts';
import { formatBatch, formatYotei, nihonBi, parseBatchKey, parseDenpyoKey, type BatchKey, type DenpyoKey } from '../../domain/shukka-key.ts';
import { createBatch, deleteBatch, findBatch, listBatch, meisaiBins, mokuteki, updateBatch } from '../../usecase/dokaju.ts';
import { findJisseki, listJisseki, saishinJissekiBi } from '../../usecase/jisseki.ts';
import type { AppDeps, Env } from '../context.ts';
import { setFlash, takeFlash } from '../flash.ts';
import { batchShinkiValues, batchToValues, readForm } from '../forms/values.ts';
import { failureErrors, failureState, failureStatus, FORM, parseVersion } from '../respond.ts';
import { batchUrl, dokajuListUrl, dokajuPage, type Mode } from '../views/dokaju.ts';
import { emptyState, type FormState } from '../views/form.ts';

type Status = 200 | 404 | 409 | 422;

export function dokajuRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();

  /** 出荷日の初期値。伝票がある最新の日。1 件もなければ今日 (01 §1.3) */
  const defaultBi = (): ShukkaBi => saishinJissekiBi(db) ?? nihonBi(deps.now());

  const render = (c: Context<Env>, bi: ShukkaBi, state: FormState, mode: Mode, status: Status = 200) =>
    c.html(dokajuPage({ user: c.get('user'), flash: takeFlash(c), bi, rows: listBatch(db, bi), denpyoRows: listJisseki(db, bi), state, mode }), status);

  /** 新規の状態。伝票を選んでいれば、その伝票の入力欄を出す。選んでいなければ一覧だけ */
  const shinkiMode = (key: DenpyoKey | null): Mode => ({ kind: 'shinki', denpyo: key === null ? null : findJisseki(db, key), bins: meisaiBins(db, null) });
  const initialValues = (mode: Mode): FormValues => batchShinkiValues(mode.kind === 'shinki' && mode.denpyo !== null ? mokuteki(db, mode.denpyo.key) : null);

  /** 登録済みのバッチの更新の状態 (見つからなければ null) */
  const koshinMode = (key: BatchKey): Mode | null => {
    const row = findBatch(db, key);
    return row === null ? null : { kind: 'koshin', row, bins: meisaiBins(db, key) };
  };

  // 更新と削除の失敗
  const fail = (c: Context<Env>, error: KekkaError, key: BatchKey, submitted: FormValues | null, version: number) => {
    const mode = error.kind === 'nai' ? null : koshinMode(key);
    const latest = mode?.kind === 'koshin' ? { values: batchToValues(mode.row, mode.bins), version: mode.row.version } : null;
    const gone = shinkiMode(key);
    // バッチがなければ、送った値を新規の入力欄に戻す。新規の欄にはバッチ数があるので、消えたバッチの番号を入れる
    const sent = submitted === null ? null : { ...submitted, batch_no: String(key.batchNo) };
    const { state, isEdit } = failureState(error, { what: 'このバッチ', submitted: sent, version, latest, shinki: initialValues(gone) });
    return render(c, key.shukkaBi, state, mode !== null && isEdit ? mode : gone, failureStatus(error));
  };

  app.get('/', (c) => {
    const raw = c.req.query('bi');
    const given = raw === undefined ? null : shukkaBiField(raw);
    if (given !== null && !given.ok) {
      const none = shinkiMode(null);
      return render(c, defaultBi(), { ...emptyState(initialValues(none)), errors: [{ field: 'bi', message: given.message }] }, none, 422);
    }
    const bi = given?.value ?? defaultBi();
    const batchRaw = c.req.query('batch');
    if (batchRaw !== undefined) {
      const key = parseBatchKey(bi, batchRaw);
      const mode = key === null ? null : koshinMode(key);
      if (mode?.kind !== 'koshin') return render(c, bi, { ...emptyState({}), errors: [{ field: FORM, message: '選んだバッチはありません。' }] }, shinkiMode(null), 404);
      return render(c, bi, { ...emptyState(batchToValues(mode.row, mode.bins)), version: mode.row.version }, mode);
    }
    const denpyoRaw = c.req.query('denpyo');
    if (denpyoRaw === undefined || denpyoRaw === '') return render(c, bi, emptyState(initialValues(shinkiMode(null))), shinkiMode(null));
    const key = parseDenpyoKey(bi, denpyoRaw);
    const mode = shinkiMode(key);
    if (mode.kind === 'shinki' && mode.denpyo === null) return render(c, bi, { ...emptyState({}), errors: [{ field: FORM, message: '選んだ伝票はありません。' }] }, mode, 404);
    return render(c, bi, emptyState(initialValues(mode)), mode);
  });

  app.post('/', async (c) => {
    const values = await readForm(c);
    const bi = parseShukkaBi(values['shukka_bi'] ?? '');
    const denpyo = bi === null ? null : parseDenpyoKey(bi, values['denpyo'] ?? '');
    if (bi === null || denpyo === null) return c.text('Bad Request', 400);
    const mode = shinkiMode(denpyo);
    const parsed = parseBatchShinki(values, mode.bins, new Map());
    if (!parsed.ok) return render(c, bi, { ...emptyState(values), errors: parsed.errors }, mode, 422);
    const result = createBatch(db, denpyo, parsed.value);
    if (!result.ok) return render(c, bi, { ...emptyState(values), errors: failureErrors(result.error, 'この伝票') }, mode, failureStatus(result.error));
    const key = result.value;
    setFlash(c, `登録しました（出荷日 ${bi}　出荷No ${formatYotei(key)}　伝票No ${key.ruikeiDaisu}　バッチ数 ${key.batchNo}　当日累計バッチ数 ${parsed.value.ruikeiBatchNo}）。`);
    return c.redirect(batchUrl(key), 303);
  });

  /** URL の出荷日とバッチ番号をバッチのキーにする。読めなければ null */
  const keyOf = (c: Context<Env>): BatchKey | null => {
    const bi = parseShukkaBi(c.req.param('bi') ?? '');
    return bi === null ? null : parseBatchKey(bi, c.req.param('batch') ?? '');
  };

  app.post('/:bi/:batch', async (c) => {
    const key = keyOf(c);
    const values = await readForm(c);
    const version = parseVersion(values['version']);
    if (key === null || version === null) return c.text('Bad Request', 400);
    const current = findBatch(db, key);
    const stored = new Map((current?.meisai ?? []).map((m) => [m.binNo, m] as const));
    const parsed = parseBatchKoshin(values, meisaiBins(db, key), stored);
    if (!parsed.ok) return render(c, key.shukkaBi, { ...emptyState(values), version, errors: parsed.errors }, koshinMode(key) ?? shinkiMode(null), 422);
    const result = updateBatch(db, key, parsed.value, version);
    if (!result.ok) return fail(c, result.error, key, values, version);
    setFlash(c, `更新しました（出荷日 ${key.shukkaBi}　バッチ ${formatBatch(key)}）。`);
    return c.redirect(batchUrl(key), 303);
  });

  app.post('/:bi/:batch/delete', async (c) => {
    const key = keyOf(c);
    const version = parseVersion((await readForm(c))['version']);
    if (key === null || version === null) return c.text('Bad Request', 400);
    const result = deleteBatch(db, key, version);
    if (!result.ok) return fail(c, result.error, key, null, version);
    setFlash(c, `削除しました（出荷日 ${key.shukkaBi}　バッチ ${formatBatch(key)}）。`);
    return c.redirect(dokajuListUrl(key.shukkaBi), 303);
  });

  return app;
}
