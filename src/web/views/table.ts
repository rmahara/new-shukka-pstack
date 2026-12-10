// 表と状態の表示の部品。見た目は app.css が決める (ここはクラス名だけ)。
import { html, type Html } from './html.ts';

/** 一覧の表を、横にはみ出したときに表の中だけが動く入れ物に包む (見出し行は固定) */
export const tableWrap = (table: Html, extraClass = ''): Html => html`<div class="table-wrap ${extraClass}">${table}</div>`;

/** 行が 0 件のときの 1 行。表の見出しは残し、何もない理由を示す */
export const emptyRow = (columns: number, message: string): Html =>
  html`<tr class="empty-row"><td colspan="${columns}">${message}</td></tr>`;

export type BadgeTone = 'ok' | 'off';

/** 有効/無効、使用/未使用のような状態の札。色だけに頼らず、文字で状態を示す */
export const badge = (label: string, tone: BadgeTone): Html => html`<span class="badge badge-${tone}">${label}</span>`;

export const yukoBadge = (yuko: boolean): Html => (yuko ? badge('有効', 'ok') : badge('無効', 'off'));
export const shiyoBadge = (shiyo: boolean): Html => (shiyo ? badge('使用', 'ok') : badge('未使用', 'off'));
