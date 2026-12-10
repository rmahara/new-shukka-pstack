// G31 出力条件、G32 印字記録プレビュー、G33 納入書プレビュー (設計書 6.1、6.4)。
// プレビューは PDF を iframe で埋め込んだ HTML。PDF 自体は同じ条件の URL (.pdf) で返す。
import { formatDenpyo, formatYotei, type DenpyoKey } from '../../domain/shukka-key.ts';
import type { FormValues } from '../../domain/rules/field.ts';
import { kijunField } from '../../domain/rules/settei.ts';
import { ZAIRYO_KBN, ZAIRYO_KBNS } from '../../domain/zairyo-kbn.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { checkRow, errorSummary, selectRow, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';

export const TANNIRYO_URL = '/report/tanniryo';
const PREVIEW_URL = `${TANNIRYO_URL}/preview`;
const PDF_URL = `${TANNIRYO_URL}.pdf`;

/** G31 の入力欄の名前 (値は URL のクエリーで G32 と PDF に渡す) */
export const JOKEN_FIELDS: readonly string[] = [
  'bi_from', 'bi_to', 'no_from', 'no_to', 'kijun_inji', ...ZAIRYO_KBNS.map(kijunField), 'sa_keta',
];

/** 条件のクエリー文字列。条件の欄だけを、送られた値のまま (ほかの名前は捨てる) */
export function jokenQuery(values: FormValues): string {
  return new URLSearchParams(JOKEN_FIELDS.flatMap((name) => { const v = values[name]; return v === undefined ? [] : [[name, v] as [string, string]]; })).toString();
}

/** 1 伝票だけを対象にした出力条件の画面への URL。動荷重の画面の「この伝票の印字記録」(設計書 6.2) */
export const denpyoJokenUrl = (key: DenpyoKey): string =>
  `${TANNIRYO_URL}?${new URLSearchParams({ bi_from: key.shukkaBi, bi_to: key.shukkaBi, no_from: formatDenpyo(key), no_to: formatDenpyo(key) }).toString()}`;

const SA_OPTIONS = [0, 1, 2].map((k) => [String(k), String(k)] as const);

type JokenView = { readonly user: SessionUser; readonly flash: string | null; readonly state: FormState };

export function jokenPage({ user, flash, state }: JokenView): Html {
  return page({
    title: '単位量計量印字記録 出力条件',
    user,
    flash,
    body: html`<p class="hint">合否判定基準と差の小数桁の初期値は、設定の画面の値です。ここで変えた値はこの出力にだけ使い、設定には保存しません。</p>
${errorSummary(state.errors, state.notice)}
<form method="get" action="${PREVIEW_URL}" class="form form-wide">
  ${textRow({ label: '出荷日（開始）', name: 'bi_from', state, maxlength: 10, inputmode: 'numeric', required: true, hint: 'yyyy-MM-dd' })}
  ${textRow({ label: '出荷日（終了）', name: 'bi_to', state, maxlength: 10, inputmode: 'numeric', required: true, hint: 'yyyy-MM-dd' })}
  ${textRow({ label: '出荷No（開始）', name: 'no_from', state, maxlength: 9, hint: '001、001-01、001-01-02 の形。空欄は条件にしない' })}
  ${textRow({ label: '出荷No（終了）', name: 'no_to', state, maxlength: 9, hint: '001、001-01、001-01-02 の形。空欄は条件にしない' })}
  ${checkRow({ label: '合否判定基準を印字する', name: 'kijun_inji', state })}
  ${ZAIRYO_KBNS.map((k) => textRow({ label: `合否判定基準（${ZAIRYO_KBN[k].mei}）±%`, name: kijunField(k), state, maxlength: 7, inputmode: 'decimal', required: true }))}
  ${selectRow({ label: '差（%）の小数桁', name: 'sa_keta', state, options: SA_OPTIONS })}
  <div class="actions"><button type="submit">プレビュー</button></div>
</form>`,
  });
}

type PreviewView = {
  readonly user: SessionUser;
  readonly flash: string | null;
  /** 条件のクエリー文字列 (PDF と「条件を変える」に渡す) */
  readonly query: string;
  readonly denpyoKensu: number;
  readonly keikoku: readonly string[];
};

export function tanniryoPreviewPage({ user, flash, query, denpyoKensu, keikoku }: PreviewView): Html {
  return page({
    title: '単位量計量印字記録 プレビュー',
    user,
    flash,
    body: html`${keikoku.length === 0 ? '' : html`<div class="notice" role="status">
  <p>動荷重に値があるのに帳票に出していないビンがあります。そのビンの値は、計・〔A〕〔B〕・判定にも入れていません。</p>
  <ul>${keikoku.map((k) => html`<li>${k}</li>`)}</ul></div>`}
<p>${denpyoKensu} 件の伝票を出力します。</p>
<p class="actions"><a href="${PDF_URL}?${query}" target="_blank" rel="noopener">PDF を別のタブで開く</a><a href="${TANNIRYO_URL}?${query}">条件を変える</a></p>
<iframe class="pdf-frame" src="${PDF_URL}?${query}" title="単位量計量印字記録の PDF"></iframe>`,
  });
}

/** 納入書の URL。伝票の出荷日と「出荷No-枝番-伝票No」 */
export const nonyushoUrl = (key: DenpyoKey): string => `/shukka/jisseki/${key.shukkaBi}/${formatDenpyo(key)}/nonyusho`;
export const nonyushoPdfUrl = (key: DenpyoKey): string => `${nonyushoUrl(key)}.pdf`;

/** 旧と同じ初期ファイル名 (03 §2.1)。例 納入書_2026-12-01_001-01_2.pdf */
export const nonyushoFileName = (key: DenpyoKey): string => `納入書_${key.shukkaBi}_${formatYotei(key)}_${key.ruikeiDaisu}.pdf`;

export function nonyushoPreviewPage(o: { readonly user: SessionUser; readonly flash: string | null; readonly key: DenpyoKey; readonly backUrl: string }): Html {
  return page({
    title: '納入書 プレビュー',
    user: o.user,
    flash: o.flash,
    body: html`<p>出荷日 ${o.key.shukkaBi}　伝票 ${formatDenpyo(o.key)}</p>
<p class="actions"><a href="${nonyushoPdfUrl(o.key)}?save=1">PDF を保存</a><a href="${o.backUrl}">出荷実績へ戻る</a></p>
<iframe class="pdf-frame pdf-frame-nonyusho" src="${nonyushoPdfUrl(o.key)}" title="納入書の PDF"></iframe>`,
  });
}
