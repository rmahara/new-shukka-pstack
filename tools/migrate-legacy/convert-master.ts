// マスタ 5 表 (契約、配合、ビン、配合表単位量、設定) を新 DB の行にする (設計書 2.4)。
import {
  parseBinKigo, parseBinNo, parseHaigoNo, parseKeiryoKeta, parseKeiyakuCd, parseSaKeta,
  type BinKigo, type HaigoNo, type KeiyakuCd, type SaKeta,
} from '../../src/domain/primitives.ts';
import { ZAIRYO_KBNS, type ZairyoKbn } from '../../src/domain/zairyo-kbn.ts';
import { toDecText, type DecText } from './decimal-text.ts';
import {
  checkCodeCollisions, keyText, optDecimal, optInt, optText, reqDecimal, reqInt, reqParsed, reqText,
  type Problems, type Raw, type Where,
} from './fields.ts';
import type { LegacyData } from './read.ts';
import type { BinRow, HaigoRow, HaigoTanniRow, KeiyakuRow, SetteiRow } from './types.ts';

export type MasterResult = {
  readonly keiyaku: readonly KeiyakuRow[];
  readonly haigo: readonly HaigoRow[];
  readonly bin: readonly BinRow[];
  readonly haigoTanni: readonly HaigoTanniRow[];
  /** 設定に問題があれば null (問題は problems に入っている) */
  readonly settei: SetteiRow | null;
  /** 旧の文字のまま (大文字にする前) で参照を結ぶための表。旧の比較は = なので、文字が同じものだけ結ぶ */
  readonly keiyakuByRaw: ReadonlyMap<string, KeiyakuCd>;
  readonly haigoByRaw: ReadonlyMap<string, HaigoNo>;
  /** 旧の M_BIN のビン番号そのまま (範囲外のものも含む。参照先があるかだけを見る) */
  readonly binNoRaws: ReadonlySet<unknown>;
  readonly setteiDefaulted: readonly string[];
  readonly setteiUnknownKeys: readonly string[];
};

const where = (problems: Problems, table: string, ...key: readonly unknown[]): Where => ({ problems, table, key: keyText(...key) });
const isEmpty = (raw: unknown): boolean => raw === null || raw === undefined || raw === '';
type Collision = { readonly raw: string; readonly normalized: string };

function convertKeiyaku(rows: readonly Raw[], problems: Problems) {
  const out: KeiyakuRow[] = [];
  const byRaw = new Map<string, KeiyakuCd>();
  const collisions: Collision[] = [];
  for (const r of rows) {
    const w = where(problems, 'M_KEIYAKU', r['KEIYAKU_CD']);
    const before = problems.count;
    const keiyakuCd = reqParsed(w, 'KEIYAKU_CD', r['KEIYAKU_CD'], parseKeiyakuCd, '契約コード (半角英数字とハイフン 10 文字以内)');
    const sekoshaMei = reqText(w, 'SEKOSHA_MEI', r['SEKOSHA_MEI']);
    const genbaMei = reqText(w, 'GENBA_MEI', r['GENBA_MEI']);
    const tel = optText(w, 'TEL', r['TEL']);
    if (!/^[0-9-]*$/.test(tel)) problems.add('keishiki', w.table, w.key, `TEL が数字とハイフンだけではありません: ${JSON.stringify(tel)}`);
    if (keiyakuCd !== null) {
      byRaw.set(String(r['KEIYAKU_CD']), keiyakuCd);
      collisions.push({ raw: String(r['KEIYAKU_CD']), normalized: keiyakuCd });
    }
    if (keiyakuCd === null || sekoshaMei === null || genbaMei === null || problems.count > before) continue;
    out.push({ keiyakuCd, sekoshaMei, genbaMei, genbaJusho: optText(w, 'GENBA_JUSHO', r['GENBA_JUSHO']), tel, biko: optText(w, 'BIKO', r['BIKO']) });
  }
  checkCodeCollisions(problems, 'M_KEIYAKU', 'KEIYAKU_CD', collisions);
  return { out, byRaw };
}

