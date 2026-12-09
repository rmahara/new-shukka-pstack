// 動荷重 (T_DOKAJU の「バッチ × ビン」の行) を、バッチの見出しと明細に分ける (設計書 2.2 の案 B、2.6)。
import { cmp, parseDec, type Dec } from '../../src/domain/decimal.ts';
import {
  parseBatchNo, parseBinNo, parseEdaban, parseJikoku, parseRuikeiBatchNo, parseRuikeiDaisu, parseShukkaBi, parseShukkaNo,
  type Jikoku, type RuikeiBatchNo,
} from '../../src/domain/primitives.ts';
import type { DecText } from './decimal-text.ts';
import { groupBy, keyText, optDecimal, reqInt, reqParsed, setKey, type Problems, type Raw, type Where } from './fields.ts';
import type { MasterResult } from './convert-master.ts';
import type { LegacyData } from './read.ts';
import type { BatchMeisaiRow, BatchRow } from './types.ts';

export type BatchResult = {
  readonly batch: readonly BatchRow[];
  readonly batchMeisai: readonly BatchMeisaiRow[];
  /** バッチの値が行ごとに違い、読み方 (01 R-D15) で 1 つにしたバッチの数 */
  readonly valuesMerged: number;
  /** 計量時刻が空で、NULL にしたバッチの数 */
  readonly keiryoJikokuNull: number;
};

const isEmpty = (raw: unknown): boolean => raw === null || raw === undefined || raw === '';
const BATCH_COLUMNS = ['RUIKEI_BATCH_NO', 'KEIRYO_JIKOKU', 'NERI_RYO'] as const;

/** バッチ単位の 3 つの値が、行の間で食い違っているか。空 (NULL と空の文字) は同じとみなす */
const isMerged = (rows: readonly Raw[]): boolean =>
  BATCH_COLUMNS.some((column) => new Set(rows.map((r) => (isEmpty(r[column]) ? '' : String(r[column])))).size > 1);

/** 数値として一番大きい練量。値が同じなら先に出た文字 (ビン番号の小さい行) を使う */
function maxNeri(values: readonly DecText[]): DecText | null {
  let best: { text: DecText; dec: Dec } | null = null;
  for (const text of values) {
    const dec = parseDec(text);
    if (dec !== null && (best === null || cmp(dec, best.dec) > 0)) best = { text, dec };
  }
  return best?.text ?? null;
}

type Header = { readonly ruikeiBatchNo: RuikeiBatchNo; readonly keiryoJikoku: Jikoku | null; readonly neriRyo: DecText };

/** バッチの見出しの値を、行の値から 1 つにする (01 R-D15。計量時刻は最大、練量は数値の最大、当日累計バッチ数は最大) */
function readHeader(rows: readonly Raw[], w: Where): Header | null {
  const rowWhere = (r: Raw): Where => ({ ...w, key: keyText(w.key, r['BIN_NO']) });
  const ruikei = rows.flatMap((r) => (isEmpty(r['RUIKEI_BATCH_NO']) ? [] : [reqInt(rowWhere(r), 'RUIKEI_BATCH_NO', r['RUIKEI_BATCH_NO'], parseRuikeiBatchNo, '当日累計バッチ数 (1〜999)')]));
  const jikoku = rows.flatMap((r) => (isEmpty(r['KEIRYO_JIKOKU']) ? [] : [reqParsed(rowWhere(r), 'KEIRYO_JIKOKU', r['KEIRYO_JIKOKU'], parseJikoku, '時刻 (HH:mm)')]));
  const neriRows = rows.filter((r) => !isEmpty(r['NERI_RYO']));
  const neri = neriRows.flatMap((r) => optDecimal(rowWhere(r), 'NERI_RYO', r['NERI_RYO']) ?? []);
  const ruikeiMax = ruikei.reduce<RuikeiBatchNo | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);
  const jikokuMax = jikoku.reduce<Jikoku | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);
  const neriMax = maxNeri(neri);
  if (ruikei.length === 0) w.problems.add('hissu-ake', w.table, w.key, 'RUIKEI_BATCH_NO が全部の行で空です');
  if (neriRows.length === 0) w.problems.add('hissu-ake', w.table, w.key, 'NERI_RYO が全部の行で空です');
  return ruikeiMax === null || neriMax === null ? null : { ruikeiBatchNo: ruikeiMax, keiryoJikoku: jikokuMax, neriRyo: neriMax };
}

