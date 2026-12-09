import { describe, expect, it } from 'vitest';
import { dec, toText } from '../../../src/domain/decimal.ts';
import { parseBinKigo, parseBinNo, parseKeiryoKeta, type BinNo, type KeiryoKeta } from '../../../src/domain/primitives.ts';
import { MEISAI_FIELD, parseBatchKoshin, parseBatchShinki } from '../../../src/domain/rules/dokaju.ts';
import type { TanniBin } from '../../../src/domain/rules/haigo.ts';
import type { MeisaiRow } from '../../../src/domain/meisai.ts';
import type { ZairyoKbn } from '../../../src/domain/zairyo-kbn.ts';

function bin(no: number, kbn: ZairyoKbn, kigo: string, mei: string, keta = 0): TanniBin {
  const binNo = parseBinNo(no);
  const k = parseBinKigo(kigo);
  const kt = parseKeiryoKeta(keta);
  if (binNo === null || k === null || kt === null) throw new Error('bin');
  return { binNo, kbn, kigo: k, keta: kt as KeiryoKeta, shiyo: true, zairyoMei: mei };
}
// セメント (1 番、桁 0)、水 (3 番、桁 1)、細骨材 S1 (4 番、桁 0)
const BINS = [bin(1, 1, 'C1', 'セメント'), bin(3, 3, 'W1', '水', 1), bin(4, 4, 'S1', '陸砂')];
const NONE = new Map<BinNo, MeisaiRow>();

const head = { ruikei_batch_no: '12', batch_no: '3', keiryo_jikoku: '08:30', neri_ryo: '2.00' };
const meisai = { settei_1: '614', keiryo_1: '613', settei_4: '698', keiryo_4: '700', hyomensui_4: '2.6' };
const base = { ...head, ...meisai };

