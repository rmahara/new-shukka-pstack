import {
  parseBatchNo, parseEdaban, parseRuikeiDaisu, parseShukkaNo, type BatchNo, type Edaban, type RuikeiDaisu, type ShukkaBi, type ShukkaNo,
} from './primitives.ts';

export type YoteiKey = { readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly edaban: Edaban };
export type DenpyoKey = YoteiKey & { readonly ruikeiDaisu: RuikeiDaisu };
export type BatchKey = DenpyoKey & { readonly batchNo: BatchNo };

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** 「出荷No-枝番」(例: 001-01)。 */
export const formatYotei = (key: YoteiKey): string => `${pad(key.shukkaNo, 3)}-${pad(key.edaban, 2)}`;

/** 「出荷No-枝番-累計台数」(例: 001-01-02)。累計台数が 3 桁になればそのまま伸びる。 */
export const formatDenpyo = (key: DenpyoKey): string => `${formatYotei(key)}-${pad(key.ruikeiDaisu, 2)}`;

/** URL の「001-01」を、出荷日と合わせて予定のキーにする。ハイフンで区切った数字の個数が合い、どれも範囲内の半角数字であること (01 §0.2) */
export function parseYoteiKey(shukkaBi: ShukkaBi, text: string): YoteiKey | null {
  const parts = text.split('-');
  if (parts.length !== 2) return null;
  const shukkaNo = parseShukkaNo(parts[0] ?? '');
  const edaban = parseEdaban(parts[1] ?? '');
  return shukkaNo === null || edaban === null ? null : { shukkaBi, shukkaNo, edaban };
}

/** URL の「001-01-02」を、出荷日と合わせて伝票のキーにする */
export function parseDenpyoKey(shukkaBi: ShukkaBi, text: string): DenpyoKey | null {
  const cut = text.lastIndexOf('-');
  if (cut < 0) return null;
  const yotei = parseYoteiKey(shukkaBi, text.slice(0, cut));
  const ruikeiDaisu = parseRuikeiDaisu(text.slice(cut + 1));
  return yotei === null || ruikeiDaisu === null ? null : { ...yotei, ruikeiDaisu };
}

/** 「出荷No-枝番-累計台数-バッチ数」(例: 001-01-02-03)。URL とメッセージで使う */
export const formatBatch = (key: BatchKey): string => `${formatDenpyo(key)}-${pad(key.batchNo, 2)}`;

/** URL の「001-01-02-03」を、出荷日と合わせてバッチのキーにする */
export function parseBatchKey(shukkaBi: ShukkaBi, text: string): BatchKey | null {
  const cut = text.lastIndexOf('-');
  if (cut < 0) return null;
  const denpyo = parseDenpyoKey(shukkaBi, text.slice(0, cut));
  const batchNo = parseBatchNo(text.slice(cut + 1));
  return denpyo === null || batchNo === null ? null : { ...denpyo, batchNo };
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 日本時間の今日 (設計書 6.3)。サーバーの時刻帯に頼らない */
export const nihonBi = (now: Date): ShukkaBi => new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10) as ShukkaBi;