function convertHaigo(rows: readonly Raw[], problems: Problems) {
  const out: HaigoRow[] = [];
  const byRaw = new Map<string, HaigoNo>();
  const collisions: Collision[] = [];
  for (const r of rows) {
    const w = where(problems, 'M_HAIGO', r['HAIGO_NO']);
    const before = problems.count;
    const haigoNo = reqParsed(w, 'HAIGO_NO', r['HAIGO_NO'], parseHaigoNo, '配合番号 (半角英数字とハイフン 10 文字以内)');
    const yobikata = reqText(w, 'YOBIKATA', r['YOBIKATA']);
    const yosekiWarimashi = reqDecimal(w, 'YOSEKI_WARIMASHI', r['YOSEKI_WARIMASHI']);
    const yobiKyodo = optInt(w, 'YOBI_KYODO', r['YOBI_KYODO'], 0, 999);
    const slump = optInt(w, 'SLUMP', r['SLUMP'], 0, 999);
    const saidaiSunpo = optInt(w, 'SAIDAI_SUNPO', r['SAIDAI_SUNPO'], 0, 999);
    const saikotsuzaiRitsu = optDecimal(w, 'SAIKOTSUZAI_RITSU', r['SAIKOTSUZAI_RITSU']);
    if (haigoNo !== null) {
      byRaw.set(String(r['HAIGO_NO']), haigoNo);
      collisions.push({ raw: String(r['HAIGO_NO']), normalized: haigoNo });
    }
    if (haigoNo === null || yobikata === null || yosekiWarimashi === null || problems.count > before) continue;
    out.push({
      haigoNo, yobikata, yobiKyodo, slump, saidaiSunpo, cementShurui: optText(w, 'CEMENT_SHURUI', r['CEMENT_SHURUI']),
      yosekiWarimashi, biko: optText(w, 'BIKO', r['BIKO']), saikotsuzaiRitsu,
    });
  }
  checkCodeCollisions(problems, 'M_HAIGO', 'HAIGO_NO', collisions);
  return { out, byRaw };
}

const parseZairyoKbn = (n: number): ZairyoKbn | null => ZAIRYO_KBNS.find((k) => k === n) ?? null;
const parseShiyo = (n: number): 0 | 1 | null => (n === 0 || n === 1 ? n : null);

function convertBin(rows: readonly Raw[], problems: Problems): BinRow[] {
  const out: BinRow[] = [];
  const collisions: Collision[] = [];
  for (const r of rows) {
    const w = where(problems, 'M_BIN', r['BIN_NO']);
    const before = problems.count;
    const binNo = reqInt(w, 'BIN_NO', r['BIN_NO'], parseBinNo, 'ビン番号 (1〜13)');
    const zairyoKbn = reqInt(w, 'ZAIRYO_KBN', r['ZAIRYO_KBN'], parseZairyoKbn, '材料区分 (1〜6)');
    const zairyoMei = reqText(w, 'ZAIRYO_MEI', r['ZAIRYO_MEI']);
    const keiryoKeta = reqInt(w, 'KEIRYO_KETA', r['KEIRYO_KETA'], parseKeiryoKeta, '計量値の小数桁 (0〜4)');
    const shiyo = reqInt(w, 'SHIYO_FLG', r['SHIYO_FLG'], parseShiyo, '使用フラグ (0 か 1)');
    const binKigo = reqParsed<BinKigo>(w, 'BIN_KIGO', r['BIN_KIGO'], parseBinKigo, 'ビン記号 (半角英数字 5 文字以内)');
    if (binKigo !== null) collisions.push({ raw: String(r['BIN_KIGO']), normalized: binKigo });
    if (binNo === null || zairyoKbn === null || zairyoMei === null || keiryoKeta === null || shiyo === null || binKigo === null || problems.count > before) continue;
    out.push({ binNo, zairyoKbn, zairyoMei, keiryoKeta, shiyo, binKigo });
  }
  checkCodeCollisions(problems, 'M_BIN', 'BIN_KIGO', collisions);
  return out;
}

function convertHaigoTanni(
  rows: readonly Raw[], haigoByRaw: ReadonlyMap<string, HaigoNo>, binNoRaws: ReadonlySet<unknown>, problems: Problems,
): HaigoTanniRow[] {
  const out: HaigoTanniRow[] = [];
  for (const r of rows) {
    const w = where(problems, 'M_HAIGO_TANNI', r['HAIGO_NO'], r['BIN_NO']);
    const before = problems.count;
    const haigoNo = haigoByRaw.get(String(r['HAIGO_NO']));
    if (haigoNo === undefined) problems.add('oya-nashi', w.table, w.key, `配合 ${String(r['HAIGO_NO'])} が M_HAIGO にありません`);
    if (!binNoRaws.has(r['BIN_NO'])) problems.add('oya-nashi', w.table, w.key, `ビン ${String(r['BIN_NO'])} が M_BIN にありません`);
    const binNo = reqInt(w, 'BIN_NO', r['BIN_NO'], parseBinNo, 'ビン番号 (1〜13)');
    const haigoRyo = optDecimal(w, 'HAIGO_RYO', r['HAIGO_RYO']);
    const tanniRyo = optDecimal(w, 'TANNI_RYO', r['TANNI_RYO']);
    const kongoHiritsu = optDecimal(w, 'KONGO_HIRITSU', r['KONGO_HIRITSU']);
    if ([r['HAIGO_RYO'], r['TANNI_RYO'], r['KONGO_HIRITSU']].every(isEmpty)) {
      problems.add('hissu-ake', w.table, w.key, 'HAIGO_RYO、TANNI_RYO、KONGO_HIRITSU が全部空です (全部空の行は持たない決まり。02 H-13)');
    }
    if (haigoNo === undefined || binNo === null || problems.count > before) continue;
    out.push({ haigoNo, binNo, haigoRyo, tanniRyo, kongoHiritsu });
  }
  return out;
}

