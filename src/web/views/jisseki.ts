// G22 出荷実績 (設計書 6.1、6.4)。上に一覧、下に入力欄。新規は予定を選んでから、更新は一覧の行から。画面のモードは URL で決まる (設計書 3.6)。
import { toFixed } from '../../domain/decimal.ts';
import { formatDenpyo, formatYotei, type DenpyoKey, type YoteiKey } from '../../domain/shukka-key.ts';
import { JISSEKI_MAX } from '../../domain/rules/jisseki.ts';
import type { JissekiRow, YoteiRow } from '../../db/rows.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import type { Mokuteki } from '../../usecase/jisseki.ts';
import { biForm, errorSummary, hiddenInput, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';
import { emptyRow, tableWrap } from './table.ts';
import { dokajuShinkiUrl } from './dokaju.ts';
import { nonyushoUrl } from './report.ts';
import { yoteiListUrl } from './yotei.ts';

const BASE = '/shukka/jisseki';

export const jissekiListUrl = (bi: string): string => `${BASE}?bi=${encodeURIComponent(bi)}`;
export const denpyoUrl = (key: DenpyoKey): string => `${jissekiListUrl(key.shukkaBi)}&denpyo=${formatDenpyo(key)}`;
const koshinAction = (key: DenpyoKey): string => `${BASE}/${key.shukkaBi}/${formatDenpyo(key)}`;

const LABELS = [['sha_ban', '車番'], ['seizo_ryo', '製造量'], ['hatsu_jikoku', '発時刻']] as const;

export type Mode =
  | { readonly kind: 'shinki'; readonly yotei: YoteiRow | null; readonly mokuteki: Mokuteki | null }
  | { readonly kind: 'koshin'; readonly row: JissekiRow };

type View = {
  readonly user: SessionUser;
  readonly flash: string | null;
  readonly bi: string;
  readonly rows: readonly JissekiRow[];
  /** その日の予定 (新規の予定の選択肢) */
  readonly yoteiRows: readonly YoteiRow[];
  readonly state: FormState;
  readonly mode: Mode;
};

function listTable(rows: readonly JissekiRow[], selected: DenpyoKey | null): Html {
  return tableWrap(html`<table>
  <thead><tr><th>発時刻</th><th>出荷No</th><th>伝票No</th><th>車番</th><th>施工者名</th><th>現場名</th><th>配合番号</th><th class="num">製造量</th><th class="num">当日伝票累計台数</th><th>動荷重</th><th>納入書</th></tr></thead>
  <tbody>${rows.length === 0 ? emptyRow(11, 'この出荷日の出荷実績は、まだ登録されていません。') : rows.map((r) => html`<tr class="${selected !== null && formatDenpyo(selected) === formatDenpyo(r.key) ? 'selected' : ''}">
    <td><a href="${denpyoUrl(r.key)}">${r.hatsuJikoku}</a></td><td class="nw">${formatYotei(r.key)}</td><td>${r.key.ruikeiDaisu}</td><td>${r.shaBan}</td><td>${r.sekoshaMei}</td>
    <td>${r.genbaMei}</td><td>${r.haigoNo}</td><td class="num">${toFixed(r.seizoRyo, 2)}</td><td class="num">${r.tojitsuRuikeiDaisu}</td>
    <td><a href="${dokajuShinkiUrl(r.key)}">動荷重へ</a></td><td><a href="${nonyushoUrl(r.key)}">納入書</a></td></tr>`)}</tbody>
</table>`);
}

const yoteiLabel = (y: YoteiRow): string => `${formatYotei(y.key)}　${y.keiyakuCd} ${y.genbaMei}　${y.haigoNo}`;

/** 新規で予定を選ぶフォーム (GET)。選ぶと、その予定の契約・配合と番号の目安が出る */
function yoteiSelect(bi: string, yoteiRows: readonly YoteiRow[], selected: YoteiKey | null): Html {
  return html`<form method="get" action="${BASE}" class="bi-form">
  ${hiddenInput('bi', bi)}
  <label for="f-yotei-select">予定</label>
  <select id="f-yotei-select" name="yotei">
    ${selected === null ? html`<option value="">（予定を選んでください）</option>` : ''}
    ${yoteiRows.map((y) => html`<option value="${formatYotei(y.key)}" ${selected !== null && formatYotei(selected) === formatYotei(y.key) ? 'selected' : ''}>${yoteiLabel(y)}</option>`)}
  </select>
  <button type="submit">選ぶ</button>
</form>`;
}

function infoTable(y: { readonly keiyakuCd: string; readonly genbaMei: string; readonly haigoNo: string }, rows: readonly (readonly [string, string])[]): Html {
  return html`<table class="info"><tbody>
  <tr><th>契約</th><td>${y.keiyakuCd}　${y.genbaMei}</td></tr>
  <tr><th>配合</th><td>${y.haigoNo}</td></tr>
  ${rows.map(([label, value]) => html`<tr><th>${label}</th><td>${value}</td></tr>`)}
</tbody></table>`;
}

function inputFields(state: FormState): Html {
  return html`${textRow({ label: '車番', name: 'sha_ban', state, maxlength: JISSEKI_MAX.shaBan, required: true })}
  ${textRow({ label: '製造量 m³', name: 'seizo_ryo', state, maxlength: JISSEKI_MAX.seizoSeisu + JISSEKI_MAX.seizoShosu + 1, inputmode: 'decimal', required: true })}
  ${textRow({ label: '発時刻', name: 'hatsu_jikoku', state, maxlength: 5, required: true, hint: 'HH:mm' })}`;
}

function shinkiForm(bi: string, state: FormState, yotei: YoteiRow, mokuteki: Mokuteki | null): Html {
  return html`${infoTable(yotei, [
    ['予定', `${formatYotei(yotei.key)}（予定数量 ${toFixed(yotei.yoteiSuryo, 2)} m³、開始 ${yotei.kaishiJikoku}）`],
    ...(mokuteki === null ? [] : [['伝票No（目安）', String(mokuteki.ruikeiDaisu)], ['当日伝票累計台数（目安）', String(mokuteki.tojitsuRuikeiDaisu)]] as const),
  ])}
<p class="hint">伝票No と当日伝票累計台数は、登録のときに自動で振ります。上の数字は目安です。振った番号は登録後に知らせます。</p>
<form method="post" action="${BASE}" class="form" data-guard>
  ${hiddenInput('shukka_bi', bi)}${hiddenInput('yotei', formatYotei(yotei.key))}
  ${inputFields(state)}
  <div class="actions"><button type="submit">登録</button><a href="${jissekiListUrl(bi)}">新規</a></div>
</form>`;
}

function koshinForm(state: FormState, row: JissekiRow): Html {
  const disabled = row.jotai.kind === 'batch_ari';
  return html`${infoTable(row, [
    ['予定', formatYotei(row.key)], ['伝票No', String(row.key.ruikeiDaisu)], ['当日伝票累計台数', String(row.tojitsuRuikeiDaisu)],
  ])}
<form method="post" action="${koshinAction(row.key)}" class="form" data-guard>
  ${state.version === null ? '' : hiddenInput('version', state.version)}
  ${inputFields(state)}
  <div class="actions"><button type="submit">登録</button><a href="${jissekiListUrl(row.key.shukkaBi)}">新規</a></div>
</form>
${state.version === null ? '' : html`<form method="post" action="${koshinAction(row.key)}/delete" data-confirm="${`伝票 ${formatDenpyo(row.key)} を削除します。よろしいですか？`}">
  ${hiddenInput('version', state.version)}<button type="submit" ${disabled ? 'disabled' : ''}>削除</button>
  ${disabled ? html`<span class="hint">動荷重のバッチがあるため削除できません。</span>` : ''}</form>`}`;
}

export function jissekiPage({ user, flash, bi, rows, yoteiRows, state, mode }: View): Html {
  const selectedYotei = mode.kind === 'shinki' ? (mode.yotei?.key ?? null) : null;
  const heading = mode.kind === 'koshin' ? `伝票 ${formatDenpyo(mode.row.key)} を直す` : '伝票を新しく登録する';
  const body =
    mode.kind === 'koshin'
      ? koshinForm(state, mode.row)
      : yoteiRows.length === 0
        ? html`<p>この出荷日の出荷予定がありません。先に「出荷予定」の画面で予定を登録してください。</p><p><a href="${yoteiListUrl(bi)}">出荷予定へ</a></p>`
        : html`${yoteiSelect(bi, yoteiRows, selectedYotei)}${mode.yotei === null ? html`<p>予定を選ぶと、入力欄が出ます。</p>` : shinkiForm(bi, state, mode.yotei, mode.mokuteki)}`;
  return page({
    title: '出荷実績',
    user,
    flash,
    body: html`${biForm(BASE, bi, state.errors)}
${listTable(rows, mode.kind === 'koshin' ? mode.row.key : null)}
<h2>${heading}</h2>
${errorSummary(state.errors, state.notice)}${staleBlock(state, LABELS)}
${body}`,
  });
}
