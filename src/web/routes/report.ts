// G31 単位量計量印字記録 出力条件、G32 プレビュー、PDF (設計書 6.1、6.4)。条件は URL のクエリーで渡し、保存しない (設計書 0.2 の 4)。
// 読み取りだけなので GET。権限は全員 (設計書 7.2)。
import { Hono, type Context } from 'hono';
import type { FormValues } from '../../domain/rules/field.ts';
import { parseTanniryoJoken, type TanniryoJoken } from '../../domain/rules/tanniryo-joken.ts';
import { nihonBi } from '../../domain/shukka-key.ts';
import { keikokuBun } from '../../domain/tanniryo/denpyo.ts';
import { renderPdf } from '../../pdf/render.ts';
import { tanniryoDocument } from '../../pdf/tanniryo-layout.ts';
import { saishinJissekiBi } from '../../usecase/jisseki.ts';
import { tanniryoShutsuryo, type TanniryoShutsuryoku } from '../../usecase/report.ts';
import { getSettei } from '../../usecase/settei.ts';
import type { AppDeps, Env } from '../context.ts';
import { takeFlash } from '../flash.ts';
import { setteiToValues } from '../forms/values.ts';
import { pdfResponse } from '../pdf.ts';
import { FORM } from '../respond.ts';
import { emptyState, type FormState } from '../views/form.ts';
import { messagePage } from '../views/layout.ts';
import { JOKEN_FIELDS, jokenPage, jokenQuery, tanniryoPreviewPage } from '../views/report.ts';

export const NO_TAISHO = '条件に合う出荷実績がありません。';

/** 条件の欄の値だけを取る (設定の会社名などは捨てる) */
const pickJoken = (values: FormValues): FormValues =>
  Object.fromEntries(JOKEN_FIELDS.flatMap((name) => { const v = values[name]; return v === undefined ? [] : [[name, v] as const]; }));

/** クエリーの条件の欄の値 (同じ名前が複数あれば先頭) */
const jokenValues = (c: Context<Env>): FormValues => pickJoken(c.req.query());

export function reportRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();

  const renderJoken = (c: Context<Env>, state: FormState, status: 200 | 409 | 422 = 200) =>
    c.html(jokenPage({ user: c.get('user'), flash: takeFlash(c), state }), status);

  /** 初期値。基準と差の桁は設定から、出荷日は実績がある最新の日〜同じ日 (設計書 6.4) */
  const defaults = (): FormValues => {
    const bi = saishinJissekiBi(db) ?? nihonBi(deps.now());
    return { bi_from: bi, bi_to: bi, no_from: '', no_to: '', kijun_inji: 'on', ...pickJoken(setteiToValues(getSettei(db))) };
  };

  /** 条件を読んで出力を作る。失敗は、G31 を出し直すための応答 (res) を返す */
  const shutsuryo = (c: Context<Env>): { readonly joken: TanniryoJoken; readonly out: TanniryoShutsuryoku } | { readonly res: Response } => {
    const values = jokenValues(c);
    const parsed = parseTanniryoJoken(values);
    if (!parsed.ok) return { res: renderJoken(c, { ...emptyState(values), errors: parsed.errors }, 422) };
    const out = tanniryoShutsuryo(db, parsed.value);
    if (!out.ok) {
      const message = out.error.kind === 'kinshi' ? out.error.message : '出力できませんでした。';
      return { res: renderJoken(c, { ...emptyState(values), errors: [{ field: FORM, message }] }, 409) };
    }
    if (out.value.denpyo.length === 0) return { res: renderJoken(c, { ...emptyState(values), notice: NO_TAISHO }) };
    return { joken: parsed.value, out: out.value };
  };

  app.get('/tanniryo', (c) => {
    // 動荷重の画面などからは、一部の条件だけがクエリーで来る。ない欄は初期値
    return renderJoken(c, emptyState({ ...defaults(), ...jokenValues(c) }));
  });

  app.get('/tanniryo/preview', (c) => {
    const r = shutsuryo(c);
    if ('res' in r) return r.res;
    return c.html(tanniryoPreviewPage({
      user: c.get('user'), flash: takeFlash(c), query: jokenQuery(jokenValues(c)),
      denpyoKensu: r.out.denpyo.length, keikoku: r.out.denpyo.flatMap(keikokuBun),
    }));
  });

  app.get('/tanniryo.pdf', async (c) => {
    const values = jokenValues(c);
    const parsed = parseTanniryoJoken(values);
    if (!parsed.ok) return c.html(messagePage('出力条件の誤り', parsed.errors.map((e) => e.message).join(' '), c.get('user')), 422);
    const out = tanniryoShutsuryo(db, parsed.value);
    if (!out.ok) return c.html(messagePage('出力できません', out.error.kind === 'kinshi' ? out.error.message : '出力できませんでした。', c.get('user')), 409);
    if (out.value.denpyo.length === 0) return c.html(messagePage('出力できません', NO_TAISHO, c.get('user')), 404);
    const doc = tanniryoDocument(out.value.denpyo, { kaishaMei: out.value.kaishaMei, saKeta: parsed.value.saKeta, kijunInji: parsed.value.kijunInji });
    const { shukkaBiFrom: from, shukkaBiTo: to } = parsed.value;
    const name = `単位量計量印字記録_${from === to ? from : `${from}_${to}`}.pdf`;
    return pdfResponse(c, await renderPdf(doc, '単位量計量印字記録'), name, false);
  });

  return app;
}
