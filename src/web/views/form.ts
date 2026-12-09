// 入力欄と、誤りの表示の部品 (設計書 6.3)。入力の誤りは欄の横にまとめて出す。
import type { FormValues } from '../../domain/rules/field.ts';
import type { FieldError } from '../../domain/kekka.ts';
import { html, type Html } from './html.ts';

/** 入力欄の状態。新規か更新かは状態の列ではなく、URL で決める (設計書 3.6) */
export type FormState = {
  readonly values: FormValues;
  readonly errors: readonly FieldError[];
  /** 更新のときの行の version。新規は null */
  readonly version: number | null;
  /** 確認や警告 (誤りではない) */
  readonly notice: string | null;
  /** ほかの人が先に更新したとき、送った値。最新の内容を values に入れ、送った値は読み取り専用で並べる (設計書 7.3 の 4) */
  readonly submitted: FormValues | null;
};

export const emptyState = (values: FormValues): FormState => ({ values, errors: [], version: null, notice: null, submitted: null });

const messagesOf = (errors: readonly FieldError[], name: string): Html =>
  html`${errors.filter((e) => e.field === name).map((e) => html`<span class="field-error" role="alert">${e.message}</span>`)}`;

type RowBase = { readonly label: string; readonly name: string; readonly state: FormState };

export type TextRow = RowBase & {
  readonly maxlength?: number;
  readonly readonly?: boolean;
  readonly inputmode?: 'decimal' | 'numeric' | 'tel';
  readonly required?: boolean;
  readonly hint?: string;
};

export function textRow(o: TextRow): Html {
  const invalid = o.state.errors.some((e) => e.field === o.name);
  return html`<div class="row">
    <label for="f-${o.name}">${o.label}${o.required ? html`<span class="required">（必須）</span>` : ''}</label>
    <input type="text" id="f-${o.name}" name="${o.name}" value="${o.state.values[o.name] ?? ''}" maxlength="${o.maxlength ?? 200}"
      ${o.readonly ? 'readonly' : ''} ${o.inputmode ? html`inputmode="${o.inputmode}"` : ''} aria-invalid="${invalid ? 'true' : 'false'}" autocomplete="off">
    ${o.hint ? html`<span class="hint">${o.hint}</span>` : ''}${messagesOf(o.state.errors, o.name)}
  </div>`;
}

export function checkRow(o: RowBase): Html {
  return html`<div class="row">
    <label for="f-${o.name}">${o.label}</label>
    <input type="checkbox" id="f-${o.name}" name="${o.name}" value="on" ${o.state.values[o.name] === 'on' ? 'checked' : ''}>
    ${messagesOf(o.state.errors, o.name)}
  </div>`;
}

export function selectRow(o: RowBase & { readonly options: readonly (readonly [string, string])[] }): Html {
  return html`<div class="row">
    <label for="f-${o.name}">${o.label}</label>
    <select id="f-${o.name}" name="${o.name}">
      ${o.options.map(([value, text]) => html`<option value="${value}" ${o.state.values[o.name] === value ? 'selected' : ''}>${text}</option>`)}
    </select>
    ${messagesOf(o.state.errors, o.name)}
  </div>`;
}

export const hiddenInput = (name: string, value: string | number): Html => html`<input type="hidden" name="${name}" value="${String(value)}">`;

/** 誤りの一覧。欄の名前が表にない誤り (DB を見る検査の誤りなど) も、ここで漏れなく出す */
export function errorSummary(errors: readonly FieldError[], notice: string | null): Html {
  return html`${errors.length > 0 ? html`<div class="errors" role="alert"><p>入力に誤りがあります。</p><ul>${errors.map((e) => html`<li>${e.message}</li>`)}</ul></div>` : ''}
    ${notice !== null ? html`<div class="notice" role="status">${notice}</div>` : ''}`;
}

/** ほかの人が先に更新したときの案内。送った値を読み取り専用で並べる (設計書 7.3 の 4) */
export function staleBlock(state: FormState, labels: readonly (readonly [string, string])[]): Html {
  if (state.submitted === null) return html``;
  const submitted = state.submitted;
  return html`<div class="errors" role="alert">
    <p>ほかの人が先に更新しました。入力欄には最新の内容を出しています。送った内容は次のとおりです。必要なら入力し直してください。</p>
    <dl class="submitted">${labels.map(([name, label]) => html`<dt>${label}</dt><dd>${submitted[name] ?? ''}</dd>`)}</dl>
  </div>`;
}
