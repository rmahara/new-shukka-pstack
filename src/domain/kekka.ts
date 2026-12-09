// 入力の誤りと usecase の結果の形 (設計書 3.6)。web/ はこの形を HTML にするだけで、業務の判断をしない。
export type FieldError = { readonly field: string; readonly message: string };

export type KekkaError =
  | { readonly kind: 'nyuryoku'; readonly errors: readonly FieldError[] } // 入力の誤り
  | { readonly kind: 'nai' } // 対象がない (ほかの人が消した)
  | { readonly kind: 'kyogo' } // version が合わない (ほかの人が先に直した)
  | { readonly kind: 'kinshi'; readonly message: string }; // 子があるので消せない、など

export type Kekka<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: KekkaError };

export const okKekka = <T>(value: T): Kekka<T> => ({ ok: true, value });
export const nyuryokuError = (field: string, message: string): Kekka<never> => ({
  ok: false,
  error: { kind: 'nyuryoku', errors: [{ field, message }] },
});
export const nyuryokuErrors = (errors: readonly FieldError[]): Kekka<never> => ({ ok: false, error: { kind: 'nyuryoku', errors } });
export const nai: Kekka<never> = { ok: false, error: { kind: 'nai' } };
export const kyogo: Kekka<never> = { ok: false, error: { kind: 'kyogo' } };
export const kinshi = (message: string): Kekka<never> => ({ ok: false, error: { kind: 'kinshi', message } });
