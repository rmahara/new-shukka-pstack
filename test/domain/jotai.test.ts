import { describe, expect, it } from 'vitest';
import { denpyoJotai, yoteiJotai } from '../../src/domain/jotai.ts';

describe('予定と伝票の状態は、子の件数で決まる (設計書 3.6)', () => {
  it('R-Y07 予定は実績が 0 件のときだけ削除できる', () => {
    expect(yoteiJotai(0)).toEqual({ kind: 'jisseki_nashi' });
    expect(yoteiJotai(3)).toEqual({ kind: 'jisseki_ari', kensu: 3 });
  });
  it('R-J08 伝票は動荷重が 0 バッチのときだけ削除できる', () => {
    expect(denpyoJotai(0)).toEqual({ kind: 'batch_nashi' });
    expect(denpyoJotai(2)).toEqual({ kind: 'batch_ari', kensu: 2 });
  });
});
