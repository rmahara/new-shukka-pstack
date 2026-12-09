export type TsugiNo = { readonly ok: true; readonly no: number } | { readonly ok: false };

/**
 * 最大 + 1 を返す (設計書 4.1)。1 件もなければ 1。
 * 上限を超えるときは振らない。上限のない番号は jogen に null を渡す。
 */
export function tsugiNo(saidai: number | null, jogen: number | null): TsugiNo {
  const no = (saidai ?? 0) + 1;
  return jogen !== null && no > jogen ? { ok: false } : { ok: true, no };
}
