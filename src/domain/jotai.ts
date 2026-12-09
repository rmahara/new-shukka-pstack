// 予定と伝票の状態は列に持たず、子の件数で決める (設計書 3.6、01 §2.6)。
export type YoteiJotai = { readonly kind: 'jisseki_nashi' } | { readonly kind: 'jisseki_ari'; readonly kensu: number }; // 削除できるのは前者だけ (01 R-Y07)
export type DenpyoJotai = { readonly kind: 'batch_nashi' } | { readonly kind: 'batch_ari'; readonly kensu: number }; // 同上 (01 R-J08)

export const yoteiJotai = (jissekiKensu: number): YoteiJotai => (jissekiKensu > 0 ? { kind: 'jisseki_ari', kensu: jissekiKensu } : { kind: 'jisseki_nashi' });
export const denpyoJotai = (batchKensu: number): DenpyoJotai => (batchKensu > 0 ? { kind: 'batch_ari', kensu: batchKensu } : { kind: 'batch_nashi' });
