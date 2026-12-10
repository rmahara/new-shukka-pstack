// G23 動荷重 (表面水含む) (設計書 6.1、6.4)。上に一覧、下に入力欄。開いたときは一覧だけで、行を選ぶか、伝票を選んで「新規」を押すまで入力欄を出さない。
// 画面のモードは URL で決まる (設計書 3.6)。新規は ?bi=…&denpyo=001-01-02、更新は ?bi=…&batch=001-01-02-03。
import { toFixed } from '../../domain/decimal.ts';
import { DOKAJU_MAX, MEISAI_FIELD } from '../../domain/rules/dokaju.ts';
import type { TanniBin } from '../../domain/rules/haigo.ts';
import { formatBatch, formatDenpyo, formatYotei, type BatchKey, type DenpyoKey } from '../../domain/shukka-key.ts';
import { isKotsuzai } from '../../domain/zairyo-kbn.ts';
import type { BatchRow, JissekiRow } from '../../db/rows.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import type { BatchDetail } from '../../usecase/dokaju.ts';
import { biForm, errorSummary, hiddenInput, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';
import { emptyRow, tableWrap } from './table.ts';
import { denpyoJokenUrl } from './report.ts';

const BASE = '/shukka/dokaju';

export const dokajuListUrl = (bi: string): string => `${BASE}?bi=${encodeURIComponent(bi)}`;
export const batchUrl = (key: BatchKey): string => `${dokajuListUrl(key.shukkaBi)}&batch=${formatBatch(key)}`;
export const dokajuShinkiUrl = (key: DenpyoKey): string => `${dokajuListUrl(key.shukkaBi)}&denpyo=${formatDenpyo(key)}`;
const koshinAction = (key: BatchKey): string => `${BASE}/${key.shukkaBi}/${formatBatch(key)}`;

export type Mode =
  /** denpyo が null のときは、一覧だけ (伝票を選ぶ前) */
  | { readonly kind: 'shinki'; readonly denpyo: JissekiRow | null; readonly bins: readonly TanniBin[] }
  | { readonly kind: 'koshin'; readonly row: BatchDetail; readonly bins: readonly TanniBin[] };

type View = {
  readonly user: SessionUser;
  readonly flash: string | null;
  readonly bi: string;
  readonly rows: readonly BatchRow[];
  /** その日の伝票 (新規の伝票の選択肢) */
  readonly denpyoRows: readonly JissekiRow[];
  readonly state: FormState;
  readonly mode: Mode;
};

function listTable(rows: readonly BatchRow[], selected: BatchKey | null): Html {
  return tableWrap(html`<table>
  <thead><tr><th>計量時刻</th><th class="num">当日累計</th><th>出荷No</th><th>伝票No</th><th>バッチ数</th><th>車番</th><th>現場名</th><th>配合</th><th class="num">練量</th></tr></thead>
  <tbody>${rows.length === 0 ? emptyRow(9, 'この出荷日の動荷重は、まだ登録されていません。') : rows.map((r) => html`<tr class="${selected !== null && formatBatch(selected) === formatBatch(r.key) ? 'selected' : ''}">
    <td><a href="${batchUrl(r.key)}">${r.keiryoJikoku ?? '（未入力）'}</a></td><td class="num">${r.ruikeiBatchNo}</td><td class="nw">${formatYotei(r.key)}</td><td>${r.key.ruikeiDaisu}</td>
    <td>${r.key.batchNo}</td><td>${r.shaBan}</td><td>${r.genbaMei}</td><td>${r.haigoNo}</td><td class="num">${toFixed(r.neriRyo, 2)}</td></tr>`)}</tbody>
</table>`);
}

const denpyoLabel = (d: JissekiRow): string => `${formatYotei(d.key)}　伝票No ${d.key.ruikeiDaisu}　${d.hatsuJikoku}　${d.genbaMei}`;

/** 新規で伝票を選ぶフォーム (GET)。「新規」を押すと、その伝票の入力欄が出る */
function denpyoSelect(bi: string, denpyoRows: readonly JissekiRow[], selected: DenpyoKey | null): Html {
  return html`<form method="get" action="${BASE}" class="bi-form">
  ${hiddenInput('bi', bi)}
  <label for="f-denpyo-select">伝票</label>
  <select id="f-denpyo-select" name="denpyo">
    ${selected === null ? html`<option value="">（伝票を選んでください）</option>` : ''}
    ${denpyoRows.map((d) => html`<option value="${formatDenpyo(d.key)}" ${selected !== null && formatDenpyo(selected) === formatDenpyo(d.key) ? 'selected' : ''}>${denpyoLabel(d)}</option>`)}
  </select>
  <button type="submit">新規</button>
</form>`;
}

function infoTable(rows: readonly (readonly [string, string])[]): Html {
  return html`<table class="info"><tbody>${rows.map(([label, value]) => html`<tr><th>${label}</th><td>${value}</td></tr>`)}</tbody></table>`;
}

/** ビンごとの設定値・計量値・表面水率。表面水率の欄は骨材のビンだけに出す (R-D08) */
function meisaiTable(bins: readonly TanniBin[], state: FormState): Html {
  const cell = (name: string, maxlength: number): Html => {
    const invalid = state.errors.some((e) => e.field === name);
    return html`<input type="text" name="${name}" value="${state.values[name] ?? ''}" maxlength="${maxlength}" inputmode="decimal" class="num" aria-invalid="${invalid ? 'true' : 'false'}" autocomplete="off">`;
  };
  const chiLength = (bin: TanniBin): number => DOKAJU_MAX.chiSeisu + (bin.keta > 0 ? bin.keta + 1 : 0) + 5; // 登録済みの桁の多い値も入るように余裕を見る
  const hyomensuiLength = DOKAJU_MAX.hyomensuiSeisu + DOKAJU_MAX.hyomensuiShosu + 3;
  return html`${tableWrap(html`<table class="meisai">
  <thead><tr><th class="num">ビン</th><th>記号</th><th>材料名</th><th class="num">設定値</th><th class="num">計量値</th><th class="num">表面水率(%)</th></tr></thead>
  <tbody>${bins.map((bin) => html`<tr><td class="num">${bin.binNo}</td><td>${bin.kigo}</td><td>${bin.zairyoMei}</td>
    <td>${cell(MEISAI_FIELD.settei(bin.binNo), chiLength(bin))}</td><td>${cell(MEISAI_FIELD.keiryo(bin.binNo), chiLength(bin))}</td>
    <td>${isKotsuzai(bin.kbn) ? cell(MEISAI_FIELD.hyomensui(bin.binNo), hyomensuiLength) : ''}</td></tr>`)}</tbody>
</table>`)}
<p class="hint">表面水率は骨材だけです。設定値と計量値を空欄にしたビンは登録しません。</p>`;
}

function headFields(state: FormState): Html {
  return html`${textRow({ label: '計量時刻', name: 'keiryo_jikoku', state, maxlength: 5, required: true, hint: 'HH:mm' })}
  ${textRow({ label: '練量 m³', name: 'neri_ryo', state, maxlength: DOKAJU_MAX.neriSeisu + DOKAJU_MAX.neriShosu + 1, inputmode: 'decimal', required: true })}`;
}

const ruikeiRow = (state: FormState): Html =>
  textRow({ label: '当日累計バッチ数', name: 'ruikei_batch_no', state, maxlength: DOKAJU_MAX.ruikeiBatchNoKeta, inputmode: 'numeric', required: true, hint: '1 日の通し番号 (初期値はその日の最大 + 1)' });

function shinkiForm(bi: string, state: FormState, denpyo: JissekiRow, bins: readonly TanniBin[]): Html {
  return html`${infoTable([
    ['伝票', `${formatDenpyo(denpyo.key)}（${denpyo.hatsuJikoku}）`], ['現場', `${denpyo.genbaMei}`], ['伝票の情報', `配合 ${denpyo.haigoNo}　製造量 ${toFixed(denpyo.seizoRyo, 2)} m³`],
  ])}
<p><a href="${denpyoJokenUrl(denpyo.key)}">この伝票の印字記録</a></p>
<form method="post" action="${BASE}" class="form" data-guard>
  ${hiddenInput('shukka_bi', bi)}${hiddenInput('denpyo', formatDenpyo(denpyo.key))}
  ${ruikeiRow(state)}
  ${textRow({ label: 'バッチ数', name: 'batch_no', state, maxlength: DOKAJU_MAX.batchNoKeta, inputmode: 'numeric', required: true, hint: '伝票の中の番号 (初期値は伝票の最大 + 1)' })}
  ${headFields(state)}
  ${meisaiTable(bins, state)}
  <div class="actions"><button type="submit">登録</button><a href="${dokajuListUrl(bi)}">一覧へ</a></div>
</form>`;
}

function koshinForm(state: FormState, row: BatchDetail, bins: readonly TanniBin[]): Html {
  return html`${infoTable([
    ['伝票', formatDenpyo(row.key)], ['バッチ数', String(row.key.batchNo)], ['現場', row.genbaMei], ['配合', row.haigoNo], ['車番', row.shaBan],
  ])}
<p><a href="${denpyoJokenUrl(row.key)}">この伝票の印字記録</a></p>
<form method="post" action="${koshinAction(row.key)}" class="form" data-guard>
  ${state.version === null ? '' : hiddenInput('version', state.version)}
  ${ruikeiRow(state)}
  ${headFields(state)}
  ${meisaiTable(bins, state)}
  <div class="actions"><button type="submit">登録</button><a href="${dokajuListUrl(row.key.shukkaBi)}">一覧へ</a></div>
</form>
${state.version === null ? '' : html`<form method="post" action="${koshinAction(row.key)}/delete" data-confirm="${`バッチ ${formatBatch(row.key)} を削除します。よろしいですか？`}">
  ${hiddenInput('version', state.version)}<button type="submit">削除</button></form>`}`;
}

/** ほかの人が先に更新したとき、送った値のうち入力があったものを並べる */
function staleLabels(bins: readonly TanniBin[], state: FormState): readonly (readonly [string, string])[] {
  const head = [['ruikei_batch_no', '当日累計バッチ数'], ['keiryo_jikoku', '計量時刻'], ['neri_ryo', '練量']] as const;
  const meisai = bins.flatMap((bin) => [
    [MEISAI_FIELD.settei(bin.binNo), `${bin.zairyoMei} 設定値`], [MEISAI_FIELD.keiryo(bin.binNo), `${bin.zairyoMei} 計量値`], [MEISAI_FIELD.hyomensui(bin.binNo), `${bin.zairyoMei} 表面水率`],
  ] as const).filter(([name]) => (state.submitted?.[name] ?? '') !== '');
  return [...head, ...meisai];
}

export function dokajuPage({ user, flash, bi, rows, denpyoRows, state, mode }: View): Html {
  const heading = mode.kind === 'koshin' ? `バッチ ${formatBatch(mode.row.key)} を直す` : 'バッチを新しく登録する';
  const selectedDenpyo = mode.kind === 'shinki' ? (mode.denpyo?.key ?? null) : null;
  const body =
    mode.kind === 'koshin'
      ? koshinForm(state, mode.row, mode.bins)
      : denpyoRows.length === 0
        ? html`<p>この出荷日の出荷実績がありません。先に「出荷実績」の画面で伝票を登録してください。</p><p><a href="/shukka/jisseki?bi=${encodeURIComponent(bi)}">出荷実績へ</a></p>`
        : html`${denpyoSelect(bi, denpyoRows, selectedDenpyo)}${mode.denpyo === null ? html`<p>伝票を選んで「新規」を押すと、入力欄が出ます。一覧の行を選ぶと、そのバッチを直せます。</p>` : shinkiForm(bi, state, mode.denpyo, mode.bins)}`;
  return page({
    title: '動荷重（表面水含む）',
    user,
    flash,
    body: html`${biForm(BASE, bi, state.errors)}
${listTable(rows, mode.kind === 'koshin' ? mode.row.key : null)}
<h2>${heading}</h2>
${errorSummary(state.errors, state.notice)}${staleBlock(state, staleLabels(mode.bins, state))}
${body}`,
  });
}
