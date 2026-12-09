import { describe, expect, it } from 'vitest';
import { dec, toText, type Dec } from '../../src/domain/decimal.ts';
import { hanei, type HaneiNyuryoku } from '../../src/domain/haigo-hanei.ts';
import type { BinNo, KeiryoKeta } from '../../src/domain/primitives.ts';
import type { ZairyoKbn } from '../../src/domain/zairyo-kbn.ts';

const d = (text: string | null): Dec | null => (text === null ? null : dec(text));

function bin(binNo: BinNo, kbn: ZairyoKbn, keta: KeiryoKeta, hiritsu: string | null, haigoRyo: string | null): HaneiNyuryoku {
  return { binNo, kbn, keta, hiritsu: d(hiritsu), haigoRyo: d(haigoRyo) };
}

/** 反映の結果を [ビン番号, 配合表単位量の文字] の並びにする。エラーなら null を返す */
function run(nyuryoku: readonly HaneiNyuryoku[]) {
  const result = hanei(nyuryoku);
  if (!result.ok) return result;
  return { ok: true as const, kekka: result.kekka.map((k) => [k.binNo, k.tanniRyo === null ? null : toText(k.tanniRyo)] as const) };
}

describe('hanei (02 §3.3 配合表単位量に反映)', () => {
  it('A04163: 細骨材の合計 843、比率 40・35・25 から 337、295、211 (02 §3.3)', () => {
    const result = run([
      bin(4, 4, 0, '40', '843'),
      bin(5, 4, 0, '35', null),
      bin(6, 4, 0, '25', null),
    ]);
    expect(result).toEqual({ ok: true, kekka: [[4, '337'], [5, '295'], [6, '211']] });
  });

  it('同じ合計を、ビンごとに入れた値で渡しても同じ結果になる', () => {
    const result = run([
      bin(4, 4, 0, '40', '337'),
      bin(5, 4, 0, '35', '295'),
      bin(6, 4, 0, '25', '211'),
    ]);
    expect(result).toEqual({ ok: true, kekka: [[4, '337'], [5, '295'], [6, '211']] });
  });

  it('ちょうど半分は 0 から遠い方へ丸め、最後のビンで合計にそろえる (50.15 → 50.2、残り 50.1)', () => {
    // 旧のコメントの例: ① 小数 1 桁・② 整数で 100.3 を 50・50 に分けると ① 50.2、② 50.1。最後のビンは丸めず「合計 − ほかの和」
    const result = run([bin(4, 4, 1, '50', '100.3'), bin(5, 4, 0, '50', null)]);
    expect(result).toEqual({ ok: true, kekka: [[4, '50.2'], [5, '50.1']] });
  });

  it('結果の合計は、入力した単位量の合計にそろう', () => {
    const result = run([bin(4, 4, 0, '33', '100'), bin(5, 4, 0, '33', null), bin(6, 4, 0, '34', null)]);
    expect(result).toEqual({ ok: true, kekka: [[4, '33'], [5, '33'], [6, '34']] });
  });

  it('1. 全ビンの単位量が空欄なら、エラーにせず全ビンを空欄にする (比率が不正でも見ない)', () => {
    const result = run([bin(1, 1, 0, null, null), bin(4, 4, 0, '40', null), bin(5, 4, 0, '30', null)]);
    expect(result).toEqual({ ok: true, kekka: [[1, null], [4, null], [5, null]] });
  });

  it('2. 区分に比率が 1 つもなければ、単位量をそのまま写す', () => {
    const result = run([bin(1, 1, 0, null, '302'), bin(3, 3, 1, null, '171.5'), bin(4, 4, 0, null, '843')]);
    expect(result).toEqual({ ok: true, kekka: [[1, '302'], [3, '171.5'], [4, '843']] });
  });

  it('2. 比率がなければ、桁の多い入力値も丸めずに写す', () => {
    expect(run([bin(1, 1, 0, null, '302.456')])).toEqual({ ok: true, kekka: [[1, '302.456']] });
  });

  it('3. 区分の単位量が全部空欄なら、その区分は空欄 (比率の合計は見ない)。ほかの区分は反映する', () => {
    const result = run([bin(4, 4, 0, '40', null), bin(5, 4, 0, '30', null), bin(1, 1, 0, null, '302')]);
    expect(result).toEqual({ ok: true, kekka: [[4, null], [5, null], [1, '302']] });
  });

  it('4. 比率の合計が 100 でなければエラー。区分と合計を返す', () => {
    const result = run([bin(4, 4, 0, '40', '843'), bin(5, 4, 0, '35', null)]);
    expect(result).toEqual({ ok: false, error: { kind: 'hiritsu-gokei', kbn: 4, gokei: dec('75') } });
  });

  it('4. エラーになる区分が複数あれば、区分番号の小さい方を返す', () => {
    const result = run([bin(5, 5, 0, '60', '900'), bin(4, 4, 0, '90', '843')]);
    expect(result).toMatchObject({ ok: false, error: { kind: 'hiritsu-gokei', kbn: 4 } });
  });

  it('5. 合計は、比率のないビンに入れた値も含める', () => {
    // ビン 4 は比率なしで 100、ビン 5・6 は 50・50。合計 100 + 60 = 160 を比率のある 2 ビンで分ける
    const result = run([bin(4, 4, 0, null, '100'), bin(5, 4, 0, '50', '60'), bin(6, 4, 0, '50', null)]);
    expect(result).toEqual({ ok: true, kekka: [[4, null], [5, '80'], [6, '80']] });
  });

  it('6. 比率のないビンの配合表単位量は空欄にする', () => {
    const result = run([bin(4, 4, 0, '100', '300'), bin(5, 4, 0, null, null)]);
    expect(result).toEqual({ ok: true, kekka: [[4, '300'], [5, null]] });
  });

  it('結果は入力と同じ並びで返す。区分の中ではビン番号の順に端数をそろえる', () => {
    // 入力はビン番号の降順。最後のビン (ビン番号が一番大きい 6) が端数を受ける
    const result = run([bin(6, 4, 0, '25', null), bin(5, 4, 0, '35', null), bin(4, 4, 0, '40', '843')]);
    expect(result).toEqual({ ok: true, kekka: [[6, '211'], [5, '295'], [4, '337']] });
  });

  it('入力が空なら結果も空', () => {
    expect(run([])).toEqual({ ok: true, kekka: [] });
  });
});
