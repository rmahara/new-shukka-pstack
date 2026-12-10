import type { KeiyakuRow } from '../../db/rows.ts';
import { KEIYAKU_MAX } from '../../domain/rules/keiyaku.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { checkRow, errorSummary, hiddenInput, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';
import { emptyRow, tableWrap, yukoBadge } from './table.ts';

/** 契約を直す URL。コードは大文字の英数字とハイフンだけだが、URL に入れるので符号化する */
export const keiyakuUrl = (cd: string): string => `/master/keiyaku/${encodeURIComponent(cd)}`;

const LABELS = [
  ['keiyaku_cd', '契約コード'], ['sekosha_mei', '施工者名'], ['genba_mei', '現場名'], ['genba_jusho', '現場住所'], ['tel', '電話'], ['biko', '備考'], ['yuko', '有効'],
] as const;

type View = { readonly user: SessionUser; readonly flash: string | null; readonly rows: readonly KeiyakuRow[]; readonly state: FormState; readonly selected: string | null };

function listTable(rows: readonly KeiyakuRow[], selected: string | null): Html {
  return tableWrap(html`<table>
  <thead><tr><th>契約コード</th><th>施工者名</th><th>現場名</th><th>電話</th><th>有効</th></tr></thead>
  <tbody>${rows.length === 0 ? emptyRow(5, '契約がまだ登録されていません。') : rows.map((r) => html`<tr class="${r.keiyakuCd === selected ? 'selected' : ''}">
    <td><a href="/master/keiyaku?cd=${encodeURIComponent(r.keiyakuCd)}">${r.keiyakuCd}</a></td><td>${r.sekoshaMei}</td><td>${r.genbaMei}</td><td class="nw">${r.tel}</td><td>${yukoBadge(r.yuko)}</td></tr>`)}</tbody>
</table>`);
}

export function keiyakuPage({ user, flash, rows, state, selected }: View): Html {
  const isEdit = selected !== null;
  const action = isEdit ? keiyakuUrl(selected) : '/master/keiyaku';
  const cdValue = state.values['keiyaku_cd'] ?? '';
  return page({
    title: '契約マスタ',
    user,
    flash,
    body: html`${listTable(rows, selected)}
<h2>${isEdit ? `契約 ${cdValue} を直す` : '契約を新しく登録する'}</h2>
${errorSummary(state.errors, state.notice)}${staleBlock(state, LABELS)}
<form method="post" action="${action}" class="form" data-guard>
  ${state.version === null ? '' : hiddenInput('version', state.version)}
  ${textRow({ label: '契約コード', name: 'keiyaku_cd', state, maxlength: KEIYAKU_MAX.keiyakuCd, readonly: isEdit, required: true, hint: '半角英数字とハイフン。小文字は大文字になります' })}
  ${textRow({ label: '施工者名', name: 'sekosha_mei', state, maxlength: KEIYAKU_MAX.sekoshaMei, required: true })}
  ${textRow({ label: '現場名', name: 'genba_mei', state, maxlength: KEIYAKU_MAX.genbaMei, required: true })}
  ${textRow({ label: '現場住所', name: 'genba_jusho', state, maxlength: KEIYAKU_MAX.genbaJusho })}
  ${textRow({ label: '電話', name: 'tel', state, maxlength: KEIYAKU_MAX.tel, inputmode: 'tel', hint: '半角数字とハイフン' })}
  ${textRow({ label: '備考', name: 'biko', state, maxlength: KEIYAKU_MAX.biko })}
  ${checkRow({ label: '有効', name: 'yuko', state })}
  <div class="actions"><button type="submit">登録</button><a href="/master/keiyaku">新規</a></div>
</form>
${isEdit && state.version !== null
  ? html`<form method="post" action="${keiyakuUrl(selected)}/delete" data-confirm="${`契約コード ${cdValue} を削除します。よろしいですか？`}">
  ${hiddenInput('version', state.version)}<button type="submit">削除</button></form>`
  : ''}`,
  });
}
