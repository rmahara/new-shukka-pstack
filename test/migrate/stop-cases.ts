// 事前検査で止める旧 DB の問題 (設計書 2.6 の 1〜7 と、新 DB の CHECK が拒む値)。
// 各行は「小さな旧 DB に問題を 1 件入れる SQL」と、止める理由の種類、問題が出る旧の表。
import type { CheckKind } from '../../tools/migrate-legacy.ts';

export type StopCase = readonly [name: string, sql: string, kind: CheckKind, table: string];

export const STOP_CASES: readonly StopCase[] = [
  // 1. 親のない子
  ['予定のない伝票', "DELETE FROM T_YOTEI WHERE SHUKKA_BI = '2026-12-02'", 'oya-nashi', 'T_JISSEKI'],
  ['伝票のない動荷重', "DELETE FROM T_JISSEKI WHERE SHUKKA_BI = '2026-12-02'", 'oya-nashi', 'T_DOKAJU'],
  ['マスタにない契約', "UPDATE T_YOTEI SET KEIYAKU_CD = 'K999' WHERE SHUKKA_BI = '2026-12-02'", 'oya-nashi', 'T_YOTEI'],
  ['マスタにない配合 (予定)', "UPDATE T_YOTEI SET HAIGO_NO = 'Z99999' WHERE SHUKKA_BI = '2026-12-02'", 'oya-nashi', 'T_YOTEI'],
  ['マスタにない配合 (単位量)', "INSERT INTO M_HAIGO_TANNI VALUES ('C00003', 8, '1', '1', NULL)", 'oya-nashi', 'M_HAIGO_TANNI'],
  ['マスタにないビン (単位量)', "INSERT INTO M_HAIGO_TANNI VALUES ('B00002', 9, '1', '1', NULL)", 'oya-nashi', 'M_HAIGO_TANNI'],
  ['マスタにないビン (動荷重)', "INSERT INTO T_DOKAJU VALUES ('2026-12-01', 1, 1, 1, 1, 12, 1, '08:05', '2.75', '1', '1', NULL)", 'oya-nashi', 'T_DOKAJU'],
  ['マスタにないビン (出荷指示配合値)', 'UPDATE T_YOTEI_SHIJI SET BIN_NO = 9 WHERE BIN_NO = 7', 'oya-nashi', 'T_YOTEI_SHIJI'],
  ['予定のない出荷指示配合値', "INSERT INTO T_YOTEI_SHIJI VALUES ('2026-12-05', 1, 1, 7, '1.0')", 'oya-nashi', 'T_YOTEI_SHIJI'],
  // 2. 数値にならない小数の文字
  ['数値でない予定数量', "UPDATE T_YOTEI SET YOTEI_SURYO = 'abc' WHERE EDABAN = 2", 'suchi', 'T_YOTEI'],
  ['負の予定数量', "UPDATE T_YOTEI SET YOTEI_SURYO = '-1' WHERE EDABAN = 2", 'suchi', 'T_YOTEI'],
  ['小数点で終わる製造量', "UPDATE T_JISSEKI SET SEIZO_RYO = '3.' WHERE RUIKEI_DAISU = 2", 'suchi', 'T_JISSEKI'],
  ['全角の計量値', "UPDATE T_DOKAJU SET KEIRYO_CHI = '１２' WHERE BIN_NO = 8 AND BATCH_NO = 2", 'suchi', 'T_DOKAJU'],
  ['直せない指数の表面水率', "UPDATE T_DOKAJU SET HYOMENSUI_RITSU = '1E+999' WHERE BIN_NO = 1 AND BATCH_NO = 2", 'suchi', 'T_DOKAJU'],
  ['数値でない容積割増', "UPDATE M_HAIGO SET YOSEKI_WARIMASHI = '1.0.1' WHERE HAIGO_NO = 'A00001'", 'suchi', 'M_HAIGO'],
  ['数値でない細骨材率', "UPDATE M_HAIGO SET SAIKOTSUZAI_RITSU = 'x' WHERE HAIGO_NO = 'A00001'", 'suchi', 'M_HAIGO'],
  ['数値でない単位量', "UPDATE M_HAIGO_TANNI SET TANNI_RYO = '1 000' WHERE BIN_NO = 1", 'suchi', 'M_HAIGO_TANNI'],
  ['数値でない出荷指示配合値', "UPDATE T_YOTEI_SHIJI SET SHIJI_RYO = 'a' WHERE BIN_NO = 7", 'suchi', 'T_YOTEI_SHIJI'],
  ['数値でない合否判定基準', "UPDATE M_SETTEI SET SETTEI_CHI = 'abc' WHERE SETTEI_KEY = 'HANTEI_KIJUN_3'", 'suchi', 'M_SETTEI'],
  // 3. 大文字にすると重なるコード
  ['大文字にすると重なる契約コード', "INSERT INTO M_KEIYAKU VALUES ('k001', 'a', 'b', '', '', '')", 'code-juufuku', 'M_KEIYAKU'],
  ['大文字にすると重なる配合番号', "INSERT INTO M_HAIGO VALUES ('a00001', 'x', NULL, NULL, NULL, '', '1.015', '', NULL)", 'code-juufuku', 'M_HAIGO'],
  ['大文字にすると重なるビン記号', "UPDATE M_BIN SET BIN_KIGO = 'g1' WHERE BIN_NO = 4", 'code-juufuku', 'M_BIN'],
  // 4. 累計の重なり
  ['当日伝票累計台数の重なり', 'UPDATE T_JISSEKI SET TOJITSU_RUIKEI_DAISU = 1 WHERE EDABAN = 2', 'ruikei-juufuku', 'T_JISSEKI'],
  ['当日累計バッチ数の重なり', "UPDATE T_DOKAJU SET RUIKEI_BATCH_NO = 1 WHERE SHUKKA_BI = '2026-12-01' AND EDABAN = 2", 'ruikei-juufuku', 'T_DOKAJU'],
  // 5. 出荷No と契約の対応
  ['同じ日・同じ契約で出荷No が 2 つ', "INSERT INTO T_YOTEI VALUES ('2026-12-02', 2, 1, 'K002', 'B00002', '1.00', '10:00', '')", 'shukka-no-keiyaku', 'T_YOTEI'],
  ['同じ出荷No に契約が 2 つ', "INSERT INTO T_YOTEI VALUES ('2026-12-02', 1, 2, 'K001', 'B00002', '1.00', '10:00', '')", 'shukka-no-keiyaku', 'T_YOTEI'],
  ['同じ日・出荷No・配合が 2 つ', "INSERT INTO T_YOTEI VALUES ('2026-12-02', 1, 2, 'K002', 'A00001', '1.00', '10:00', '')", 'shukka-no-keiyaku', 'T_YOTEI'],
  // 6. 伝票の写しが予定と違う
  ['伝票の写しの配合が予定と違う', "UPDATE T_JISSEKI SET HAIGO_NO = 'B00002' WHERE SHUKKA_BI = '2026-12-02'", 'utsushi-chigai', 'T_JISSEKI'],
  ['伝票の写しの契約が予定と違う', "UPDATE T_JISSEKI SET KEIYAKU_CD = 'K001' WHERE SHUKKA_BI = '2026-12-02'", 'utsushi-chigai', 'T_JISSEKI'],
  ['伝票の写しの契約が空', "UPDATE T_JISSEKI SET KEIYAKU_CD = NULL WHERE SHUKKA_BI = '2026-12-02'", 'utsushi-chigai', 'T_JISSEKI'],
  // 7. 必須の値の空き
  ['製造量が空', 'UPDATE T_JISSEKI SET SEIZO_RYO = NULL WHERE RUIKEI_DAISU = 2', 'hissu-ake', 'T_JISSEKI'],
  ['発時刻が空', "UPDATE T_JISSEKI SET HATSU_JIKOKU = '' WHERE RUIKEI_DAISU = 2", 'hissu-ake', 'T_JISSEKI'],
  ['車番が空', 'UPDATE T_JISSEKI SET SHA_BAN = NULL WHERE RUIKEI_DAISU = 2', 'hissu-ake', 'T_JISSEKI'],
  ['当日伝票累計台数が空', 'UPDATE T_JISSEKI SET TOJITSU_RUIKEI_DAISU = NULL WHERE RUIKEI_DAISU = 2', 'hissu-ake', 'T_JISSEKI'],
  ['開始時刻が空', 'UPDATE T_YOTEI SET KAISHI_JIKOKU = NULL WHERE EDABAN = 2', 'hissu-ake', 'T_YOTEI'],
  ['予定数量が空', 'UPDATE T_YOTEI SET YOTEI_SURYO = NULL WHERE EDABAN = 2', 'hissu-ake', 'T_YOTEI'],
  ['施工者名が空', "UPDATE M_KEIYAKU SET SEKOSHA_MEI = '' WHERE KEIYAKU_CD = 'K002'", 'hissu-ake', 'M_KEIYAKU'],
  ['容積割増が空', "UPDATE M_HAIGO SET YOSEKI_WARIMASHI = NULL WHERE HAIGO_NO = 'B00002'", 'hissu-ake', 'M_HAIGO'],
  ['ビン記号が空', 'UPDATE M_BIN SET BIN_KIGO = NULL WHERE BIN_NO = 4', 'hissu-ake', 'M_BIN'],
  ['配合の単位量が全部空の行', "UPDATE M_HAIGO_TANNI SET TANNI_RYO = NULL WHERE HAIGO_NO = 'B00002'", 'hissu-ake', 'M_HAIGO_TANNI'],
  ['バッチの練量が全部空', "UPDATE T_DOKAJU SET NERI_RYO = NULL WHERE SHUKKA_BI = '2026-12-02'", 'hissu-ake', 'T_DOKAJU'],
  ['バッチの当日累計バッチ数が全部空', "UPDATE T_DOKAJU SET RUIKEI_BATCH_NO = NULL WHERE SHUKKA_BI = '2026-12-02'", 'hissu-ake', 'T_DOKAJU'],
  ['設定値だけのビンの行', 'UPDATE T_DOKAJU SET KEIRYO_CHI = NULL WHERE BIN_NO = 8 AND BATCH_NO = 2', 'hissu-ake', 'T_DOKAJU'],
  ['計量値だけのビンの行', "UPDATE T_DOKAJU SET SETTEI_CHI = '' WHERE BIN_NO = 8 AND BATCH_NO = 2", 'hissu-ake', 'T_DOKAJU'],
  ['表面水率だけのビンの行', 'UPDATE T_DOKAJU SET SETTEI_CHI = NULL, KEIRYO_CHI = NULL WHERE BIN_NO = 4 AND BATCH_NO = 2', 'hissu-ake', 'T_DOKAJU'],
  // 新 DB の形に合わない値 (新 DB の CHECK が拒む値を、書く前に止める)
  ['範囲外のビン番号', "INSERT INTO M_BIN VALUES (14, 1, 'x', 0, 1, 'X1')", 'keishiki', 'M_BIN'],
  ['範囲外の材料区分', 'UPDATE M_BIN SET ZAIRYO_KBN = 7 WHERE BIN_NO = 4', 'keishiki', 'M_BIN'],
  ['範囲外の小数桁', 'UPDATE M_BIN SET KEIRYO_KETA = 5 WHERE BIN_NO = 4', 'keishiki', 'M_BIN'],
  ['0 と 1 以外の使用フラグ', 'UPDATE M_BIN SET SHIYO_FLG = 2 WHERE BIN_NO = 4', 'keishiki', 'M_BIN'],
  ['記号の入った契約コード', "UPDATE M_KEIYAKU SET KEIYAKU_CD = 'K_01' WHERE KEIYAKU_CD = 'K002'", 'keishiki', 'M_KEIYAKU'],
  ['数字とハイフン以外の電話', "UPDATE M_KEIYAKU SET TEL = '03(1)' WHERE KEIYAKU_CD = 'K001'", 'keishiki', 'M_KEIYAKU'],
  ['範囲外の呼び強度', "UPDATE M_HAIGO SET YOBI_KYODO = 1000 WHERE HAIGO_NO = 'A00001'", 'keishiki', 'M_HAIGO'],
  ['範囲外の差の桁', "UPDATE M_SETTEI SET SETTEI_CHI = '3' WHERE SETTEI_KEY = 'GOSA_INJI_KETA'", 'keishiki', 'M_SETTEI'],
  ['実在しない出荷日', "UPDATE T_YOTEI SET SHUKKA_BI = '2026-02-30' WHERE SHUKKA_BI = '2026-12-02'", 'keishiki', 'T_YOTEI'],
  ['範囲外の枝番', 'UPDATE T_YOTEI SET EDABAN = 100 WHERE EDABAN = 2', 'keishiki', 'T_YOTEI'],
  ['範囲外の出荷No', "UPDATE T_YOTEI SET SHUKKA_NO = 1000 WHERE SHUKKA_BI = '2026-12-02'", 'keishiki', 'T_YOTEI'],
  ['時が 1 桁の開始時刻', "UPDATE T_YOTEI SET KAISHI_JIKOKU = '8:30' WHERE EDABAN = 2", 'keishiki', 'T_YOTEI'],
  ['24 時の発時刻', "UPDATE T_JISSEKI SET HATSU_JIKOKU = '24:00' WHERE RUIKEI_DAISU = 2", 'keishiki', 'T_JISSEKI'],
  ['0 の累計台数', 'UPDATE T_JISSEKI SET RUIKEI_DAISU = 0 WHERE RUIKEI_DAISU = 2', 'keishiki', 'T_JISSEKI'],
  ['範囲外のバッチ数', 'UPDATE T_DOKAJU SET BATCH_NO = 100 WHERE BATCH_NO = 2', 'keishiki', 'T_DOKAJU'],
  ['範囲外の当日累計バッチ数', "UPDATE T_DOKAJU SET RUIKEI_BATCH_NO = 1000 WHERE SHUKKA_BI = '2026-12-02'", 'keishiki', 'T_DOKAJU'],
  ['不正な計量時刻', "UPDATE T_DOKAJU SET KEIRYO_JIKOKU = '99:99' WHERE SHUKKA_BI = '2026-12-02'", 'keishiki', 'T_DOKAJU'],
];
