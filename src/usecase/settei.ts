// 設定 (設計書 3.5)。行は 1 つだけ。基準と差の桁は 1 回の UPDATE で変える (8 章 No.2)。
import type Database from 'better-sqlite3';
import { dec, toText } from '../domain/decimal.ts';
import { okKekka, type Kekka } from '../domain/kekka.ts';
import type { SetteiInput } from '../domain/rules/settei.ts';
import { toSettei, type Row, type SetteiRow } from '../db/rows.ts';
import { whyUnchanged } from './optimistic.ts';

/** 旧の既定値 (02 §2.2)。新しく作る DB の最初の設定 */
const SHOKICHI: SetteiInput = {
  kaishaMei: '',
  kojoMei: '',
  hanteiKijun: { 1: dec('1'), 2: dec('2'), 3: dec('1'), 4: dec('3'), 5: dec('3'), 6: dec('3') },
  saKeta: 0,
};

const params = (input: SetteiInput): Record<string, string | number> => ({
  kaishaMei: input.kaishaMei, kojoMei: input.kojoMei, saKeta: input.saKeta,
  k1: toText(input.hanteiKijun[1]), k2: toText(input.hanteiKijun[2]), k3: toText(input.hanteiKijun[3]),
  k4: toText(input.hanteiKijun[4]), k5: toText(input.hanteiKijun[5]), k6: toText(input.hanteiKijun[6]),
});

/** 設定の行がなければ、旧の既定値で作る。あれば何もしない */
export function ensureSettei(db: Database.Database): void {
  db.prepare(
    `INSERT OR IGNORE INTO m_settei (id, kaisha_mei, kojo_mei, hantei_kijun_1, hantei_kijun_2, hantei_kijun_3, hantei_kijun_4, hantei_kijun_5, hantei_kijun_6, sa_keta)
     VALUES (1, @kaishaMei, @kojoMei, @k1, @k2, @k3, @k4, @k5, @k6, @saKeta)`,
  ).run(params(SHOKICHI));
}

export function getSettei(db: Database.Database): SetteiRow {
  const row = db.prepare('SELECT * FROM m_settei WHERE id = 1').get() as Row | undefined;
  if (row === undefined) throw new Error('m_settei に行がありません。tools/init-db.ts か移行で作ってください');
  return toSettei(row);
}

export function updateSettei(db: Database.Database, input: SetteiInput, version: number): Kekka<void> {
  return db.transaction((): Kekka<void> => {
    const result = db.prepare(
      `UPDATE m_settei SET kaisha_mei = @kaishaMei, kojo_mei = @kojoMei, hantei_kijun_1 = @k1, hantei_kijun_2 = @k2, hantei_kijun_3 = @k3,
         hantei_kijun_4 = @k4, hantei_kijun_5 = @k5, hantei_kijun_6 = @k6, sa_keta = @saKeta, version = version + 1
       WHERE id = 1 AND version = @version`,
    ).run({ ...params(input), version });
    return result.changes === 1 ? okKekka(undefined) : whyUnchanged(db, 'm_settei', 'id = 1');
  }).immediate();
}
