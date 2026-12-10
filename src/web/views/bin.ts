import type { BinRow } from '../../db/rows.ts';
import { BIN_MAX } from '../../domain/rules/bin.ts';
import { ZAIRYO_KBN, ZAIRYO_KBNS } from '../../domain/zairyo-kbn.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { checkRow, errorSummary, hiddenInput, selectRow, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';
import { emptyRow, shiyoBadge, tableWrap } from './table.ts';

export const binUrl = (binNo: number): string => `/master/bin/${binNo}`;

const LABELS = [
  ['bin_no', 'ビン番号'], ['zairyo_kbn', '材料区分'], ['zairyo_mei', '材料名'], ['bin_kigo', 'ビン記号'], ['keiryo_keta', '計量値の小数桁'], ['shiyo', '使用する'],
] as const;

const KBN_OPTIONS = ZAIRYO_KBNS.map((k) => [String(k), `${k} ${ZAIRYO_KBN[k].mei}`] as const);
const KETA_OPTIONS = [0, 1, 2, 3, 4].map((k) => [String(k), String(k)] as const);

type View = {
  readonly user: SessionUser;
  readonly flash: string | null;
  readonly rows: readonly BinRow[];
  readonly state: FormState;
  readonly selected: number | null;
  /** 編集できるか。一般の利用者は見るだけ (設計書 7.2) */
  readonly canEdit: boolean;
  /** 小数桁を減らす警告のあと、もう一度「登録」を押したときに送る確認の印 */
  readonly kakunin: boolean;
};

function listTable(rows: readonly BinRow[], selected: number | null): Html {
  return tableWrap(html`<table>
  <thead><tr><th>ビン番号</th><th>記号</th><th>材料区分</th><th>材料名</th><th class="num">小数桁</th><th>使用</th></tr></thead>
  <tbody>${rows.length === 0 ? emptyRow(6, 'ビンがまだ登録されていません。') : rows.map((r) => html`<tr class="${r.binNo === selected ? 'selected' : ''}">
    <td><a href="/master/bin?no=${r.binNo}">${r.binNo}</a></td><td>${r.kigo}</td><td>${ZAIRYO_KBN[r.kbn].mei}</td><td>${r.zairyoMei}</td><td class="num">${r.keta}</td><td>${shiyoBadge(r.shiyo)}</td></tr>`)}</tbody>
</table>`);
}

export function binPage({ user, flash, rows, state, selected, canEdit, kakunin }: View): Html {
  const isEdit = selected !== null;
  const action = isEdit ? binUrl(selected) : '/master/bin';
  return page({
    title: '計量ビンマスタ',
    user,
    flash,
    body: html`${listTable(rows, selected)}
${canEdit ? '' : html`<p class="hint">一般の利用者は見るだけです。ビンの登録・変更は管理者が行います。</p>`}
${canEdit
  ? html`<h2>${isEdit ? `ビン ${state.values['bin_no'] ?? ''} を直す` : 'ビンを新しく登録する'}</h2>
${errorSummary(state.errors, state.notice)}${staleBlock(state, LABELS)}
<form method="post" action="${action}" class="form" data-guard>
  ${state.version === null ? '' : hiddenInput('version', state.version)}${kakunin ? hiddenInput('kakunin', '1') : ''}
  ${textRow({ label: 'ビン番号', name: 'bin_no', state, maxlength: 2, readonly: isEdit, required: true, inputmode: 'numeric', hint: '1〜13（帳票の列が 13 ビン分のため）' })}
  ${selectRow({ label: '材料区分', name: 'zairyo_kbn', state, options: KBN_OPTIONS })}
  ${textRow({ label: '材料名', name: 'zairyo_mei', state, maxlength: BIN_MAX.zairyoMei, required: true, hint: 'そのビンに入れている実際の材料名' })}
  ${textRow({ label: 'ビン記号', name: 'bin_kigo', state, maxlength: BIN_MAX.binKigo, required: true, hint: '半角英数字 5 文字以内' })}
  ${selectRow({ label: '計量値の小数桁', name: 'keiryo_keta', state, options: KETA_OPTIONS })}
  ${checkRow({ label: '使用する', name: 'shiyo', state })}
  <div class="actions"><button type="submit">登録</button><a href="/master/bin">新規</a></div>
</form>
${isEdit && state.version !== null
  ? html`<form method="post" action="${binUrl(selected)}/delete" data-confirm="${`ビン番号 ${selected} を削除します。よろしいですか？`}">
  ${hiddenInput('version', state.version)}<button type="submit">削除</button></form>`
  : ''}`
  : ''}`,
  });
}
