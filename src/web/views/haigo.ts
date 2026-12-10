import type { HaigoRow } from '../../db/rows.ts';
import { parseDec } from '../../domain/decimal.ts';
import { HAIGO_MAX, TANNI_FIELD, type TanniBin } from '../../domain/rules/haigo.ts';
import { retsuMei, waritsuke } from '../../domain/tanniryo/retsu.ts';
import { ZAIRYO_KBN } from '../../domain/zairyo-kbn.ts';
import type { BinNo } from '../../domain/primitives.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { checkRow, errorSummary, hiddenInput, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';
import { emptyRow, tableWrap, yukoBadge } from './table.ts';

export const haigoUrl = (no: string): string => `/master/haigo/${encodeURIComponent(no)}`;

const UPPER_LABELS = [
  ['haigo_no', '配合番号'], ['yobikata', '呼び方'], ['yobi_kyodo', '呼び強度'], ['slump', 'スランプ'], ['saidai_sunpo', '粗骨材の最大寸法'],
  ['cement_shurui', 'セメントの種類'], ['yoseki_warimashi', '容積割増'], ['saikotsuzai_ritsu', '細骨材率'], ['biko', '備考'], ['yuko', '有効'],
] as const;

type View = {
  readonly user: SessionUser;
  readonly flash: string | null;
  readonly rows: readonly HaigoRow[];
  readonly bins: readonly TanniBin[];
  readonly state: FormState;
  readonly selected: string | null;
  /** 削除の確認に出す、いっしょに消える配合表単位量の件数 */
  readonly tanniKensu: number;
};

function listTable(rows: readonly HaigoRow[], selected: string | null): Html {
  return tableWrap(html`<table>
  <thead><tr><th>配合番号</th><th>呼び方</th><th class="num">スランプ</th><th class="num">容積割増</th><th>有効</th></tr></thead>
  <tbody>${rows.length === 0 ? emptyRow(5, '配合がまだ登録されていません。') : rows.map((r) => html`<tr class="${r.haigoNo === selected ? 'selected' : ''}">
    <td><a href="/master/haigo?no=${encodeURIComponent(r.haigoNo)}">${r.haigoNo}</a></td><td>${r.yobikata}</td><td class="num">${r.slump ?? ''}</td><td class="num">${r.yosekiWarimashi.toString()}</td><td>${yukoBadge(r.yuko)}</td></tr>`)}</tbody>
</table>`);
}

/** 配合表の列の名前 (02 H-17)。配合表単位量があるビンを、区分の中でビン番号順に①②③へ詰める。帳票と同じ詰め方 */
function retsuMeiByBin(bins: readonly TanniBin[], state: FormState): ReadonlyMap<BinNo, string> {
  const aru = bins.filter((b) => parseDec(state.values[TANNI_FIELD.tanniRyo(b.binNo)] ?? '') !== null);
  const { retsu } = waritsuke(bins, aru.map((b) => b.binNo), []);
  const names = new Map<BinNo, string>();
  for (const kbn of [1, 2, 3, 4, 5, 6] as const) {
    (retsu[kbn] as readonly (TanniBin | null)[]).forEach((bin, slot) => {
      if (bin !== null) names.set(bin.binNo, retsuMei(kbn, slot));
    });
  }
  return names;
}

