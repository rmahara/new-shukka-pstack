// 取引の 4 表のうち、予定・出荷指示配合値・伝票を新 DB の行にする (設計書 2.4、2.6 の 1、4〜6)。
// 動荷重は convert-batch.ts。
import {
  parseBinNo, parseEdaban, parseJikoku, parseRuikeiDaisu, parseShukkaBi, parseShukkaNo, parseTojitsuRuikeiDaisu,
} from '../../src/domain/primitives.ts';
import { groupBy, keyText, optText, reqDecimal, reqInt, reqParsed, reqText, setKey, type Problems, type Raw, type Where } from './fields.ts';
import type { MasterResult } from './convert-master.ts';
import type { LegacyData } from './read.ts';
import type { JissekiRow, ShukkaRow, YoteiRow, YoteiShijiRow } from './types.ts';

export type TorihikiResult = {
  readonly shukka: readonly ShukkaRow[];
  readonly yotei: readonly YoteiRow[];
  readonly yoteiShiji: readonly YoteiShijiRow[];
  readonly jisseki: readonly JissekiRow[];
  readonly shijiNullSkipped: number;
  /** 旧の T_JISSEKI のキーそのまま (動荷重の親があるかを見る) */
  readonly jissekiKeyRaws: ReadonlySet<string>;
};

const where = (problems: Problems, table: string, ...key: readonly unknown[]): Where => ({ problems, table, key: keyText(...key) });
const yoteiKey = (r: Raw): string => setKey(r['SHUKKA_BI'], r['SHUKKA_NO'], r['EDABAN']);
const isEmpty = (raw: unknown): boolean => raw === null || raw === undefined || raw === '';

/** 予定の出荷No・契約・配合の対応を調べる (2.6 の 5)。調べるのは、型にできた予定だけ */
type YoteiFact = { readonly bi: string; readonly no: number; readonly edaban: number; readonly keiyakuCd: string; readonly haigoNo: string };

function checkShukkaNoKeiyaku(facts: readonly YoteiFact[], problems: Problems): void {
  const report = (key: string, message: string): void => problems.add('shukka-no-keiyaku', 'T_YOTEI', key, message);
  for (const [, group] of groupBy(facts, (f) => setKey(f.bi, f.no))) {
    const keiyaku = [...new Set(group.map((f) => f.keiyakuCd))];
    const [first] = group;
    if (first !== undefined && keiyaku.length > 1) report(keyText(first.bi, first.no), `同じ出荷日・出荷No に契約が ${keiyaku.length} つあります: ${keiyaku.join(', ')}`);
  }
  for (const [, group] of groupBy(facts, (f) => setKey(f.bi, f.keiyakuCd))) {
    const nos = [...new Set(group.map((f) => f.no))];
    const [first] = group;
    if (first !== undefined && nos.length > 1) report(keyText(first.bi, first.keiyakuCd), `同じ出荷日・同じ契約に出荷No が ${nos.length} つあります: ${nos.join(', ')}`);
  }
  for (const [, group] of groupBy(facts, (f) => setKey(f.bi, f.no, f.haigoNo))) {
    const [first] = group;
    if (first !== undefined && group.length > 1) {
      report(keyText(first.bi, first.no, first.haigoNo), `同じ出荷日・出荷No・配合の予定が ${group.length} 件あります (枝番 ${group.map((f) => f.edaban).join(', ')})`);
    }
  }
}

