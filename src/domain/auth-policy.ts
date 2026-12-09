// 認証の決まり (設計書 7.1、7.2)。時計は持たず、いつかは now で受ける。

export type Role = 'kanri' | 'ippan';

/** 権限を確かめる操作。管理者と一般の 2 種類だけ (最初の版の決定)。画面のボタンを隠すのは補助で、確かめるのはサーバー */
export type Action = 'keiyaku-edit' | 'haigo-edit' | 'bin-edit' | 'settei-view' | 'settei-edit';

const ALLOWED: Readonly<Record<Action, readonly Role[]>> = {
  'keiyaku-edit': ['kanri', 'ippan'],
  'haigo-edit': ['kanri', 'ippan'], // 要確認 (設計書 7.2、10 章 No.3)
  'bin-edit': ['kanri'], // 一般は見るだけ
  'settei-view': ['kanri', 'ippan'], // 一般は閲覧のみ (利用者の決定)
  'settei-edit': ['kanri'],
};

export const can = (role: Role, action: Action): boolean => ALLOWED[action].includes(role);

export const parseRole = (value: string): Role | null => (value === 'kanri' || value === 'ippan' ? value : null);

/** 5 回続けて失敗したらその ID を 15 分止める。セッションは 12 時間 */
export const MAX_LOGIN_SHIPPAI = 5;
export const LOCK_MINUTES = 15;
export const SESSION_HOURS = 12;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export type LoginState = { readonly shippai: number; readonly lockMade: string | null };

export const LOGIN_SHOKICHI: LoginState = { shippai: 0, lockMade: null };

/** ロック中か。lockMade は ISO 8601。その時刻を過ぎればロックは解ける */
export const isLocked = (state: LoginState, now: Date): boolean => state.lockMade !== null && Date.parse(state.lockMade) > now.getTime();

/**
 * ログインに失敗した後の状態。前のロックが解けた後の失敗は、数え直して 1 回目にする。
 * 回数が上限に達したら、now から LOCK_MINUTES 分のロックを付ける。
 */
export function afterFailure(state: LoginState, now: Date): LoginState {
  const expired = state.lockMade !== null && !isLocked(state, now);
  const shippai = (expired ? 0 : state.shippai) + 1;
  return shippai >= MAX_LOGIN_SHIPPAI
    ? { shippai, lockMade: new Date(now.getTime() + LOCK_MINUTES * MINUTE_MS).toISOString() }
    : { shippai, lockMade: null };
}

export const sessionKigen = (now: Date): string => new Date(now.getTime() + SESSION_HOURS * HOUR_MS).toISOString();

export const isExpired = (kigen: string, now: Date): boolean => Date.parse(kigen) <= now.getTime();
