// 帳票 (設計書 9 章 P7、03)。保存した控えはなく、出力のたびに今のマスタと実績から作り直す (03 §4.2)。
// 読み取りだけ。全体を 1 つの読み取りトランザクションに入れ、途中で書き込みが入っても 1 つの時点の値で組み立てる。
import type Database from 'better-sqlite3';
import { isPositive, type Dec } from '../domain/decimal.ts';
import { kinshi, okKekka, type Kekka } from '../domain/kekka.ts';
import { kumitateNonyusho, type NonyushoData } from '../domain/nonyusho/kumitate.ts';
import type { BinNo } from '../domain/primitives.ts';
import { matchesNoRange, type TanniryoJoken } from '../domain/rules/tanniryo-joken.ts';
import { formatYotei, type DenpyoKey } from '../domain/shukka-key.ts';
import { tanniryoDenpyo, type TanniryoDenpyo } from '../domain/tanniryo/denpyo.ts';
import type { Bin } from '../domain/tanniryo/retsu.ts';
import type { BatchForCalc, TanniryoNyuryoku } from '../domain/tanniryo/types.ts';
import { toBin, toShiji, toTanni, type JissekiRow, type Row } from '../db/rows.ts';
import { listBatchOfDenpyo } from './dokaju.ts';
import { findHaigo } from './haigo.ts';
import { findJisseki, listJissekiOfYotei, listJissekiRange } from './jisseki.ts';
import { getSettei } from './settei.ts';

/** 判定の基準と差の桁。出力のたびに渡す値で、保存しない (設計書 8 章 No.14) */
export type Kijun = Pick<TanniryoNyuryoku, 'hanteiKijun' | 'saKeta'>;

const denpyoLabel = (key: DenpyoKey): string => `${key.shukkaBi} 出荷No ${formatYotei(key)} の伝票No ${key.ruikeiDaisu}`;

/** 今のビン全部 (使用中も未使用も)。列の割り付けは未使用のビンを列に入れず、その警告を出す (03 R-T04) */
const allBins = (db: Database.Database): readonly Bin[] => (db.prepare('SELECT * FROM m_bin ORDER BY bin_no').all() as Row[]).map(toBin).map(({ binNo, kbn, kigo, keta, shiyo }) => ({ binNo, kbn, kigo, keta, shiyo }));

function haigoTanniMap(db: Database.Database, haigoNo: string): ReadonlyMap<BinNo, Dec> {
  const rows = (db.prepare('SELECT * FROM m_haigo_tanni WHERE haigo_no = ?').all(haigoNo) as Row[]).map(toTanni);
  return new Map(rows.flatMap((r) => (r.values.tanniRyo === null ? [] : [[r.binNo, r.values.tanniRyo] as const])));
}

function shijiMap(db: Database.Database, key: DenpyoKey): ReadonlyMap<BinNo, Dec> {
  const rows = db.prepare('SELECT * FROM t_yotei_shiji WHERE shukka_bi = ? AND shukka_no = ? AND edaban = ?').all(key.shukkaBi, key.shukkaNo, key.edaban) as Row[];
  return new Map(rows.map(toShiji).map((r) => [r.binNo, r.shijiRyo] as const));
}

/**
 * 1 伝票分の計算の入力。製造量・容積割増・練量は 0 より大きいことが計算の前提 (03 R-T11、R-T27、R-T33、01 R-D05) で、
 * DB には 0 の値も入れられるので、ここで確かめる (0 だと割り算が成り立たない)。
 */
function loadInput(db: Database.Database, jisseki: JissekiRow, kijun: Kijun): Kekka<{ input: TanniryoNyuryoku; yobikata: string; yosekiWarimashi: Dec }> {
  const haigo = findHaigo(db, jisseki.haigoNo);
  if (haigo === null) return kinshi(`${denpyoLabel(jisseki.key)}: 配合 ${jisseki.haigoNo} が配合情報にありません。`);
  const batches = listBatchOfDenpyo(db, jisseki.key);
  const zero = !isPositive(jisseki.seizoRyo) ? '製造量' : !isPositive(haigo.yosekiWarimashi) ? '容積割増' : batches.some((b) => !isPositive(b.neriRyo)) ? '練量' : null;
  if (zero !== null) return kinshi(`${denpyoLabel(jisseki.key)}: ${zero}が 0 のため、計算できません。`);
  const forCalc = batches.map((b): BatchForCalc => ({ batchNo: b.key.batchNo, neriRyo: b.neriRyo, keiryoJikoku: b.keiryoJikoku, meisai: b.meisai }));
  const input: TanniryoNyuryoku = {
    seizoRyo: jisseki.seizoRyo, yosekiWarimashi: haigo.yosekiWarimashi, haigoTanni: haigoTanniMap(db, jisseki.haigoNo), shiji: shijiMap(db, jisseki.key),
    bins: allBins(db), batches: forCalc, ...kijun,
  };
  return okKekka({ input, yobikata: haigo.yobikata, yosekiWarimashi: haigo.yosekiWarimashi });
}