function convertYotei(legacy: LegacyData, master: MasterResult, problems: Problems) {
  const yotei: YoteiRow[] = [];
  const shukkaByKey = new Map<string, ShukkaRow>();
  const facts: YoteiFact[] = [];
  for (const r of legacy.T_YOTEI) {
    const w = where(problems, 'T_YOTEI', r['SHUKKA_BI'], r['SHUKKA_NO'], r['EDABAN']);
    const before = problems.count;
    const shukkaBi = reqParsed(w, 'SHUKKA_BI', r['SHUKKA_BI'], parseShukkaBi, '出荷日 (yyyy-MM-dd)');
    const shukkaNo = reqInt(w, 'SHUKKA_NO', r['SHUKKA_NO'], parseShukkaNo, '出荷No (1〜999)');
    const edaban = reqInt(w, 'EDABAN', r['EDABAN'], parseEdaban, '枝番 (1〜99)');
    const keiyakuText = reqText(w, 'KEIYAKU_CD', r['KEIYAKU_CD']);
    const haigoText = reqText(w, 'HAIGO_NO', r['HAIGO_NO']);
    const keiyakuCd = keiyakuText === null ? undefined : master.keiyakuByRaw.get(keiyakuText);
    const haigoNo = haigoText === null ? undefined : master.haigoByRaw.get(haigoText);
    if (keiyakuText !== null && keiyakuCd === undefined) problems.add('oya-nashi', w.table, w.key, `契約 ${keiyakuText} が M_KEIYAKU にありません`);
    if (haigoText !== null && haigoNo === undefined) problems.add('oya-nashi', w.table, w.key, `配合 ${haigoText} が M_HAIGO にありません`);
    const yoteiSuryo = reqDecimal(w, 'YOTEI_SURYO', r['YOTEI_SURYO']);
    const kaishiJikoku = reqParsed(w, 'KAISHI_JIKOKU', r['KAISHI_JIKOKU'], parseJikoku, '時刻 (HH:mm)');
    if (shukkaBi !== null && shukkaNo !== null && edaban !== null && keiyakuCd !== undefined && haigoNo !== undefined) {
      facts.push({ bi: shukkaBi, no: shukkaNo, edaban, keiyakuCd, haigoNo });
      const key = setKey(shukkaBi, shukkaNo);
      if (!shukkaByKey.has(key)) shukkaByKey.set(key, { shukkaBi, shukkaNo, keiyakuCd });
    }
    if (shukkaBi === null || shukkaNo === null || edaban === null || haigoNo === undefined || yoteiSuryo === null || kaishiJikoku === null || problems.count > before) continue;
    yotei.push({ shukkaBi, shukkaNo, edaban, haigoNo, yoteiSuryo, kaishiJikoku, biko: optText(w, 'BIKO', r['BIKO']) });
  }
  checkShukkaNoKeiyaku(facts, problems);
  return { yotei, shukka: [...shukkaByKey.values()] };
}

function convertShiji(legacy: LegacyData, master: MasterResult, yoteiKeys: ReadonlySet<string>, problems: Problems) {
  const out: YoteiShijiRow[] = [];
  let skipped = 0;
  for (const r of legacy.T_YOTEI_SHIJI) {
    // SHIJI_RYO が空の行は、旧の帳票が「行がない」と同じに扱う。移さない (設計書 2.5)
    if (isEmpty(r['SHIJI_RYO'])) {
      skipped += 1;
      continue;
    }
    const w = where(problems, 'T_YOTEI_SHIJI', r['SHUKKA_BI'], r['SHUKKA_NO'], r['EDABAN'], r['BIN_NO']);
    const before = problems.count;
    if (!yoteiKeys.has(yoteiKey(r))) problems.add('oya-nashi', w.table, w.key, '出荷指示配合値の予定が T_YOTEI にありません');
    if (!master.binNoRaws.has(r['BIN_NO'])) problems.add('oya-nashi', w.table, w.key, `ビン ${String(r['BIN_NO'])} が M_BIN にありません`);
    const shukkaBi = reqParsed(w, 'SHUKKA_BI', r['SHUKKA_BI'], parseShukkaBi, '出荷日 (yyyy-MM-dd)');
    const shukkaNo = reqInt(w, 'SHUKKA_NO', r['SHUKKA_NO'], parseShukkaNo, '出荷No (1〜999)');
    const edaban = reqInt(w, 'EDABAN', r['EDABAN'], parseEdaban, '枝番 (1〜99)');
    const binNo = reqInt(w, 'BIN_NO', r['BIN_NO'], parseBinNo, 'ビン番号 (1〜13)');
    const shijiRyo = reqDecimal(w, 'SHIJI_RYO', r['SHIJI_RYO']);
    if (shukkaBi === null || shukkaNo === null || edaban === null || binNo === null || shijiRyo === null || problems.count > before) continue;
    out.push({ shukkaBi, shukkaNo, edaban, binNo, shijiRyo });
  }
  return { out, skipped };
}

/** 伝票の写しの契約・配合が予定と同じか (2.6 の 6)。文字のまま比べる */
function checkCopy(r: Raw, yotei: Raw, w: Where): void {
  for (const column of ['KEIYAKU_CD', 'HAIGO_NO'] as const) {
    const copy = r[column] ?? null;
    if (copy !== yotei[column]) {
      w.problems.add('utsushi-chigai', w.table, w.key, `${column} の写し ${JSON.stringify(copy)} が予定の ${JSON.stringify(yotei[column] ?? null)} と違います`);
    }
  }
}

