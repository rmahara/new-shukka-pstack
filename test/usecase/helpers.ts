// usecase と HTTP のテストが使う、小さな架空データ。実データ・本物らしいパスワードは使わない。
import type Database from 'better-sqlite3';
import { applySchema } from '../../src/db/apply-schema.ts';
import { openDb } from '../../src/db/connection.ts';
import type { FormValues, Parsed } from '../../src/domain/rules/field.ts';
import { parseBin, type BinInput } from '../../src/domain/rules/bin.ts';
import { parseHaigo, parseTanni, type HaigoInput } from '../../src/domain/rules/haigo.ts';
import { parseKeiyaku, type KeiyakuInput } from '../../src/domain/rules/keiyaku.ts';
import type { TanniGyo } from '../../src/domain/haigo-hanei.ts';
import { parseBatchKoshin, parseBatchShinki, type BatchInput, type BatchShinkiInput } from '../../src/domain/rules/dokaju.ts';
import { parseJisseki, type JissekiInput } from '../../src/domain/rules/jisseki.ts';
import { parseYoteiKoshin, parseYoteiShinki, type YoteiKoshinInput, type YoteiShinkiInput } from '../../src/domain/rules/yotei.ts';
import { ensureSettei } from '../../src/usecase/settei.ts';
import { listTanniBins, storedTanni } from '../../src/usecase/haigo.ts';
import { meisaiBins } from '../../src/usecase/dokaju.ts';

export function testDb(): Database.Database {
  const db = openDb(':memory:');
  applySchema(db);
  ensureSettei(db);
  return db;
}

export function unwrap<T>(parsed: Parsed<T>): T {
  if (!parsed.ok) throw new Error(`入力の誤り: ${JSON.stringify(parsed.errors)}`);
  return parsed.value;
}

export const keiyakuValues = (o: FormValues = {}): FormValues => ({
  keiyaku_cd: 'K001', sekosha_mei: '架空建設', genba_mei: '市民ホール新築', genba_jusho: '', tel: '', biko: '', yuko: 'on', ...o,
});
export const keiyaku = (o: FormValues = {}): KeiyakuInput => unwrap(parseKeiyaku(keiyakuValues(o)));

export const binValues = (o: FormValues = {}): FormValues => ({
  bin_no: '4', zairyo_kbn: '4', zairyo_mei: '陸砂', keiryo_keta: '0', shiyo: 'on', bin_kigo: 'S1', ...o,
});
export const bin = (o: FormValues = {}): BinInput => unwrap(parseBin(binValues(o)));

export const haigoValues = (o: FormValues = {}): FormValues => ({
  haigo_no: 'A04163', yobikata: '普通 24-18-20 N', yobi_kyodo: '24', slump: '18', saidai_sunpo: '20', cement_shurui: '', yoseki_warimashi: '1.015', biko: '',
  saikotsuzai_ritsu: '', yuko: 'on', ...o,
});
export const haigo = (o: FormValues = {}): HaigoInput => unwrap(parseHaigo(haigoValues(o)));

/** 配合の単位量の一覧を、今の使用中のビンと登録済みの値で読む */
export function tanni(db: Database.Database, noOrNull: HaigoInput['haigoNo'] | null, o: FormValues): readonly TanniGyo[] {
  const stored = noOrNull === null ? new Map() : storedTanni(db, noOrNull);
  return unwrap(parseTanni(o, listTanniBins(db), stored));
}

/** 細骨材 S1〜S3 (4、5、6 番)。02 §3.3 の A04163 と同じ配置 */
export function seedSandBins(db: Database.Database): void {
  db.prepare("INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo) VALUES (4, 4, '陸砂', 0, 1, 'S1'), (5, 4, '砕砂', 0, 1, 'S2'), (6, 4, '海砂', 0, 1, 'S3')").run();
}

/** 出荷予定と実績を 1 件ずつ作る (契約 K001、配合 A04163)。削除を止める検査に使う */
export function seedShukka(db: Database.Database, withJisseki: boolean): void {
  db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES ('2026-12-01', 1, 'K001')").run();
  db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES ('2026-12-01', 1, 1, 'A04163', '10', '08:00')").run();
  if (withJisseki) {
    db.prepare("INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES ('2026-12-01', 1, 1, 1, 1, '1234', '3.75', '08:10')").run();
  }
}

/** 契約 K001〜K003 (有効) と K009 (無効)、配合 A04163、B00001、C00001 (有効) と Z00009 (無効)。単位量は持たない */
export function seedMasters(db: Database.Database): void {
  for (const [cd, mei, yuko] of [['K001', '市民ホール新築', 1], ['K002', '駅前ビル', 1], ['K003', '三号館', 1], ['K009', '休止中の現場', 0]] as const) {
    db.prepare('INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei, yuko) VALUES (?, ?, ?, ?)').run(cd, '架空建設', mei, yuko);
  }
  for (const [no, yuko] of [['A04163', 1], ['B00001', 1], ['C00001', 1], ['Z00009', 0]] as const) {
    db.prepare("INSERT INTO m_haigo (haigo_no, yobikata, yoseki_warimashi, yuko) VALUES (?, '普通 24-18-20 N', '1.015', ?)").run(no, yuko);
  }
}

export const yoteiValues = (o: FormValues = {}): FormValues => ({
  shukka_bi: '2026-12-01', keiyaku_cd: 'K001', haigo_no: 'A04163', yotei_suryo: '10', kaishi_jikoku: '08:00', biko: '', ...o,
});
export const yotei = (o: FormValues = {}): YoteiShinkiInput => unwrap(parseYoteiShinki(yoteiValues(o)));
export const yoteiKoshin = (o: FormValues = {}): YoteiKoshinInput => unwrap(parseYoteiKoshin(yoteiValues(o)));

export const jissekiValues = (o: FormValues = {}): FormValues => ({ sha_ban: '1234', seizo_ryo: '3.75', hatsu_jikoku: '08:10', ...o });
export const jisseki = (o: FormValues = {}): JissekiInput => unwrap(parseJisseki(jissekiValues(o)));

/** セメント C1 (1 番、桁 0)、水 W1 (3 番、桁 1)、細骨材 S1〜S3 (4〜6 番、桁 0) */
export function seedBatchBins(db: Database.Database): void {
  db.prepare("INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo) VALUES (1, 1, 'セメント', 0, 1, 'C1'), (3, 3, '水', 1, 1, 'W1')").run();
  seedSandBins(db);
}

/** 動荷重の入力欄の値。セメントと細骨材 S1 に値がある (S1 は表面水率つき) */
export const batchValues = (o: FormValues = {}): FormValues => ({
  batch_no: '1', ruikei_batch_no: '1', keiryo_jikoku: '08:30', neri_ryo: '2.00',
  settei_1: '614', keiryo_1: '613', settei_4: '698', keiryo_4: '700', hyomensui_4: '2.6', ...o,
});
/** 新規のバッチの入力 (今の使用中のビンで読む) */
export const batchShinki = (db: Database.Database, o: FormValues = {}): BatchShinkiInput => unwrap(parseBatchShinki(batchValues(o), meisaiBins(db, null), new Map()));
/** 更新のバッチの入力 (バッチ数は読まない) */
export const batchKoshin = (db: Database.Database, o: FormValues = {}): BatchInput => unwrap(parseBatchKoshin(batchValues(o), meisaiBins(db, null), new Map()));
