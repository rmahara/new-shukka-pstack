// 新 DB に行を書く。親が先。呼ぶ側が 1 つのトランザクションの中で呼ぶ。
import type Database from 'better-sqlite3';
import type { NewData } from './types.ts';

/** 書く順 (親が先)。件数の突き合わせと「空か」の確認でも使う */
export const NEW_TABLES = [
  'm_keiyaku', 'm_haigo', 'm_bin', 'm_haigo_tanni', 'm_settei',
  't_shukka', 't_yotei', 't_yotei_shiji', 't_jisseki', 't_batch', 't_batch_meisai',
] as const;

export function writeAll(db: Database.Database, data: NewData): void {
  const insert = (sql: string, rows: readonly object[]): void => {
    const statement = db.prepare(sql);
    for (const row of rows) statement.run(row);
  };

  insert(
    'INSERT INTO m_keiyaku (keiyaku_cd, sekosha_mei, genba_mei, genba_jusho, tel, biko) VALUES (@keiyakuCd, @sekoshaMei, @genbaMei, @genbaJusho, @tel, @biko)',
    data.keiyaku,
  );
  insert(
    `INSERT INTO m_haigo (haigo_no, yobikata, yobi_kyodo, slump, saidai_sunpo, cement_shurui, yoseki_warimashi, biko, saikotsuzai_ritsu)
     VALUES (@haigoNo, @yobikata, @yobiKyodo, @slump, @saidaiSunpo, @cementShurui, @yosekiWarimashi, @biko, @saikotsuzaiRitsu)`,
    data.haigo,
  );
  insert(
    'INSERT INTO m_bin (bin_no, zairyo_kbn, zairyo_mei, keiryo_keta, shiyo, bin_kigo) VALUES (@binNo, @zairyoKbn, @zairyoMei, @keiryoKeta, @shiyo, @binKigo)',
    data.bin,
  );
  insert(
    'INSERT INTO m_haigo_tanni (haigo_no, bin_no, haigo_ryo, tanni_ryo, kongo_hiritsu) VALUES (@haigoNo, @binNo, @haigoRyo, @tanniRyo, @kongoHiritsu)',
    data.haigoTanni,
  );
  const [k1, k2, k3, k4, k5, k6] = data.settei.hanteiKijun;
  db.prepare(
    `INSERT INTO m_settei (id, kaisha_mei, kojo_mei, hantei_kijun_1, hantei_kijun_2, hantei_kijun_3, hantei_kijun_4, hantei_kijun_5, hantei_kijun_6, sa_keta)
     VALUES (1, @kaishaMei, @kojoMei, @k1, @k2, @k3, @k4, @k5, @k6, @saKeta)`,
  ).run({ kaishaMei: data.settei.kaishaMei, kojoMei: data.settei.kojoMei, saKeta: data.settei.saKeta, k1, k2, k3, k4, k5, k6 });
  insert('INSERT INTO t_shukka (shukka_bi, shukka_no, keiyaku_cd) VALUES (@shukkaBi, @shukkaNo, @keiyakuCd)', data.shukka);
  insert(
    `INSERT INTO t_yotei (shukka_bi, shukka_no, edaban, haigo_no, yotei_suryo, kaishi_jikoku, biko)
     VALUES (@shukkaBi, @shukkaNo, @edaban, @haigoNo, @yoteiSuryo, @kaishiJikoku, @biko)`,
    data.yotei,
  );
  insert(
    'INSERT INTO t_yotei_shiji (shukka_bi, shukka_no, edaban, bin_no, shiji_ryo) VALUES (@shukkaBi, @shukkaNo, @edaban, @binNo, @shijiRyo)',
    data.yoteiShiji,
  );
  insert(
    `INSERT INTO t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu, tojitsu_ruikei_daisu, sha_ban, seizo_ryo, hatsu_jikoku)
     VALUES (@shukkaBi, @shukkaNo, @edaban, @ruikeiDaisu, @tojitsuRuikeiDaisu, @shaBan, @seizoRyo, @hatsuJikoku)`,
    data.jisseki,
  );
  insert(
    `INSERT INTO t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, ruikei_batch_no, keiryo_jikoku, neri_ryo)
     VALUES (@shukkaBi, @shukkaNo, @edaban, @ruikeiDaisu, @batchNo, @ruikeiBatchNo, @keiryoJikoku, @neriRyo)`,
    data.batch,
  );
  insert(
    `INSERT INTO t_batch_meisai (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, bin_no, settei_chi, keiryo_chi, hyomensui_ritsu)
     VALUES (@shukkaBi, @shukkaNo, @edaban, @ruikeiDaisu, @batchNo, @binNo, @setteiChi, @keiryoChi, @hyomensuiRitsu)`,
    data.batchMeisai,
  );
}
