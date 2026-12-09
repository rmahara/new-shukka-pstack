// 帳票のテストが使う、旧サンプルの伝票 2026-12-01 001-01-01 の入った DB (P2 の固定データと同じ値)。実データは使わない。
import type Database from 'better-sqlite3';
import { toText } from '../../src/domain/decimal.ts';
import { SAMPLE_BINS, SAMPLE_INPUT } from '../golden/denpyo-20261201-001-01-01.ts';

export const BI = '2026-12-01';

/** 旧サンプルの 2026-12-01 001-01-01 を新しい DB に入れる (P2 の固定データと同じ値) */
export function seedSample(db: Database.Database): void {
  for (const b of SAMPLE_BINS) db.prepare('INSERT OR IGNORE INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo) VALUES (?, ?, ?, ?, ?, ?)').run(b.binNo, b.kbn, b.kigo, b.keta, b.shiyo ? 1 : 0, b.kigo);
  db.prepare("INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei) VALUES ('K001', '架空建設', '市民ホール新築')").run();
  db.prepare(
    "INSERT INTO m_haigo (haigo_no, yobikata, yobi_kyodo, slump, saidai_sunpo, yoseki_warimashi, biko, saikotsuzai_ritsu) VALUES ('A04163', '普通 21-15-20 N', 21, 15, 20, '1.015', '基礎', '47.0')",
  ).run();
  for (const [bin, v] of SAMPLE_INPUT.haigoTanni) db.prepare("INSERT INTO m_haigo_tanni (haigo_no, bin_no, tanni_ryo) VALUES ('A04163', ?, ?)").run(bin, toText(v));
  db.prepare("UPDATE m_settei SET kaisha_mei = '架空生コン株式会社', kojo_mei = '架空工場'").run();
  db.prepare("INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES (?, 1, 'K001')").run(BI);
  db.prepare("INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku) VALUES (?, 1, 1, 'A04163', '7.25', '08:20')").run(BI);
  for (const [bin, v] of SAMPLE_INPUT.shiji) db.prepare('INSERT INTO t_yotei_shiji (shukka_bi, shukka_no, edaban, bin_no, shiji_ryo) VALUES (?, 1, 1, ?, ?)').run(BI, bin, toText(v));
  addJisseki(db, BI, 1, 1, 1, '08:20', '3.75');
  for (const b of SAMPLE_INPUT.batches) {
    db.prepare('INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo) VALUES (?, 1, 1, 1, ?, ?, ?, ?)').run(BI, b.batchNo, b.batchNo, b.keiryoJikoku, toText(b.neriRyo));
    for (const m of b.meisai) {
      const hyomensui = m.kind === 'kotsuzai' && m.hyomensui !== null ? toText(m.hyomensui) : null;
      db.prepare('INSERT INTO t_batch_meisai (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, bin_no, settei_chi, keiryo_chi, hyomensui_ritsu) VALUES (?, 1, 1, 1, ?, ?, ?, ?, ?)')
        .run(BI, b.batchNo, m.binNo, toText(m.settei), toText(m.keiryo), hyomensui);
    }
  }
}

export function addJisseki(db: Database.Database, bi: string, no: number, edaban: number, ruikei: number, hatsu: string, seizo: string, tojitsu = ruikei): void {
  db.prepare('INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(bi, no, edaban, ruikei, tojitsu, '318', seizo, hatsu);
}

