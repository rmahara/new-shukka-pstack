import type { BatchNo, Edaban, RuikeiDaisu, ShukkaBi, ShukkaNo } from './primitives.ts';

export type YoteiKey = { readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly edaban: Edaban };
export type DenpyoKey = YoteiKey & { readonly ruikeiDaisu: RuikeiDaisu };
export type BatchKey = DenpyoKey & { readonly batchNo: BatchNo };

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** 「出荷No-枝番」(例: 001-01)。 */
export const formatYotei = (key: YoteiKey): string => `${pad(key.shukkaNo, 3)}-${pad(key.edaban, 2)}`;

/** 「出荷No-枝番-累計台数」(例: 001-01-02)。累計台数が 3 桁になればそのまま伸びる。 */
export const formatDenpyo = (key: DenpyoKey): string => `${formatYotei(key)}-${pad(key.ruikeiDaisu, 2)}`;
