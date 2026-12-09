// サーバー側の HTML の組み立て。埋め込んだ値は hono/html が自動でエスケープする (XSS 対策)。
// 利用者の入力や DB の値を raw() に通してはいけない。raw() は、このリポジトリの定数の断片だけに使う。
import { html as honoHtml } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';

export type Html = HtmlEscapedString;

/** hono/html の html。Promise を返す使い方 (非同期の子) は使わないので、同期の値だけを返す */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  const out = honoHtml(strings, ...values);
  if (out instanceof Promise) throw new Error('html に Promise は渡せません');
  return out;
}
