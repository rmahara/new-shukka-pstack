// G21 出荷予定 (設計書 6.1、6.4)。上に一覧、下に入力欄。新規か更新かは URL で決まり、状態の列では持たない。
import { toFixed } from '../../domain/decimal.ts';
import { formatYotei, type YoteiKey } from '../../domain/shukka-key.ts';
import { YOTEI_MAX } from '../../domain/rules/yotei.ts';
import type { KeiyakuRow, HaigoRow, YoteiRow } from '../../db/rows.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { biForm, errorSummary, hiddenInput, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';
import { emptyRow, tableWrap } from './table.ts';

const BASE = '/shukka/yotei';

export const yoteiListUrl = (bi: string): string => `${BASE}?bi=${encodeURIComponent(bi)}`;
export const yoteiUrl = (key: YoteiKey): string => `${yoteiListUrl(key.shukkaBi)}&yotei=${formatYotei(key)}`;
export const jissekiNewUrl = (key: YoteiKey): string => `/shukka/jisseki?bi=${encodeURIComponent(key.shukkaBi)}&yotei=${formatYotei(key)}`;
const koshinAction = (key: YoteiKey): string => `${BASE}/${key.shukkaBi}/${formatYotei(key)}`;

const LABELS = [['yotei_suryo', '予定数量'], ['kaishi_jikoku', '開始時刻'], ['biko', '備考']] as const;

type View = {
  readonly user: SessionUser;
  readonly flash: string | null;
  /** 表示している出荷日 */
  readonly bi: string;
  readonly rows: readonly YoteiRow[];
  readonly state: FormState;
  /** 更新の状態で開いた予定 (null なら新規) */
  readonly selected: YoteiKey | null;
  /** 新しい予定に選べる、有効な契約と配合 */
  readonly keiyaku: readonly KeiyakuRow[];
  readonly haigo: readonly HaigoRow[];
};

function listTable(rows: readonly YoteiRow[], selected: YoteiKey | null): Html {
  const isSelected = (k: YoteiKey): boolean => selected !== null && formatYotei(selected) === formatYotei(k);
  return tableWrap(html`<table>
  <thead><tr><th>出荷No</th><th>開始時刻</th><th>契約コード</th><th>現場名</th><th>配合番号</th><th>呼び方</th><th class="num">予定数量</th><th>備考</th><th>実績</th></tr></thead>
  <tbody>${rows.length === 0 ? emptyRow(9, 'この出荷日の出荷予定は、まだ登録されていません。') : rows.map((r) => html`<tr class="${isSelected(r.key) ? 'selected' : ''}">
    <td><a href="${yoteiUrl(r.key)}">${formatYotei(r.key)}</a></td><td>${r.kaishiJikoku}</td><td>${r.keiyakuCd}</td><td>${r.genbaMei}</td>
    <td>${r.haigoNo}</td><td>${r.yobikata}</td><td class="num">${toFixed(r.yoteiSuryo, 2)}</td><td>${r.biko}</td>
    <td><a href="${jissekiNewUrl(r.key)}">実績へ${r.jotai.kind === 'jisseki_ari' ? `（${r.jotai.kensu} 件）` : ''}</a></td></tr>`)}</tbody>
</table>`);
}

export function yoteiPage({ user, flash, bi, rows, state, selected, keiyaku, haigo }: View): Html {
  const current = selected === null ? null : rows.find((r) => formatYotei(r.key) === formatYotei(selected)) ?? null;
  const isEdit = selected !== null;
  const keiyakuOptions = keiyaku.filter((k) => k.yuko).map((k) => [k.keiyakuCd, `${k.keiyakuCd}　${k.genbaMei}`] as const);
  const haigoOptions = haigo.filter((h) => h.yuko).map((h) => [h.haigoNo, `${h.haigoNo}　${h.yobikata}`] as const);
  return page({
    title: '出荷予定',
    user,
    flash,
    body: html`${biForm(BASE, bi, state.errors)}
${listTable(rows, selected)}
<h2>${isEdit ? `予定 ${formatYotei(selected)} を直す` : '予定を新しく登録する'}</h2>
${errorSummary(state.errors, state.notice)}${staleBlock(state, LABELS)}
<form method="post" action="${isEdit ? koshinAction(selected) : BASE}" class="form" data-guard>
  ${state.version === null ? '' : hiddenInput('version', state.version)}
  ${isEdit ? html`<div class="row"><span class="label">出荷No</span><strong>${formatYotei(selected)}</strong></div>` : html`<p class="hint">出荷No・枝番は登録のときに自動で振ります。</p>`}
  ${textRow({ label: '出荷日', name: 'shukka_bi', state, maxlength: 10, readonly: isEdit, required: true, inputmode: 'numeric', hint: 'yyyy-MM-dd' })}
  ${textRow({ label: '契約コード', name: 'keiyaku_cd', state, maxlength: 10, readonly: isEdit, required: true, datalist: isEdit ? undefined : keiyakuOptions, hint: '小文字は大文字になります' })}
  ${textRow({ label: '配合番号', name: 'haigo_no', state, maxlength: 10, readonly: isEdit, required: true, datalist: isEdit ? undefined : haigoOptions })}
  ${textRow({ label: '予定数量 m³', name: 'yotei_suryo', state, maxlength: YOTEI_MAX.suryoSeisu + YOTEI_MAX.suryoShosu + 1, inputmode: 'decimal', required: true })}
  ${textRow({ label: '開始時刻', name: 'kaishi_jikoku', state, maxlength: 5, required: true, hint: 'HH:mm' })}
  ${textRow({ label: '備考', name: 'biko', state, maxlength: YOTEI_MAX.biko })}
  <div class="actions"><button type="submit">登録</button><a href="${yoteiListUrl(bi)}">新規</a></div>
</form>
${isEdit && state.version !== null
  ? html`<form method="post" action="${koshinAction(selected)}/delete" data-confirm="${`予定 ${formatYotei(selected)} を削除します。よろしいですか？`}">
  ${hiddenInput('version', state.version)}<button type="submit" ${current !== null && current.jotai.kind === 'jisseki_ari' ? 'disabled' : ''}>削除</button>
  ${current !== null && current.jotai.kind === 'jisseki_ari' ? html`<span class="hint">出荷実績があるため削除できません。</span>` : ''}</form>`
  : ''}`,
  });
}
