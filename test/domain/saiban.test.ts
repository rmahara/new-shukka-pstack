import { describe, expect, it } from 'vitest';
import { tsugiBatchNo, tsugiNo, tsugiRuikeiBatchNo } from '../../src/domain/saiban.ts';

describe('tsugiNo (設計書 4.1: 最大 + 1 と上限)', () => {
  it('まだ 1 件もなければ 1', () => {
    expect(tsugiNo(null, 999)).toEqual({ ok: true, no: 1 });
  });
  it('最大 + 1 を返す', () => {
    expect(tsugiNo(5, 999)).toEqual({ ok: true, no: 6 });
  });
  it('上限ちょうどまでは振る', () => {
    expect(tsugiNo(998, 999)).toEqual({ ok: true, no: 999 });
  });
  it('上限を超えるときは振らない (出荷No 999 の次、枝番 99 の次)', () => {
    expect(tsugiNo(999, 999)).toEqual({ ok: false });
    expect(tsugiNo(99, 99)).toEqual({ ok: false });
  });
  it('上限がなければ (累計台数など) 振り続ける', () => {
    expect(tsugiNo(1000, null)).toEqual({ ok: true, no: 1001 });
    expect(tsugiNo(null, null)).toEqual({ ok: true, no: 1 });
  });
});

describe('動荷重の番号 (設計書 4.2。01 R-D01、R-D02)', () => {
  it('バッチ数は伝票の最大 + 1 で 99 まで。当日累計バッチ数はその日の最大 + 1 で 999 まで', () => {
    expect(tsugiBatchNo(null)).toEqual({ ok: true, no: 1 });
    expect(tsugiBatchNo(98)).toEqual({ ok: true, no: 99 });
    expect(tsugiBatchNo(99)).toEqual({ ok: false });
    expect(tsugiRuikeiBatchNo(null)).toEqual({ ok: true, no: 1 });
    expect(tsugiRuikeiBatchNo(998)).toEqual({ ok: true, no: 999 });
    expect(tsugiRuikeiBatchNo(999)).toEqual({ ok: false });
  });
});
