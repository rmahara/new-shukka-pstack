// 設計書 9 章 P3 の完了条件「新 DB から読んだ伝票 2026-12-01 001-01-01 で、P2 の照合テストが同じ結果になる」。
// 旧サンプルのこの伝票の値 (test/golden/ の固定データ) を旧の形の DB にし、移行して、新 DB から読み直す。
// 実サンプル DB で同じことを確かめるのは real-sample.test.ts。ここはサンプル DB がなくても毎回走る。
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applySchema } from '../../src/db/apply-schema.ts';
import { openDb } from '../../src/db/connection.ts';
import { toText } from '../../src/domain/decimal.ts';
import { keisanTanniryo } from '../../src/domain/tanniryo/keisan.ts';
import type { TanniryoNyuryoku } from '../../src/domain/tanniryo/types.ts';
import { migrateLegacy } from '../../tools/migrate-legacy.ts';
import { SAMPLE_BINS, SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';
import { loadTanniryoInput, SAMPLE_DENPYO } from './denpyo-loader.ts';
import { insert, LEGACY_DDL, type Value } from './legacy-fixture.ts';

/** 固定データ (SAMPLE_INPUT) を、旧の形の DB (9 表) にする */
function legacyOfSample(): Database.Database {
  const db = new Database(':memory:');
  db.exec(LEGACY_DDL);
  insert(db, 'M_BIN', SAMPLE_BINS.map((b) => [b.binNo, b.kbn, b.kigo, b.keta, b.shiyo ? 1 : 0, b.kigo]));
  insert(db, 'M_KEIYAKU', [['K001', '架空開発株式会社', '架空中央倉庫新築工事', '', '', '']]);
  insert(db, 'M_HAIGO', [['A04163', '普通 21-15-20 N', 21, 15, 20, '普通ポルトランドセメント', toText(SAMPLE_INPUT.yosekiWarimashi), '', '47.0']]);
  insert(db, 'M_HAIGO_TANNI', [...SAMPLE_INPUT.haigoTanni].map(([bin, v]) => ['A04163', bin, null, toText(v), null]));
  const kijun = SAMPLE_INPUT.hanteiKijun;
  insert(db, 'M_SETTEI', [
    ['KAISHA_MEI', '架空生コンクリート株式会社', ''], ['KOJO_MEI', '架空工場', ''],
    ...([1, 2, 3, 4, 5, 6] as const).map((n): Value[] => [`HANTEI_KIJUN_${n}`, toText(kijun[n]), '']),
    ['GOSA_INJI_KETA', String(SAMPLE_INPUT.saKeta), ''],
  ]);
  insert(db, 'T_YOTEI', [['2026-12-01', 1, 1, 'K001', 'A04163', '7.25', '08:20', '基礎']]);
  insert(db, 'T_YOTEI_SHIJI', [...SAMPLE_INPUT.shiji].map(([bin, v]) => ['2026-12-01', 1, 1, bin, toText(v)]));
  insert(db, 'T_JISSEKI', [['2026-12-01', 1, 1, 1, 'K001', 'A04163', '318', toText(SAMPLE_INPUT.seizoRyo), '08:20', 1]]);
  insert(db, 'T_DOKAJU', SAMPLE_INPUT.batches.flatMap((b) =>
    b.meisai.map((m): Value[] => [
      '2026-12-01', 1, 1, 1, b.batchNo, m.binNo, b.batchNo, b.keiryoJikoku, toText(b.neriRyo), toText(m.settei), toText(m.keiryo),
      m.kind === 'kotsuzai' && m.hyomensui !== null ? toText(m.hyomensui) : null,
    ])));
  return db;
}

/** 明細の並びは問わない (ビン番号順にそろえる) */
const sortedMeisai = (input: TanniryoNyuryoku): TanniryoNyuryoku => ({
  ...input,
  batches: input.batches.map((b) => ({ ...b, meisai: b.meisai.toSorted((x, y) => x.binNo - y.binNo) })),
});

let legacy: Database.Database;
let target: Database.Database;
beforeEach(() => {
  legacy = legacyOfSample();
  target = openDb(':memory:');
  applySchema(target);
  migrateLegacy(legacy, target);
});
afterEach(() => {
  legacy.close();
  target.close();
});

describe('移行した DB から読んだ伝票 2026-12-01 001-01-01 (P2 の照合テストの入力と同じ)', () => {
  it('帳票の入力が、P2 の照合テストの固定データと同じになる (値、桁、ビン、バッチ、出荷指示配合値)', () => {
    expect(loadTanniryoInput(target, SAMPLE_DENPYO)).toEqual(sortedMeisai(SAMPLE_INPUT));
  });

  it('帳票の計算結果 (表 A・表 B・表 C の元になる全部の値) が、固定データからの結果と同じになる', () => {
    expect(keisanTanniryo(loadTanniryoInput(target, SAMPLE_DENPYO))).toEqual(keisanTanniryo(sortedMeisai(SAMPLE_INPUT)));
  });

  it('入力の突き合わせが、値の違いを見つける (照合の道具が効いている)', () => {
    target.exec("UPDATE t_batch_meisai SET keiryo_chi = '694' WHERE bin_no = 4 AND batch_no = 1");

    expect(loadTanniryoInput(target, SAMPLE_DENPYO)).not.toEqual(sortedMeisai(SAMPLE_INPUT));
  });
});