/** 1 伝票の計算の入力 (基準と差の桁は呼ぶ側が渡す)。伝票がなければ null。計算できない伝票は kinshi */
export function loadTanniryoNyuryoku(db: Database.Database, key: DenpyoKey, kijun: Kijun): Kekka<TanniryoNyuryoku> | null {
  return db.transaction((): Kekka<TanniryoNyuryoku> | null => {
    const jisseki = findJisseki(db, key);
    if (jisseki === null) return null;
    const loaded = loadInput(db, jisseki, kijun);
    return loaded.ok ? okKekka(loaded.value.input) : loaded;
  })();
}

/** 単位量計量印字記録の出力。印字する伝票 (出荷日・出荷No・枝番・累計台数の順) と、印字記録の右上に出す会社名 */
export type TanniryoShutsuryoku = { readonly denpyo: readonly TanniryoDenpyo[]; readonly kaishaMei: string };

/** 条件に合う伝票を計算する。計算できない伝票があれば、その伝票を示して止める (03 §1.1 の 4。旧は例外でプレビューが開かない) */
export function tanniryoShutsuryo(db: Database.Database, joken: TanniryoJoken): Kekka<TanniryoShutsuryoku> {
  return db.transaction((): Kekka<TanniryoShutsuryoku> => {
    const denpyo: TanniryoDenpyo[] = [];
    const kijun: Kijun = { hanteiKijun: joken.hanteiKijun, saKeta: joken.saKeta };
    for (const jisseki of listJissekiRange(db, joken.shukkaBiFrom, joken.shukkaBiTo)) {
      if (!matchesNoRange(jisseki.key, joken)) continue;
      const loaded = loadInput(db, jisseki, kijun);
      if (!loaded.ok) return loaded;
      const { input, yobikata } = loaded.value;
      denpyo.push(tanniryoDenpyo({
        key: jisseki.key, sekoshaMei: jisseki.sekoshaMei, genbaMei: jisseki.genbaMei, haigoNo: jisseki.haigoNo, yobikata, shaBan: jisseki.shaBan,
        seizoRyo: jisseki.seizoRyo, hatsuJikoku: jisseki.hatsuJikoku, yosekiWarimashi: input.yosekiWarimashi,
      }, input));
    }
    return okKekka({ denpyo, kaishaMei: getSettei(db).kaishaMei });
  })();
}

/** 納入書 1 伝票分の印字する文字。伝票がなければ null。累計は同じ予定の全伝票から出す (03 R-N03) */
export function findNonyusho(db: Database.Database, key: DenpyoKey): NonyushoData | null {
  return db.transaction((): NonyushoData | null => {
    const jisseki = findJisseki(db, key);
    if (jisseki === null) return null;
    const haigo = findHaigo(db, jisseki.haigoNo);
    if (haigo === null) throw new Error(`出荷実績の配合 ${jisseki.haigoNo} が配合情報にありません。DB が壊れています`);
    const settei = getSettei(db);
    return kumitateNonyusho({
      denpyoNo: key.ruikeiDaisu, shukkaBi: key.shukkaBi, sekoshaMei: jisseki.sekoshaMei, genbaMei: jisseki.genbaMei, shaBan: jisseki.shaBan,
      hatsuJikoku: jisseki.hatsuJikoku, seizoRyo: jisseki.seizoRyo,
      yoteiDenpyo: listJissekiOfYotei(db, key).map((j) => ({ ruikeiDaisu: j.key.ruikeiDaisu, hatsuJikoku: j.hatsuJikoku, seizoRyo: j.seizoRyo })),
      yobikata: haigo.yobikata, yobiKyodo: haigo.yobiKyodo, slump: haigo.slump, saidaiSunpo: haigo.saidaiSunpo, saikotsuzaiRitsu: haigo.saikotsuzaiRitsu,
      haigoBiko: haigo.biko, bins: allBins(db), haigoTanni: haigoTanniMap(db, jisseki.haigoNo), kaishaMei: settei.kaishaMei, kojoMei: settei.kojoMei,
    });
  })();
}