export function convertBatch(legacy: LegacyData, master: MasterResult, jissekiKeyRaws: ReadonlySet<string>, problems: Problems): BatchResult {
  const batch: BatchRow[] = [];
  const batchMeisai: BatchMeisaiRow[] = [];
  const ruikeiFacts: { bi: string; ruikei: number; batch: string }[] = [];
  let valuesMerged = 0;
  let keiryoJikokuNull = 0;

  const groups = groupBy(legacy.T_DOKAJU, (r) => setKey(r['SHUKKA_BI'], r['SHUKKA_NO'], r['EDABAN'], r['RUIKEI_DAISU'], r['BATCH_NO']));
  for (const rows of groups.values()) {
    const [first] = rows;
    if (first === undefined) continue;
    const w: Where = { problems, table: 'T_DOKAJU', key: keyText(first['SHUKKA_BI'], first['SHUKKA_NO'], first['EDABAN'], first['RUIKEI_DAISU'], first['BATCH_NO']) };
    if (!jissekiKeyRaws.has(setKey(first['SHUKKA_BI'], first['SHUKKA_NO'], first['EDABAN'], first['RUIKEI_DAISU']))) {
      problems.add('oya-nashi', w.table, w.key, `バッチの伝票が T_JISSEKI にありません (${rows.length} 行)`);
    }
    const shukkaBi = reqParsed(w, 'SHUKKA_BI', first['SHUKKA_BI'], parseShukkaBi, '出荷日 (yyyy-MM-dd)');
    const shukkaNo = reqInt(w, 'SHUKKA_NO', first['SHUKKA_NO'], parseShukkaNo, '出荷No (1〜999)');
    const edaban = reqInt(w, 'EDABAN', first['EDABAN'], parseEdaban, '枝番 (1〜99)');
    const ruikeiDaisu = reqInt(w, 'RUIKEI_DAISU', first['RUIKEI_DAISU'], parseRuikeiDaisu, '累計台数 (1 以上)');
    const batchNo = reqInt(w, 'BATCH_NO', first['BATCH_NO'], parseBatchNo, 'バッチ数 (1〜99)');
    const header = readHeader(rows, w);
    if (isMerged(rows)) valuesMerged += 1;
    if (header !== null && header.keiryoJikoku === null) keiryoJikokuNull += 1;
    if (shukkaBi === null || shukkaNo === null || edaban === null || ruikeiDaisu === null || batchNo === null || header === null) continue;

    const denpyo = { shukkaBi, shukkaNo, edaban, ruikeiDaisu, batchNo };
    batch.push({ ...denpyo, ...header });
    ruikeiFacts.push({ bi: shukkaBi, ruikei: header.ruikeiBatchNo, batch: w.key });
    batchMeisai.push(...convertMeisai(rows, denpyo, w, master));
  }
  checkRuikeiBatch(ruikeiFacts, problems);
  return { batch, batchMeisai, valuesMerged, keiryoJikokuNull };
}

type DenpyoColumns = Pick<BatchRow, 'shukkaBi' | 'shukkaNo' | 'edaban' | 'ruikeiDaisu' | 'batchNo'>;

/** 明細の行 (バッチ × ビン)。設定値と計量値の両方がある行だけを持つ (01 R-D06、R-D10) */
function convertMeisai(rows: readonly Raw[], denpyo: DenpyoColumns, batchWhere: Where, master: MasterResult): BatchMeisaiRow[] {
  const { problems } = batchWhere;
  const out: BatchMeisaiRow[] = [];
  for (const r of rows) {
    const w: Where = { ...batchWhere, key: keyText(batchWhere.key, r['BIN_NO']) };
    const before = problems.count;
    if (!master.binNoRaws.has(r['BIN_NO'])) problems.add('oya-nashi', w.table, w.key, `ビン ${String(r['BIN_NO'])} が M_BIN にありません`);
    const binNo = reqInt(w, 'BIN_NO', r['BIN_NO'], parseBinNo, 'ビン番号 (1〜13)');
    const setteiChi = optDecimal(w, 'SETTEI_CHI', r['SETTEI_CHI']);
    const keiryoChi = optDecimal(w, 'KEIRYO_CHI', r['KEIRYO_CHI']);
    const hyomensuiRitsu = optDecimal(w, 'HYOMENSUI_RITSU', r['HYOMENSUI_RITSU']);
    const [setteiEmpty, keiryoEmpty] = [isEmpty(r['SETTEI_CHI']), isEmpty(r['KEIRYO_CHI'])];
    if (setteiEmpty !== keiryoEmpty) {
      problems.add('hissu-ake', w.table, w.key, `${setteiEmpty ? 'SETTEI_CHI' : 'KEIRYO_CHI'} だけが空です (設定値と計量値は両方ある行だけを持つ。01 R-D06)`);
    } else if (setteiEmpty) {
      const note = isEmpty(r['HYOMENSUI_RITSU']) ? '' : 'HYOMENSUI_RITSU だけがある行です。';
      problems.add('hissu-ake', w.table, w.key, `${note}SETTEI_CHI と KEIRYO_CHI がともに空です (01 R-D06)`);
    }
    if (binNo === null || setteiChi === null || keiryoChi === null || problems.count > before) continue;
    out.push({ ...denpyo, binNo, setteiChi, keiryoChi, hyomensuiRitsu });
  }
  return out;
}

/** 当日累計バッチ数の重なり (2.6 の 4)。見出しの値で調べる */
function checkRuikeiBatch(facts: readonly { readonly bi: string; readonly ruikei: number; readonly batch: string }[], problems: Problems): void {
  for (const [, group] of groupBy(facts, (f) => setKey(f.bi, f.ruikei))) {
    const [first] = group;
    if (first === undefined || group.length < 2) continue;
    problems.add('ruikei-juufuku', 'T_DOKAJU', keyText(first.bi, first.ruikei), `同じ出荷日の当日累計バッチ数 ${first.ruikei} が ${group.length} 個のバッチにあります: ${group.map((f) => f.batch).join(', ')}`);
  }
}