describe('動荷重の入力規則 (01 R-D05)', () => {
  it('受ける。計量時刻、練量、番号を型にする', () => {
    const r = parseBatchShinki(base, BINS, NONE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([r.value.batchNo, r.value.ruikeiBatchNo, r.value.keiryoJikoku, toText(r.value.neriRyo)]).toEqual([3, 12, '08:30', '2']);
    expect(r.value.meisai.map((m) => m.binNo)).toEqual([1, 4]);
  });

  it('当日累計バッチ数は必須、1〜999 (3 桁以内)。バッチ数は必須、1〜99 (2 桁以内)', () => {
    for (const q of ['', '0', '1000', '-1', '1.5', '１']) {
      const r = parseBatchShinki({ ...base, ruikei_batch_no: q }, BINS, NONE);
      expect(!r.ok && r.errors.map((e) => e.field), q).toEqual(['ruikei_batch_no']);
    }
    for (const q of ['', '0', '100', 'a']) {
      const r = parseBatchShinki({ ...base, batch_no: q }, BINS, NONE);
      expect(!r.ok && r.errors.map((e) => e.field), q).toEqual(['batch_no']);
    }
    expect(parseBatchShinki({ ...base, ruikei_batch_no: '999', batch_no: '99' }, BINS, NONE).ok).toBe(true);
  });

  it('更新の入力には、バッチ数は含まない (キーを決める値なので直せない)', () => {
    const r = parseBatchKoshin({ ...base, batch_no: 'xxx' }, BINS, NONE);
    expect(r.ok).toBe(true);
    if (r.ok) expect('batchNo' in r.value).toBe(false);
  });

  it('計量時刻は必須で HH:mm。練量は必須で整数 2 桁・小数 2 桁、0 より大', () => {
    expect(parseBatchShinki({ ...base, keiryo_jikoku: '' }, BINS, NONE).ok).toBe(false);
    expect(parseBatchShinki({ ...base, keiryo_jikoku: '8:30' }, BINS, NONE).ok).toBe(false);
    for (const q of ['', '0', '0.00', '100', '1.234', '-1']) {
      const r = parseBatchShinki({ ...base, neri_ryo: q }, BINS, NONE);
      expect(!r.ok && r.errors.map((e) => e.field), q).toEqual(['neri_ryo']);
    }
    for (const q of ['99.99', '0.01']) expect(parseBatchShinki({ ...base, neri_ryo: q }, BINS, NONE).ok, q).toBe(true);
  });

  it('形の誤りはまとめて返す (欄の順)', () => {
    const r = parseBatchShinki({ ruikei_batch_no: '', batch_no: '', keiryo_jikoku: '', neri_ryo: '', settei_1: 'x', keiryo_1: '1' }, BINS, NONE);
    expect(!r.ok && r.errors.map((e) => e.field)).toEqual(['ruikei_batch_no', 'batch_no', 'keiryo_jikoku', 'neri_ryo', 'settei_1']);
  });
});

describe('動荷重の明細の入力規則 (01 R-D06、R-D08)', () => {
  it('R-D06 設定値と計量値の片方だけは誤り。両方空欄のビンは持たない', () => {
    const only = parseBatchShinki({ ...base, keiryo_1: '' }, BINS, NONE);
    expect(!only.ok && only.errors).toEqual([{ field: 'keiryo_1', message: 'セメントの計量値を入力してください。' }]);
    const other = parseBatchShinki({ ...base, settei_4: '', hyomensui_4: '' }, BINS, NONE);
    expect(!other.ok && other.errors).toEqual([{ field: 'settei_4', message: '陸砂の設定値を入力してください。' }]);
    const skipped = parseBatchShinki({ ...head, settei_1: '614', keiryo_1: '613', settei_4: '', keiryo_4: '', hyomensui_4: '' }, BINS, NONE);
    expect(skipped.ok && skipped.value.meisai.map((m) => m.binNo)).toEqual([1]);
  });

  it('R-D06 表面水率だけを入れた行は、設定値と計量値も入力するよう促す', () => {
    const r = parseBatchShinki({ ...base, settei_4: '', keiryo_4: '' }, BINS, NONE);
    expect(!r.ok && r.errors).toEqual([{ field: 'hyomensui_4', message: '陸砂の表面水率を入れるときは、設定値と計量値も入力してください。' }]);
  });

  it('R-D06 設定値・計量値は整数 5 桁、小数はビンの桁まで。マイナスは不可、0 は可', () => {
    // 水 (桁 1)
    const w = (settei: string, keiryo = '1') => parseBatchShinki({ ...head, settei_3: settei, keiryo_3: keiryo }, BINS, NONE);
    for (const q of ['273.12', '123456', '-1', '1e3', '１']) expect(w(q).ok, q).toBe(false);
    for (const q of ['273.1', '99999.9', '0', '0.0', '007']) expect(w(q).ok, q).toBe(true);
    expect(w('1', '1.25').ok).toBe(false);
    // セメント (桁 0) は整数だけ
    expect(parseBatchShinki({ ...head, settei_1: '614.5', keiryo_1: '614' }, BINS, NONE).ok).toBe(false);
  });

  it('R-D06 設定値と計量値を入れたビンが 1 つもなければ誤り', () => {
    const r = parseBatchShinki(head, BINS, NONE);
    expect(!r.ok && r.errors).toEqual([{ field: 'meisai', message: '設定値と計量値を 1 ビン以上入力してください。' }]);
  });

  it('R-D06 表面水率は空欄可。入れるなら整数 2 桁・小数 1 桁以内', () => {
    const r = parseBatchShinki({ ...base, hyomensui_4: '' }, BINS, NONE);
    expect(r.ok && r.value.meisai.find((m) => m.binNo === 4)).toMatchObject({ kind: 'kotsuzai', hyomensui: null });
    for (const q of ['100', '2.55', '-1', 'a']) expect(parseBatchShinki({ ...base, hyomensui_4: q }, BINS, NONE).ok, q).toBe(false);
    for (const q of ['99.9', '0', '2.6']) expect(parseBatchShinki({ ...base, hyomensui_4: q }, BINS, NONE).ok, q).toBe(true);
  });

  it('R-D08 表面水率は骨材のビンだけ。骨材以外のビンで送られたら入力の誤り (設計書 9 章 P6)', () => {
    for (const q of ['1.0', '0']) {
      const r = parseBatchShinki({ ...base, hyomensui_1: q }, BINS, NONE);
      expect(!r.ok && r.errors, q).toEqual([{ field: 'hyomensui_1', message: 'セメントの表面水率は骨材（細骨材・粗骨材）のビンだけに入力できます。' }]);
    }
    // 設定値と計量値が空でも、骨材以外に表面水率があれば誤り
    expect(parseBatchShinki({ ...base, settei_3: '', keiryo_3: '', hyomensui_3: '1.0' }, BINS, NONE).ok).toBe(false);
    // 空欄の hyomensui は誤りではない。kind は区分で決まる
    const ok = parseBatchShinki({ ...base, hyomensui_1: '' }, BINS, NONE);
    expect(ok.ok && ok.value.meisai.map((m) => m.kind)).toEqual(['sonota', 'kotsuzai']);
  });

  it('一覧にないビンの欄が送られても読まない', () => {
    const r = parseBatchShinki({ ...base, settei_9: '1', keiryo_9: '1', hyomensui_9: 'xx' }, BINS, NONE);
    expect(r.ok && r.value.meisai.map((m) => m.binNo)).toEqual([1, 4]);
  });

  it('R-D07 登録済みの値を変えずに送るときは、ビンの桁より多い小数桁も許す。打ち直した値はビンの桁まで', () => {
    // 水 (桁 1) に 3.074、骨材に表面水率 2.55 が保存されている (ビンの桁を後から減らした旧データ)
    const stored = new Map<BinNo, MeisaiRow>([
      [3, { kind: 'sonota', binNo: 3, settei: dec('3.074'), keiryo: dec('3.07') }],
      [4, { kind: 'kotsuzai', binNo: 4, settei: dec('698'), keiryo: dec('700'), hyomensui: dec('2.55') }],
    ]);
    const same = { ...head, settei_3: '3.074', keiryo_3: '3.07', settei_4: '698', keiryo_4: '700', hyomensui_4: '2.55' };
    expect(parseBatchKoshin(same, BINS, stored).ok).toBe(true);
    // 値を変えたら許さない
    expect(parseBatchKoshin({ ...same, settei_3: '3.075' }, BINS, stored).ok).toBe(false);
    expect(parseBatchKoshin({ ...same, hyomensui_4: '2.56' }, BINS, stored).ok).toBe(false);
    // 登録がない新規では、ビンの桁まで
    expect(parseBatchShinki({ ...same, batch_no: '1' }, BINS, NONE).ok).toBe(false);
  });
});

describe('動荷重の入力欄の名前', () => {
  it('ビンごとに settei_N、keiryo_N、hyomensui_N', () => {
    const n = parseBinNo(4);
    if (n === null) throw new Error();
    expect([MEISAI_FIELD.settei(n), MEISAI_FIELD.keiryo(n), MEISAI_FIELD.hyomensui(n)]).toEqual(['settei_4', 'keiryo_4', 'hyomensui_4']);
  });
});