/** 当日伝票累計台数の重なり (2.6 の 4) */
function checkTojitsuRuikei(facts: readonly { readonly bi: string; readonly tojitsu: number; readonly denpyo: string }[], problems: Problems): void {
  for (const [, group] of groupBy(facts, (f) => setKey(f.bi, f.tojitsu))) {
    const [first] = group;
    if (first === undefined || group.length < 2) continue;
    problems.add('ruikei-juufuku', 'T_JISSEKI', keyText(first.bi, first.tojitsu), `同じ出荷日の当日伝票累計台数 ${first.tojitsu} が ${group.length} 件の伝票にあります: ${group.map((f) => f.denpyo).join(', ')}`);
  }
}

function convertJisseki(legacy: LegacyData, yoteiByKey: ReadonlyMap<string, Raw>, problems: Problems): JissekiRow[] {
  const out: JissekiRow[] = [];
  const tojitsuFacts: { bi: string; tojitsu: number; denpyo: string }[] = [];
  for (const r of legacy.T_JISSEKI) {
    const w = where(problems, 'T_JISSEKI', r['SHUKKA_BI'], r['SHUKKA_NO'], r['EDABAN'], r['RUIKEI_DAISU']);
    const before = problems.count;
    const parent = yoteiByKey.get(yoteiKey(r));
    if (parent === undefined) problems.add('oya-nashi', w.table, w.key, '伝票の予定が T_YOTEI にありません');
    else checkCopy(r, parent, w);
    const shukkaBi = reqParsed(w, 'SHUKKA_BI', r['SHUKKA_BI'], parseShukkaBi, '出荷日 (yyyy-MM-dd)');
    const shukkaNo = reqInt(w, 'SHUKKA_NO', r['SHUKKA_NO'], parseShukkaNo, '出荷No (1〜999)');
    const edaban = reqInt(w, 'EDABAN', r['EDABAN'], parseEdaban, '枝番 (1〜99)');
    const ruikeiDaisu = reqInt(w, 'RUIKEI_DAISU', r['RUIKEI_DAISU'], parseRuikeiDaisu, '累計台数 (1 以上)');
    const tojitsuRuikeiDaisu = reqInt(w, 'TOJITSU_RUIKEI_DAISU', r['TOJITSU_RUIKEI_DAISU'], parseTojitsuRuikeiDaisu, '当日伝票累計台数 (1 以上)');
    const shaBan = reqText(w, 'SHA_BAN', r['SHA_BAN']);
    const seizoRyo = reqDecimal(w, 'SEIZO_RYO', r['SEIZO_RYO']);
    const hatsuJikoku = reqParsed(w, 'HATSU_JIKOKU', r['HATSU_JIKOKU'], parseJikoku, '時刻 (HH:mm)');
    if (shukkaBi !== null && tojitsuRuikeiDaisu !== null) tojitsuFacts.push({ bi: shukkaBi, tojitsu: tojitsuRuikeiDaisu, denpyo: w.key });
    if (
      shukkaBi === null || shukkaNo === null || edaban === null || ruikeiDaisu === null || tojitsuRuikeiDaisu === null ||
      shaBan === null || seizoRyo === null || hatsuJikoku === null || problems.count > before
    ) continue;
    out.push({ shukkaBi, shukkaNo, edaban, ruikeiDaisu, tojitsuRuikeiDaisu, shaBan, seizoRyo, hatsuJikoku });
  }
  checkTojitsuRuikei(tojitsuFacts, problems);
  return out;
}

export function convertTorihiki(legacy: LegacyData, master: MasterResult, problems: Problems): TorihikiResult {
  const yoteiByKey = new Map(legacy.T_YOTEI.map((r) => [yoteiKey(r), r] as const));
  const { yotei, shukka } = convertYotei(legacy, master, problems);
  const { out: yoteiShiji, skipped } = convertShiji(legacy, master, new Set(yoteiByKey.keys()), problems);
  const jisseki = convertJisseki(legacy, yoteiByKey, problems);
  return {
    shukka, yotei, yoteiShiji, jisseki, shijiNullSkipped: skipped,
    jissekiKeyRaws: new Set(legacy.T_JISSEKI.map((r) => setKey(r['SHUKKA_BI'], r['SHUKKA_NO'], r['EDABAN'], r['RUIKEI_DAISU']))),
  };
}