function tanniTable(bins: readonly TanniBin[], state: FormState): Html {
  const mei = retsuMeiByBin(bins, state);
  const cell = (name: string, errors = state.errors): Html => {
    const invalid = errors.some((e) => e.field === name);
    return html`<input type="text" class="num" name="${name}" value="${state.values[name] ?? ''}" maxlength="12" inputmode="decimal" aria-invalid="${invalid ? 'true' : 'false'}" autocomplete="off">${errors.filter((e) => e.field === name).map((e) => html`<span class="field-error" role="alert">${e.message}</span>`)}`;
  };
  return tableWrap(html`<table class="tanni">
  <thead><tr><th class="num">ビン</th><th>記号</th><th>材料区分</th><th>材料名</th><th class="num">比率（%）</th><th class="num">単位量</th><th>配合表の列</th><th class="num">配合表単位量</th></tr></thead>
  <tbody>${bins.map((b) => html`<tr>
    <td class="num">${b.binNo}</td><td>${b.kigo}</td><td>${ZAIRYO_KBN[b.kbn].mei}</td><td>${b.zairyoMei}</td>
    <td>${cell(TANNI_FIELD.hiritsu(b.binNo))}</td><td>${cell(TANNI_FIELD.haigoRyo(b.binNo))}</td><td>${mei.get(b.binNo) ?? ''}</td>
    <td><input type="text" class="num" name="${TANNI_FIELD.tanniRyo(b.binNo)}" value="${state.values[TANNI_FIELD.tanniRyo(b.binNo)] ?? ''}" readonly></td></tr>`)}</tbody>
</table>`);
}

export function haigoPage({ user, flash, rows, bins, state, selected, tanniKensu }: View): Html {
  const isEdit = selected !== null;
  const action = isEdit ? haigoUrl(selected) : '/master/haigo';
  const noValue = state.values['haigo_no'] ?? '';
  const confirmMessage = `配合番号 ${noValue} を削除します。${tanniKensu > 0 ? `この配合の配合表単位量（${tanniKensu} 件）もいっしょに削除します。` : ''}よろしいですか？`;
  return page({
    title: '配合情報',
    user,
    flash,
    body: html`${listTable(rows, selected)}
<h2>${isEdit ? `配合 ${noValue} を直す` : '配合を新しく登録する'}</h2>
${errorSummary(state.errors, state.notice)}${staleBlock(state, UPPER_LABELS)}
<form method="post" action="${action}" class="form" data-guard>
  ${state.version === null ? '' : hiddenInput('version', state.version)}
  ${textRow({ label: '配合番号', name: 'haigo_no', state, maxlength: HAIGO_MAX.haigoNo, readonly: isEdit, required: true, hint: '半角英数字とハイフン。小文字は大文字になります' })}
  ${textRow({ label: '呼び方', name: 'yobikata', state, maxlength: HAIGO_MAX.yobikata, required: true })}
  ${textRow({ label: '呼び強度', name: 'yobi_kyodo', state, maxlength: 3, inputmode: 'numeric' })}
  ${textRow({ label: 'スランプ', name: 'slump', state, maxlength: 3, inputmode: 'numeric' })}
  ${textRow({ label: '粗骨材の最大寸法', name: 'saidai_sunpo', state, maxlength: 3, inputmode: 'numeric' })}
  ${textRow({ label: 'セメントの種類', name: 'cement_shurui', state, maxlength: HAIGO_MAX.cementShurui })}
  ${textRow({ label: '容積割増', name: 'yoseki_warimashi', state, maxlength: 5, inputmode: 'decimal', required: true, hint: '整数 1 桁・小数 3 桁以内。0 より大きい値' })}
  ${textRow({ label: '細骨材率（%）', name: 'saikotsuzai_ritsu', state, maxlength: 5, inputmode: 'decimal', hint: '0〜100、小数 1 桁まで。空欄でもかまいません' })}
  ${textRow({ label: '備考', name: 'biko', state, maxlength: HAIGO_MAX.biko })}
  ${checkRow({ label: '有効', name: 'yuko', state })}
  <h3>単位量（使用中のビン）</h3>
  ${bins.length === 0 ? html`<p class="hint">使用中のビンがありません。先に計量ビンマスタで登録してください。</p>` : tanniTable(bins, state)}
  <div class="actions">
    <button type="submit" name="action" value="hanei" formnovalidate>配合表単位量に反映</button>
    <button type="submit" name="action" value="toroku">登録</button>
    <a href="/master/haigo">新規</a>
  </div>
</form>
${isEdit && state.version !== null
  ? html`<form method="post" action="${haigoUrl(selected)}/delete" data-confirm="${confirmMessage}">${hiddenInput('version', state.version)}<button type="submit">削除</button></form>`
  : ''}`,
  });
}