const KIJUN_KEYS = ['HANTEI_KIJUN_1', 'HANTEI_KIJUN_2', 'HANTEI_KIJUN_3', 'HANTEI_KIJUN_4', 'HANTEI_KIJUN_5', 'HANTEI_KIJUN_6'] as const;
const SA_KEY = 'GOSA_INJI_KETA';
const KNOWN_SETTEI_KEYS: ReadonlySet<string> = new Set(['KAISHA_MEI', 'KOJO_MEI', ...KIJUN_KEYS, SA_KEY]);
/** 旧の既定値 (Common/DbInitSample.cs)。設定のキーがないときだけ使う */
const DEFAULT_KIJUN = ['1', '2', '1', '3', '3', '3'] as const;
const DEFAULT_SA_KETA: SaKeta = 0;

const defaultDec = (literal: string): DecText => {
  const parsed = toDecText(literal);
  if (parsed === null) throw new Error(`10 進の文字ではありません: ${literal}`);
  return parsed;
};

/** 設定のキーと値の行を、型の付いた 1 行にする。キーがない (値が空) ものは旧の既定値で埋め、キーを記録する */
function convertSettei(rows: readonly Raw[], problems: Problems) {
  const values = new Map(rows.map((r) => [String(r['SETTEI_KEY']), r['SETTEI_CHI']] as const));
  const defaulted: string[] = [];
  const read = <T>(key: string, fallback: T, parse: (w: Where, raw: unknown) => T | null): T | null => {
    const raw = values.get(key);
    if (isEmpty(raw)) {
      defaulted.push(key);
      return fallback;
    }
    return parse(where(problems, 'M_SETTEI', key), raw);
  };
  const text = (key: string): string => read(key, '', (w, raw) => optText(w, key, raw)) ?? '';
  const kaishaMei = text('KAISHA_MEI');
  const kojoMei = text('KOJO_MEI');
  const kijun = KIJUN_KEYS.map((key, i) => read(key, defaultDec(DEFAULT_KIJUN[i] ?? '0'), (w, raw) => reqDecimal(w, key, raw)));
  const saKeta = read(SA_KEY, DEFAULT_SA_KETA, (w, raw) => {
    const parsed = typeof raw === 'string' || typeof raw === 'number' ? parseSaKeta(raw) : null;
    if (parsed === null) problems.add('keishiki', w.table, w.key, `${SA_KEY} が 0〜2 の整数ではありません: ${JSON.stringify(raw)}`);
    return parsed;
  });
  const unknownKeys = [...values.keys()].filter((k) => !KNOWN_SETTEI_KEYS.has(k));
  const hanteiKijun = kijun.filter((k): k is DecText => k !== null);
  if (hanteiKijun.length !== KIJUN_KEYS.length || saKeta === null) return { settei: null, defaulted, unknownKeys };
  return { settei: { kaishaMei, kojoMei, hanteiKijun, saKeta } satisfies SetteiRow, defaulted, unknownKeys };
}

export function convertMaster(legacy: LegacyData, problems: Problems): MasterResult {
  const keiyaku = convertKeiyaku(legacy.M_KEIYAKU, problems);
  const haigo = convertHaigo(legacy.M_HAIGO, problems);
  const bin = convertBin(legacy.M_BIN, problems);
  const binNoRaws = new Set(legacy.M_BIN.map((r) => r['BIN_NO']));
  const haigoTanni = convertHaigoTanni(legacy.M_HAIGO_TANNI, haigo.byRaw, binNoRaws, problems);
  const { settei, defaulted, unknownKeys } = convertSettei(legacy.M_SETTEI, problems);
  return {
    keiyaku: keiyaku.out, haigo: haigo.out, bin, haigoTanni, settei,
    keiyakuByRaw: keiyaku.byRaw, haigoByRaw: haigo.byRaw, binNoRaws,
    setteiDefaulted: defaulted, setteiUnknownKeys: unknownKeys,
  };
}
