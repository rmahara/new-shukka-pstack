// usecase の失敗 (Kekka) を、画面の誤りと HTTP の状態にする。業務の判断はしない。
import type { FieldError, KekkaError } from '../domain/kekka.ts';
import { parseVersion, type FormValues } from '../domain/rules/field.ts';
import { emptyState, type FormState } from './views/form.ts';

/** 欄に属さない誤りの名前。誤りの一覧には出る */
export const FORM = 'form';

export const failureStatus = (error: KekkaError): 422 | 404 | 409 => {
  switch (error.kind) {
    case 'nyuryoku': return 422;
    case 'nai': return 404;
    case 'kyogo':
    case 'kinshi': return 409;
  }
};

/** what は「この契約」など。kyogo は画面が最新の内容と送った値を並べるので、誤りの文は作らない */
export function failureErrors(error: KekkaError, what: string): readonly FieldError[] {
  switch (error.kind) {
    case 'nyuryoku': return error.errors;
    case 'nai': return [{ field: FORM, message: `${what}はほかの人が削除しました。` }];
    case 'kinshi': return [{ field: FORM, message: error.message }];
    case 'kyogo': return [];
  }
}

export { parseVersion };

export type Latest = { readonly values: FormValues; readonly version: number };

/**
 * 更新・削除が失敗したあとの入力欄 (設計書 7.3)。isEdit は、まだ行があって更新の状態のままにするか。
 * - 行がない (nai): 送った値を新規の入力欄に戻す。
 * - ほかの人が先に更新した (kyogo): 最新の内容を入力欄に出し、送った値は読み取り専用で並べる。送った値をそのまま戻すと、次の登録で相手の変更を黙って上書きする。
 * - それ以外 (入力の誤り、子があって消せない): 送った値 (削除なら最新の内容) と誤りを出す。
 */
export function failureState(
  error: KekkaError,
  o: { readonly what: string; readonly submitted: FormValues | null; readonly version: number; readonly latest: Latest | null; readonly shinki: FormValues },
): { readonly state: FormState; readonly isEdit: boolean } {
  const errors = failureErrors(error, o.what);
  const { latest, submitted } = o;
  if (error.kind === 'nai' || latest === null) return { state: { ...emptyState(submitted ?? o.shinki), errors }, isEdit: false };
  if (error.kind === 'kyogo') {
    const message = [{ field: FORM, message: 'ほかの人が先に更新しました。最新の内容を確認してから、もう一度操作してください。' }];
    return { state: { ...emptyState(latest.values), version: latest.version, errors: submitted === null ? message : [], submitted }, isEdit: true };
  }
  return { state: { ...emptyState(submitted ?? latest.values), version: o.version, errors }, isEdit: true };
}
