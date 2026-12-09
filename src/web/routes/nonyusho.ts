// G33 納入書 プレビューと PDF (設計書 6.1、6.4)。URL は出荷実績の伝票の下 (/shukka/jisseki/:出荷日/:伝票/nonyusho)。権限は全員。
import { Hono, type Context } from 'hono';
import { parseShukkaBi } from '../../domain/primitives.ts';
import { parseDenpyoKey, type DenpyoKey } from '../../domain/shukka-key.ts';
import { nonyushoDocument } from '../../pdf/nonyusho-layout.ts';
import { renderPdf } from '../../pdf/render.ts';
import { findNonyusho } from '../../usecase/report.ts';
import type { AppDeps, Env } from '../context.ts';
import { takeFlash } from '../flash.ts';
import { pdfResponse } from '../pdf.ts';
import { denpyoUrl } from '../views/jisseki.ts';
import { messagePage } from '../views/layout.ts';
import { nonyushoFileName, nonyushoPreviewPage } from '../views/report.ts';

export function nonyushoRoutes(deps: AppDeps): Hono<Env> {
  const { db } = deps;
  const app = new Hono<Env>();

  const keyOf = (c: Context<Env>): DenpyoKey | null => {
    const bi = parseShukkaBi(c.req.param('bi') ?? '');
    return bi === null ? null : parseDenpyoKey(bi, c.req.param('denpyo') ?? '');
  };
  const notFound = (c: Context<Env>) => c.html(messagePage('伝票がありません', '指定された伝票はありません。', c.get('user')), 404);

  app.get('/:bi/:denpyo/nonyusho', (c) => {
    const key = keyOf(c);
    if (key === null || findNonyusho(db, key) === null) return notFound(c);
    return c.html(nonyushoPreviewPage({ user: c.get('user'), flash: takeFlash(c), key, backUrl: denpyoUrl(key) }));
  });

  app.get('/:bi/:denpyo/nonyusho.pdf', async (c) => {
    const key = keyOf(c);
    const data = key === null ? null : findNonyusho(db, key);
    if (key === null || data === null) return notFound(c);
    // 「PDF を保存」(?save=1) は保存させ、それ以外は画面の中 (iframe) に出す
    return pdfResponse(c, await renderPdf(nonyushoDocument(data), '納入書'), nonyushoFileName(key), c.req.query('save') === '1');
  });

  return app;
}
