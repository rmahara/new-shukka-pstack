# 旧システムのマスタと DB スキーマ

- 日付: 2026-12-09
- 対象: `legacy-shukka/src/LegacyShukka`（C# WinForms ＋ SQLite）
- 読んだファイル: `Master/` 配下すべて、`Common/DbInit.cs`、`DbInitIko.cs`、`DbInitIkoKey.cs`、`DbInitSample.cs`、`DbAccess.cs`、`DbHojo.cs`、`ComboList.cs`、`CodeComboRendo.cs`、`ZairyoKbn.cs`。業務ルールの裏付けとして `Report/TanniryoCalc.cs`、`Common/GamenUtil.cs`、`Common/NyuryokuCheck.cs`、`Common/Marume.cs` の該当箇所も見た
- 根拠の書き方: `ファイル:行`。パスは `src/LegacyShukka/` からの相対パス
- 「推測」と書いたものはコードから断定できないもの。それ以外はコードで確かめた事実

この文書は Web 化の前提となる現行仕様の参照資料です。旧コードの動きを書いており、Web 版でどうするかは決めていません。

## 1. 全体像

DB は SQLite のファイル1つ（`shukka.db`、exe と同じフォルダ）です（`Common/DbAccess.cs:16-21`）。起動のたびに `DbInit.Init` が動きます。ファイルがなければテーブルを作ってサンプルデータを入れます。ファイルがあれば足りない列を足し、前の版の形を移行します（`Common/DbInit.cs:13-36`、`151-184`）。

テーブルは 9 つです。

| 区分 | テーブル | 和名 | 画面 |
|---|---|---|---|
| マスタ | `M_KEIYAKU` | 契約マスタ（現場情報） | `FrmKeiyaku` |
| マスタ | `M_HAIGO` | 配合情報 | `FrmHaigo` |
| マスタ | `M_HAIGO_TANNI` | 配合表単位量（配合×ビン） | `FrmHaigo`（下段の一覧） |
| マスタ | `M_BIN` | 計量ビンマスタ | `FrmBin` |
| マスタ | `M_SETTEI` | 設定（キーと値） | 専用のマスタ画面はない。合否判定基準と差の桁だけ `Report/FrmTanniryoJoken` が書く |
| 取引 | `T_YOTEI` | 出荷予定 | `Shukka/FrmYotei`（この文書の範囲外） |
| 取引 | `T_YOTEI_SHIJI` | 出荷指示配合値（予定×ビン） | 範囲外 |
| 取引 | `T_JISSEKI` | 出荷実績（伝票） | `Shukka/FrmJisseki`（範囲外） |
| 取引 | `T_DOKAJU` | 動荷重（伝票×バッチ×ビン） | 範囲外 |

`FrmBin` は「計量ビンマスタ」です。ビンはプラントの貯蔵ビン（材料を入れて計量する槽）を指します（`Master/FrmBin.cs:6-11`）。

## 2. テーブル定義

### 2.1 スキーマ全体の決まり

- **外部キーは1つもありません。** `CREATE TABLE` に `REFERENCES` がなく、接続文字列でも `ForeignKeys = false` にしています（`Common/DbAccess.cs:33`）。参照の整合は画面の削除チェックだけで守っています（2.4 節）。
- **インデックスは主キーだけです。** `CREATE INDEX` はどこにもありません（`Common/DbInit.cs:42-149`）。
- **小数の列は `TEXT` です。** `decimal` を文字（例 `"3.30"`）で入れます。末尾の 0 も残ります（`Common/DbAccess.cs:51-69`）。`double` と `float` を渡すと例外になります（`Common/DbAccess.cs:64-65`）。SQL で数値として比べるときは `CAST(列 AS NUMERIC)` を使う決まりです（`Common/DbAccess.cs:11`）。
- **整数（番号・桁・フラグ）は `INTEGER` です**（`Common/DbInit.cs:39`）。
- **日付と時刻も `TEXT` です。** 日付は `yyyy-MM-dd`、時刻は `HH:mm` です（サンプル `Common/DbInitSample.cs:194`、入力チェック `Common/GamenUtil.cs:103-129`）。
- `NOT NULL` は主キーの列と `M_BIN` の3列だけです。`CHECK` と `UNIQUE` の制約はありません。
- 文字列は前後の空白を除いて保存します。空欄の文字列は `NULL` ではなく `''` で入ります（例 `Master/FrmKeiyaku.cs:260-271`）。配合の整数項目は空欄なら `NULL` です（`Master/FrmHaigo.cs:398-400`）。

### 2.2 マスタのテーブル

#### `M_KEIYAKU` 契約マスタ（`Common/DbInit.cs:45-52`）

| 列 | 型 | 制約 | 意味 | 画面の桁・必須 |
|---|---|---|---|---|
| `KEIYAKU_CD` | TEXT | PK, NOT NULL | 契約コード | 10、必須、半角英数字とハイフン |
| `SEKOSHA_MEI` | TEXT | | 施工者名 | 50、必須 |
| `GENBA_MEI` | TEXT | | 現場名 | 50、必須 |
| `GENBA_JUSHO` | TEXT | | 現場住所 | 100 |
| `TEL` | TEXT | | 電話 | 20、半角数字とハイフン |
| `BIKO` | TEXT | | 備考 | 200 |

桁と必須は `Master/FrmKeiyaku.cs:12-17`、`215-223` にあります。

#### `M_HAIGO` 配合情報（`Common/DbInit.cs:54-64`）

| 列 | 型 | 制約 | 意味 | 画面の桁・必須 |
|---|---|---|---|---|
| `HAIGO_NO` | TEXT | PK, NOT NULL | 配合番号 | 10、必須、半角英数字とハイフン |
| `YOBIKATA` | TEXT | | 呼び方（例 `普通 21-15-20 N`） | 30、必須 |
| `YOBI_KYODO` | INTEGER | | 呼び強度（N/mm²） | 整数3桁 |
| `SLUMP` | INTEGER | | スランプ（cm） | 整数3桁 |
| `SAIDAI_SUNPO` | INTEGER | | 粗骨材の最大寸法（mm） | 整数3桁 |
| `CEMENT_SHURUI` | TEXT | | セメントの種類（自由入力） | 30 |
| `YOSEKI_WARIMASHI` | TEXT（小数） | | 容積割増 | 必須、整数1桁・小数3桁、0 より大きい。初期値 1.015 |
| `BIKO` | TEXT | | 備考 | 200 |
| `SAIKOTSUZAI_RITSU` | TEXT（小数） | | 細骨材率（%） | 空欄可、0〜100、小数1桁 |

桁と必須は `Master/FrmHaigo.cs:16-37`、`315-387` にあります。`SAIKOTSUZAI_RITSU` は後の版で足した列です（`Common/DbInit.cs:162`）。

#### `M_HAIGO_TANNI` 配合表単位量（`Common/DbInit.cs:77-84`）

| 列 | 型 | 制約 | 意味 |
|---|---|---|---|
| `HAIGO_NO` | TEXT | PK(1), NOT NULL | 配合番号（論理的に `M_HAIGO` を参照） |
| `BIN_NO` | INTEGER | PK(2), NOT NULL | ビン番号（論理的に `M_BIN` を参照） |
| `HAIGO_RYO` | TEXT（小数） | | 利用者が入力した単位量（kg/m³ と推測） |
| `TANNI_RYO` | TEXT（小数） | | 配合表単位量。`HAIGO_RYO` を比率で分けた結果。帳票、納入書、設定値の計算はこちらを使う |
| `KONGO_HIRITSU` | TEXT（小数） | | 混合比率（%）。配合ごと、ビンごと。空欄可 |

配合で使わないビンの行は持ちません（`Common/DbInitSample.cs:148`、`Master/FrmHaigo.Db.cs:159-162`）。

#### `M_BIN` 計量ビンマスタ（`Common/DbInit.cs:67-74`）

| 列 | 型 | 制約 | 意味 | 画面の桁・必須 |
|---|---|---|---|---|
| `BIN_NO` | INTEGER | PK, NOT NULL | ビン番号（貯蔵ビンの並び） | 必須、1〜13 |
| `ZAIRYO_KBN` | INTEGER | NOT NULL | 材料区分（2.5 節） | 必須、コンボで 1〜6 |
| `ZAIRYO_MEI` | TEXT | | そのビンに入れている実際の材料名（例 `砕石2005`） | 20、必須 |
| `KEIRYO_KETA` | INTEGER | NOT NULL DEFAULT 0 | 計量値の小数桁 | 必須、0〜4 |
| `SHIYO_FLG` | INTEGER | NOT NULL DEFAULT 1 | 1 は使用、0 は未使用 | チェックボックス。新規の初期値は使用 |
| `BIN_KIGO` | TEXT | | ビン記号（例 `G1`） | 必須、半角英数字 1〜5 文字、ほかのビンと重複不可（大文字小文字を区別しない） |

桁と必須は `Master/FrmBin.cs:15-24`、`232-304`、`Master/FrmBin.Db.cs:14`、`74-78` にあります。`BIN_KIGO` は後の版で足した列です（`Common/DbInit.cs:163-166`）。「粗骨材①」のような配合表の列の名前はビンに持たせていません。配合ごとに計算で決めます（2.6 節）。

#### `M_SETTEI` 設定（`Common/DbInit.cs:144-148`）

| 列 | 型 | 制約 | 意味 |
|---|---|---|---|
| `SETTEI_KEY` | TEXT | PK, NOT NULL | キー |
| `SETTEI_CHI` | TEXT | | 値（すべて文字列で保存） |
| `BIKO` | TEXT | | 説明 |

使っているキーは次のとおりです（`Common/DbInitSample.cs:49-60`、`Common/Settei.cs:11-20`）。

| キー | サンプルの値 | 意味 |
|---|---|---|
| `KAISHA_MEI` | 架空生コンクリート株式会社 | 帳票の会社名 |
| `KOJO_MEI` | 架空工場 | 帳票（納入書）の工場名 |
| `HANTEI_KIJUN_1`〜`_6` | 1, 2, 1, 3, 3, 3 | 材料区分 1〜6 ごとの合否判定基準（±%） |
| `GOSA_INJI_KETA` | 0 | 差（%）の小数桁 |

### 2.3 取引のテーブル

マスタとのつながりを示すために載せます。業務の詳しい動きは別の文書で扱います。

#### `T_YOTEI` 出荷予定（`Common/DbInit.cs:87-97`）

| 列 | 型 | 制約 | 意味 |
|---|---|---|---|
| `SHUKKA_BI` | TEXT | PK(1) | 出荷日 `yyyy-MM-dd` |
| `SHUKKA_NO` | INTEGER | PK(2) | 出荷No。出荷日ごとに契約単位で 1 から振る |
| `EDABAN` | INTEGER | PK(3) | 枝番。同じ日、同じ契約で配合が違う予定を 1, 2… で分ける |
| `KEIYAKU_CD` | TEXT | | 契約コード |
| `HAIGO_NO` | TEXT | | 配合番号 |
| `YOTEI_SURYO` | TEXT（小数） | | 予定数量（m³ と推測） |
| `KAISHI_JIKOKU` | TEXT | | 開始時刻 `HH:mm` |
| `BIKO` | TEXT | | 備考（打設箇所が入る。例 `基礎`） |

番号の振り方は `Common/ShukkaKey.cs` にあるとコメントにあります（`Common/DbInit.cs:85-86`）。「同じ日、同じ契約、同じ配合の予定は1つ」は画面側の決まりで、スキーマは強制しません（`Common/DbInitIkoKey.cs:146` のコメントより推測）。

#### `T_YOTEI_SHIJI` 出荷指示配合値（`Common/DbInit.cs:100-107`）

PK は `SHUKKA_BI, SHUKKA_NO, EDABAN, BIN_NO` です。列は `SHIJI_RYO`（TEXT 小数）だけです。行がないビンは `M_HAIGO_TANNI.TANNI_RYO`（配合計画値）を指示値とみなします（`Common/DbInit.cs:98-99`）。

#### `T_JISSEKI` 出荷実績（伝票）（`Common/DbInit.cs:111-123`）

| 列 | 型 | 制約 | 意味 |
|---|---|---|---|
| `SHUKKA_BI`, `SHUKKA_NO`, `EDABAN` | | PK(1〜3) | 親の予定のキー |
| `RUIKEI_DAISU` | INTEGER | PK(4) | 累計台数。その予定の何台目か。画面と帳票の伝票No |
| `KEIYAKU_CD`, `HAIGO_NO` | TEXT | | 予定から写した値（非正規化） |
| `SHA_BAN` | TEXT | | 車番 |
| `SEIZO_RYO` | TEXT（小数） | | 製造量 |
| `HATSU_JIKOKU` | TEXT | | 発時刻 |
| `TOJITSU_RUIKEI_DAISU` | INTEGER | | 当日伝票累計台数。その日の伝票の通し番号。登録時にその日の最大＋1 |

#### `T_DOKAJU` 動荷重（`Common/DbInit.cs:128-142`）

| 列 | 型 | 制約 | 意味 |
|---|---|---|---|
| 伝票のキー4列 | | PK(1〜4) | 親の伝票 |
| `BATCH_NO` | INTEGER | PK(5) | 伝票の中のバッチ番号（1, 2） |
| `BIN_NO` | INTEGER | PK(6) | ビン番号 |
| `RUIKEI_BATCH_NO` | INTEGER | | 当日累計バッチ数。その日の製造順の通し番号 |
| `KEIRYO_JIKOKU` | TEXT | | 計量時刻 |
| `NERI_RYO` | TEXT（小数） | | 練量（m³ と推測） |
| `SETTEI_CHI` | TEXT（小数） | | 設定値 |
| `KEIRYO_CHI` | TEXT（小数） | | 計量値 |
| `HYOMENSUI_RITSU` | TEXT（小数） | | 表面水率（骨材のビンだけ値がある） |

`RUIKEI_BATCH_NO`、`KEIRYO_JIKOKU`、`NERI_RYO` はバッチ単位の値です。同じバッチのビンの行にはすべて同じ値が入ります（`Common/DbInit.cs:127`）。正規化されていません。

### 2.4 ER 図

実線は論理的な参照です。DB の外部キーとしては1本も定義されていません。

```mermaid
erDiagram
    M_KEIYAKU ||--o{ T_YOTEI : "KEIYAKU_CD"
    M_HAIGO ||--o{ T_YOTEI : "HAIGO_NO"
    M_HAIGO ||--o{ M_HAIGO_TANNI : "HAIGO_NO"
    M_BIN ||--o{ M_HAIGO_TANNI : "BIN_NO"
    T_YOTEI ||--o{ T_YOTEI_SHIJI : "SHUKKA_BI+SHUKKA_NO+EDABAN"
    M_BIN ||--o{ T_YOTEI_SHIJI : "BIN_NO"
    T_YOTEI ||--o{ T_JISSEKI : "SHUKKA_BI+SHUKKA_NO+EDABAN"
    M_KEIYAKU ||--o{ T_JISSEKI : "KEIYAKU_CD (copy)"
    M_HAIGO ||--o{ T_JISSEKI : "HAIGO_NO (copy)"
    T_JISSEKI ||--o{ T_DOKAJU : "SHUKKA_BI+SHUKKA_NO+EDABAN+RUIKEI_DAISU"
    M_BIN ||--o{ T_DOKAJU : "BIN_NO"

    M_KEIYAKU {
        TEXT KEIYAKU_CD PK
        TEXT SEKOSHA_MEI
        TEXT GENBA_MEI
        TEXT GENBA_JUSHO
        TEXT TEL
        TEXT BIKO
    }
    M_HAIGO {
        TEXT HAIGO_NO PK
        TEXT YOBIKATA
        INTEGER YOBI_KYODO
        INTEGER SLUMP
        INTEGER SAIDAI_SUNPO
        TEXT CEMENT_SHURUI
        TEXT YOSEKI_WARIMASHI "decimal"
        TEXT BIKO
        TEXT SAIKOTSUZAI_RITSU "decimal"
    }
    M_HAIGO_TANNI {
        TEXT HAIGO_NO PK
        INTEGER BIN_NO PK
        TEXT HAIGO_RYO "decimal"
        TEXT TANNI_RYO "decimal"
        TEXT KONGO_HIRITSU "decimal"
    }
    M_BIN {
        INTEGER BIN_NO PK
        INTEGER ZAIRYO_KBN
        TEXT ZAIRYO_MEI
        INTEGER KEIRYO_KETA
        INTEGER SHIYO_FLG
        TEXT BIN_KIGO
    }
    M_SETTEI {
        TEXT SETTEI_KEY PK
        TEXT SETTEI_CHI
        TEXT BIKO
    }
    T_YOTEI {
        TEXT SHUKKA_BI PK
        INTEGER SHUKKA_NO PK
        INTEGER EDABAN PK
        TEXT KEIYAKU_CD
        TEXT HAIGO_NO
        TEXT YOTEI_SURYO "decimal"
        TEXT KAISHI_JIKOKU
        TEXT BIKO
    }
    T_YOTEI_SHIJI {
        TEXT SHUKKA_BI PK
        INTEGER SHUKKA_NO PK
        INTEGER EDABAN PK
        INTEGER BIN_NO PK
        TEXT SHIJI_RYO "decimal"
    }
    T_JISSEKI {
        TEXT SHUKKA_BI PK
        INTEGER SHUKKA_NO PK
        INTEGER EDABAN PK
        INTEGER RUIKEI_DAISU PK
        TEXT KEIYAKU_CD
        TEXT HAIGO_NO
        TEXT SHA_BAN
        TEXT SEIZO_RYO "decimal"
        TEXT HATSU_JIKOKU
        INTEGER TOJITSU_RUIKEI_DAISU
    }
    T_DOKAJU {
        TEXT SHUKKA_BI PK
        INTEGER SHUKKA_NO PK
        INTEGER EDABAN PK
        INTEGER RUIKEI_DAISU PK
        INTEGER BATCH_NO PK
        INTEGER BIN_NO PK
        INTEGER RUIKEI_BATCH_NO
        TEXT KEIRYO_JIKOKU
        TEXT NERI_RYO "decimal"
        TEXT SETTEI_CHI "decimal"
        TEXT KEIRYO_CHI "decimal"
        TEXT HYOMENSUI_RITSU "decimal"
    }
```

画面の削除チェックが守っている参照は次のとおりです。

| 消すもの | 止める条件 | 根拠 |
|---|---|---|
| 契約 | `T_JISSEKI` か `T_YOTEI` で使われている | `Master/FrmKeiyaku.cs:325-340` |
| 配合 | `T_JISSEKI` か `T_YOTEI` で使われている。止めなければ `M_HAIGO_TANNI` もいっしょに消す | `Master/FrmHaigo.Db.cs:205-232` |
| ビン | `M_HAIGO_TANNI` か `T_DOKAJU` で使われている | `Master/FrmBin.Db.cs:158-173` |

ビンの削除チェックは `T_YOTEI_SHIJI.BIN_NO` を見ていません（`Master/FrmBin.Db.cs:158-173`）。そのため、出荷指示配合値だけで使われているビンは消せます。消すと `T_YOTEI_SHIJI` に参照先のない行が残ります（コードからの推論。動かして確かめてはいない）。

### 2.5 区分値

`M_BIN.ZAIRYO_KBN` の値は次のとおりです（`Common/ZairyoKbn.cs:9-27`、`39`）。区分ごとのビン数の上限は帳票の列数で決まります（`Report/TanniryoCalc.cs:49-57`、`106-109`）。

| 値 | 名前 | 記号の頭 | ビン数の上限 | 表面水率 |
|---|---|---|---|---|
| 1 | セメント | C | 1 | なし |
| 2 | 混和材 | F | 2 | なし |
| 3 | 水 | W | 1 | なし |
| 4 | 細骨材 | S | 3 | あり |
| 5 | 粗骨材 | G | 3 | あり |
| 6 | 混和剤 | AE | 3 | なし |

上限の合計は 13 で、ビン番号の範囲 1〜13 と一致します（`Master/FrmBin.cs:14-16`）。表面水率を持つのは骨材（4 と 5）だけです（`Common/ZairyoKbn.cs:48-51`）。

`M_BIN.SHIYO_FLG` は 1 が使用、0 が未使用です（`Master/FrmBin.Db.cs:62`）。

### 2.6 配合表の列の名前

帳票の列は 15 列です。並びは「セメント、混和材①②、水、細骨材①②③、細骨材計、粗骨材①②③、粗骨材計、混和剤①②③」です（`Report/TanniryoCalc.cs:13-16`、`25-32`）。

配合ごとに、単位量があるビンを材料区分の中でビン番号の小さい順に①②③へ詰めます。たとえば細骨材が S1 と S3 の配合では、細骨材① が S1、細骨材② が S3 になります（`Report/TanniryoCalc.cs:111-118`）。同じビンでも、配合によって列の名前が変わります。

## 3. マスタ画面ごとの仕様

3 画面とも同じ作りです。上に入力欄、下に一覧があり、ボタンは **新規**、**登録**、**削除**、**閉じる** です。一覧の行を選ぶとコードの欄が読み取り専用になり、更新の状態になります。**新規** を押すと入力欄が空になり、新規の状態に戻ります。

### 3.1 契約マスタ `FrmKeiyaku`

目的は、出荷先の現場（施工者、現場名、住所、電話）を契約コードで登録することです。予定入力と実績入力のコンボに出ます（`Common/ComboList.cs:13-17`）。

入力項目は 2.2 節の `M_KEIYAKU` の表のとおりです（ラベルは `Master/FrmKeiyaku.Designer.cs:64-160`）。一覧は契約コード順です（`Master/FrmKeiyaku.cs:278-282`）。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| K-1 | 新規の状態で、登録済みの契約コードを入れた | **登録** を押す | 「すでに登録されています」で止まる。上書きしない | `Master/FrmKeiyaku.cs:228-238`、`296-305` |
| K-2 | 一覧から契約を選んだ | 項目を直して **登録** を押す | 契約コード以外の列を更新する。契約コードは変えられない | `Master/FrmKeiyaku.cs:196-210`、`306-310` |
| K-3 | 契約コードに半角英数字とハイフン以外の文字がある | **登録** を押す | エラーになる | `Master/FrmKeiyaku.cs:217`、`Common/GamenUtil.cs:76-87`、`Common/NyuryokuCheck.cs:22` |
| K-4 | 施工者名か現場名が空欄 | **登録** を押す | エラーになる | `Master/FrmKeiyaku.cs:218-219` |
| K-5 | 電話に半角数字とハイフン以外の文字がある | **登録** を押す | エラーになる。空欄はよい | `Master/FrmKeiyaku.cs:243-255` |
| K-6 | 契約が出荷実績か出荷予定で使われている | **削除** を押す | 件数を出して止める | `Master/FrmKeiyaku.cs:325-340` |
| K-7 | 契約がどこでも使われていない | **削除** を押して確認で「はい」 | 物理削除する | `Master/FrmKeiyaku.cs:136-142`、`343-346` |

### 3.2 計量ビンマスタ `FrmBin`

目的は、プラントの貯蔵ビン（1〜13）ごとに、材料区分、実際の材料名、ビン記号、計量値の小数桁、使用の有無を登録することです。配合情報の下段の一覧には使用中のビンだけが出ます（`Master/FrmHaigo.Db.cs:56-66`）。

入力項目は 2.2 節の `M_BIN` の表のとおりです（ラベルは `Master/FrmBin.Designer.cs:68-176`）。一覧はビン番号順で、材料区分の名前と「使用」「未使用」を足して出します（`Master/FrmBin.Db.cs:52-65`）。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| B-1 | ビン番号が 1〜13 の外 | **登録** を押す | 「帳票の列が 13 ビン分のため」でエラーになる | `Master/FrmBin.cs:261-274` |
| B-2 | 新規の状態で、登録済みのビン番号を入れた | **登録** を押す | 止まる。上書きしない | `Master/FrmBin.cs:280-290`、`Master/FrmBin.Db.cs:85-94` |
| B-3 | ビン記号が空欄、6 文字以上、または半角英数字以外 | **登録** を押す | エラーになる | `Master/FrmBin.cs:245-251`、`Master/FrmBin.Db.cs:14` |
| B-4 | ビン記号がほかのビンと同じ（大文字小文字の違いだけでも） | **登録** を押す | エラーになる | `Master/FrmBin.cs:252-256`、`Master/FrmBin.Db.cs:74-78` |
| B-5 | 計量値の小数桁が 0〜4 の外 | **登録** を押す | エラーになる | `Master/FrmBin.cs:293-304` |
| B-6 | その材料区分のビンが、ほかにすでに上限数ある（未使用のビンも数える） | **登録** を押す | 「〇〇のビンは n つまで」でエラーになる | `Master/FrmBin.cs:93-99`、`Master/FrmBin.Db.cs:133-145` |
| B-7 | 配合表単位量か動荷重で使われているビンの小数桁を減らす | **登録** を押す | 警告つきの確認を出す。既定のボタンは「いいえ」。「はい」なら登録する。既存のデータは丸め直さない | `Master/FrmBin.cs:104-113`、`Master/FrmBin.Db.cs:113-127` |
| B-8 | ビンが配合表単位量か動荷重で使われている | **削除** を押す | 止めて、「使用する」を外すよう案内する | `Master/FrmBin.Db.cs:158-173` |
| B-9 | 新規の状態 | 画面を開く、または **新規** を押す | 「使用する」にチェックが入った状態になる | `Master/FrmBin.cs:198-208` |

### 3.3 配合情報 `FrmHaigo`

目的は、配合（呼び方、強度、スランプ、容積割増など）と、その配合のビンごとの単位量を1画面で登録することです。

画面は 3 つの部分に分かれます（`Master/FrmHaigo.Designer.cs:94-425`）。

- 上段: 配合の項目。2.2 節の `M_HAIGO` の表のとおり。
- 中段: 単位量の一覧。使用中のビンをビン番号順に並べます。列はビン番号、記号、材料名、比率（入力）、単位量（入力）、配合表の列（表示）、配合表単位量（表示）です。材料区分と小数桁は隠し列です。
- 下段: 配合の一覧（配合番号順）。

**配合表単位量に反映** ボタンで、入力した単位量を比率で分けて配合表単位量を出します。結果は画面に出すだけで、DB には書きません（`Master/FrmHaigo.cs:600-613`）。

反映の計算（`Master/HaigoHanei.cs`）は材料区分ごとに次のとおり動きます。

1. 全ビンの単位量が空欄なら、全ビンの配合表単位量を空欄にする（`Master/HaigoHanei.cs:57-61`）。
2. その区分に比率が1つもなければ、単位量をそのまま配合表単位量に写す（`Master/HaigoHanei.cs:82-89`）。
3. その区分の単位量が全部空欄なら、配合表単位量も全部空欄にする（`Master/HaigoHanei.cs:92-99`）。
4. 比率の合計が 100 でなければエラーにする（`Master/HaigoHanei.cs:101-106`）。
5. 区分の単位量の合計（比率のないビンに入れた値も含める）を、比率のあるビンにビン番号順で割り当てる。最後のビン以外は `合計 × 比率 ÷ 100` をビンの小数桁で四捨五入する（0.5 は 0 から遠い方へ）。最後のビンは「合計 − ほかのビンの和」にして、和を合計にそろえる（`Master/HaigoHanei.cs:109-123`、`Common/Marume.cs:15-17`）。
6. 比率のないビンの配合表単位量は空欄にする（`Master/HaigoHanei.cs:124-127`）。

サンプルの A04163 で確かめると、細骨材の合計 843、比率 40・35・25 から、S1 は 337（843×0.40＝337.2）、S2 は 295（295.05）、S3 は残りの 211 になります。これは `TANNI_RYO` のサンプル値と一致します（`Common/DbInitSample.cs:153-154`）。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| H-1 | 新規の状態 | 画面を開く、または **新規** を押す | 容積割増に 1.015 が入る。単位量の一覧は使用中のビンを空欄で並べる | `Master/FrmHaigo.cs:260-274`、`Common/DbInitSample.cs:17` |
| H-2 | 新規の状態で、登録済みの配合番号を入れた | **登録** を押す | 止まる。上書きしない | `Master/FrmHaigo.cs:331-341`、`Master/FrmHaigo.Db.cs:115-120` |
| H-3 | 容積割増が空欄、0 以下、または整数1桁・小数3桁を超える | **登録** を押す | エラーになる | `Master/FrmHaigo.cs:346-357` |
| H-4 | 細骨材率が 0〜100 の外、または小数2桁以上 | **登録** を押す | エラーになる。空欄はよい | `Master/FrmHaigo.cs:362-387` |
| H-5 | 比率が 0 以下、100 超、または小数2桁以上 | **反映** か **登録** を押す | エラーになる。空欄はよい | `Master/FrmHaigo.cs:536-546`、`565-577` |
| H-6 | 単位量の整数部が 5 桁を超える、または小数部がビンの `KEIRYO_KETA` を超える | **反映** か **登録** を押す | エラーになる。変更していない登録済みの値は、表示した桁まで許す | `Master/FrmHaigo.cs:548-559` |
| H-7 | 比率のある区分で、比率の合計が 100 でない | **反映** を押す | 「比率の合計が 100 になっていません（合計 n）」でエラーになる | `Master/HaigoHanei.cs:101-106` |
| H-8 | 反映すると、配合表単位量が表示中の値とも入力した単位量とも違う値に変わる行がある | **反映** を押す | 先頭3行までの「前→後」を出して確認する | `Master/FrmHaigo.cs:139-144`、`662-679`、`Master/HaigoHanei.cs:34-48` |
| H-9 | 一覧を表示したときから値を変えたが、反映していない | **登録** を押す | 「配合表単位量に反映してから登録してください」で止まる | `Master/FrmHaigo.cs:414-419`、`Master/FrmHaigo.Db.cs:12`、`78-97` |
| H-10 | 一覧を表示したときから値を変えていない | **登録** を押す | 反映し直しは求めない。前の版から移した配合を、上段だけ直して登録できるようにするため | `Master/FrmHaigo.cs:409-419` |
| H-11 | 単位量も配合表単位量も全部空欄 | **登録** を押す | 単位量なしの配合として登録できる | `Master/FrmHaigo.Db.cs:80-83` |
| H-12 | 配合が出荷実績で使われていて、登録済みの配合表単位量を空欄にする行がある | **登録** を押す | 止める。配合表単位量は帳票の配合計画値に使うため | `Master/FrmHaigo.Db.cs:176-193` |
| H-13 | 登録の確認で「はい」 | 登録する | 配合と単位量を1つのトランザクションで保存する。単位量はビンごとに消してから入れ直す。単位量、比率、配合表単位量が全部空欄の行は持たない | `Master/FrmHaigo.Db.cs:111-169` |
| H-14 | 未使用（`SHIYO_FLG = 0`）のビンの単位量の行がある | どの配合でも **登録** する | その配合の未使用ビンの行を消す。出荷実績の有無は見ない | `Master/FrmHaigo.Db.cs:152-154` |
| H-15 | 配合が出荷予定か出荷実績で使われている | **削除** を押す | 件数を出して止める | `Master/FrmHaigo.Db.cs:205-219` |
| H-16 | 配合に配合表単位量がある | **削除** を押す | 確認に「配合表単位量（n 件）もいっしょに削除します」と出す。「はい」なら両方を1つのトランザクションで消す | `Master/FrmHaigo.cs:441-450`、`Master/FrmHaigo.Db.cs:225-232` |
| H-17 | 単位量の一覧を表示する、または反映する | 表示が変わる | 配合表単位量があるビンに「配合表の列」（例 粗骨材①）を出す | `Master/FrmHaigo.cs:470-490` |

H-14 と H-12 を合わせると、次の穴があります（コードからの推論。動かして確かめてはいない）。出荷実績がある配合のビンを未使用にし、その後にその配合を登録すると、そのビンの配合表単位量が消えます。H-12 のチェックは一覧に出る使用中のビンしか見ないためです。帳票の配合計画値が変わるおそれがあります。

### 3.4 画面の部品とコンボの共通動作

予定入力と実績入力は、契約と配合を「コード欄＋コンボ」で選びます（`Common/CodeComboRendo.cs`）。マスタの使われ方を知るために載せます。

- コンボの表示は `コード＋全角空白＋名称` です。契約は現場名、配合は呼び方を出します（`Common/ComboList.cs:13-27`）。
- コード欄で Enter を押すかフォーカスを外すと、同じコードの項目を選びます。まず表記が同じものを探し、なければ大文字小文字を無視して探します（`Common/CodeComboRendo.cs:94-108`、`155-175`）。
- マスタにないコードは入力を残したままコンボを未選択にし、登録のときに「未登録の〇〇です」でエラーにします（`Common/CodeComboRendo.cs:129-141`）。

## 4. 移行処理（`DbInitIko*`）

既存の DB ファイルを開くと、起動のたびに次の順で動きます。全体が1つのトランザクションなので、途中で失敗するとすべて巻き戻ります（`Common/DbInit.cs:18-35`、`151-184`）。新しく DB を作るときは、作りかけのファイルを失敗時に消します（`Common/DbInit.cs:27-35`）。どの段も、移行済みなら何もしません。

| 順 | 処理 | 内容 | 根拠 |
|---|---|---|---|
| 1 | `CREATE TABLE IF NOT EXISTS` | 足りないテーブルを今の定義で作る | `Common/DbInit.cs:153-156` |
| 2 | 列の追加 | `T_DOKAJU.KEIRYO_JIKOKU`、`T_DOKAJU.RUIKEI_BATCH_NO`、`M_HAIGO.SAIKOTSUZAI_RITSU`、`M_BIN.BIN_KIGO`、`M_HAIGO_TANNI.HAIGO_RYO` がなければ足す | `Common/DbInit.cs:157-173`、`263-275` |
| 2a | `IkoBatchNo` | `RUIKEI_BATCH_NO` を足したとき。前の版の `BATCH_NO`（1日の通し番号）を `RUIKEI_BATCH_NO` に移す。`BATCH_NO` は伝票ごとに 1, 2… と振り直す。主キーがぶつからないよう、いったん負の数にする | `Common/DbInit.cs:233-239` |
| 2b | `IkoBinKigo` | `BIN_KIGO` を足したとき。区分の記号の頭に、区分の中のビン番号順の連番を付ける（G1、G2…） | `Common/DbInit.cs:245-257` |
| 2c | `HAIGO_RYO` の初期化 | `HAIGO_RYO` を足したとき。前の版は配合表単位量を直接入れていたので、`HAIGO_RYO = TANNI_RYO` にする | `Common/DbInit.cs:169-173` |
| 3 | 設定の追加 | `KOJO_MEI` がなければ「架空工場」で足す。すでにある値は変えない | `Common/DbInit.cs:174`、`221-226` |
| 4 | `IkoKey` | キーの移行（下で説明） | `Common/DbInitIkoKey.cs:53-74` |
| 5 | `IkoSuchiText` | 小数の列が `REAL` のテーブルを作り直し、値を `decimal` の文字にして入れ直す。今の定義にない列が古いテーブルにあれば、その列も足して値を残す | `Common/DbInitIko.cs:19-26`、`36-46`、`81-106` |
| 5a | `KongoHiritsuZeroWoKuranNi` | 比率が 0 の行を空欄（`NULL`）にする。最初の版は 0 を登録できたが、今の入力チェックでは 0 を受け付けないため | `Common/DbInitIko.cs:53-58` |
| 6 | 列の追加と採番 | `T_JISSEKI.TOJITSU_RUIKEI_DAISU` を足し、空欄の伝票に、出荷日ごとに「発時刻、出荷No、枝番、累計台数」の順で その日の最大＋1 から振る | `Common/DbInit.cs:182-183`、`192-212` |

キーの移行（順 4）の中身は次のとおりです。

- **判定**: `T_YOTEI` に `YOTEI_NO` 列があるか、`T_JISSEKI` と `T_DOKAJU` に `EDABAN` 列がなければ前の版とみなす（`Common/DbInitIkoKey.cs:80-89`）。前の版のキーは、予定が `YOTEI_NO`（自動採番）、伝票が `SHUKKA_NO`（文字。例 `901-02`）でした（`Common/DbInitIkoKey.cs:7-9`）。
- **古いテーブルの扱い**: 名前の後ろに `_KYU` を付けて残し、消しません。今の定義でテーブルを作り直します（`Common/DbInitIkoKey.cs:60-65`）。
- **予定のまとめ**: 同じ出荷日、契約、配合の予定を1つにまとめます。予定数量は足し、開始時刻は早い方、備考は重複を除いて「、」でつなぎます（`Common/DbInitIkoKey.cs:150-161`）。
- **伝票の親の決め方**: 伝票の `YOTEI_NO` の予定が出荷日、契約、配合とも同じならその予定にします。違えば同じ出荷日、契約、配合の予定にします。それもなければ備考「移行で作成」の予定を作ります（`Common/DbInitIkoKey.cs:20`、`121-141`）。
- **採番**: 出荷日ごとに、契約を最初に出た順（発時刻、同じなら前の版の予定番号順）に出荷No を 1 から振ります。同じ契約の予定には枝番を 1 から振ります（`Common/DbInitIkoKey.cs:167-182`）。伝票の累計台数は予定の中で「前の版の累計台数、発時刻、出荷No」の順に 1 から振り直します（`Common/DbInitIkoKey.cs:199-214`）。
- **動荷重**: 前の版の出荷No から新しい伝票キーを引いて移します。伝票が見つからない動荷重は移さず、`T_DOKAJU_KYU` に残ります（`Common/DbInitIkoKey.cs:220-240`）。
- 前の版の `M_BIN.HIRITSU` と `SHIYO_ZAIRYO_MEI` の列は、残したまま読みません（`Common/DbInit.cs:167-168`）。

## 5. サンプルデータの傾向

サンプルはすべて架空の値で、新しく DB を作ったときだけ入ります。乱数は使わないので毎回同じ DB になります（`Common/DbInitSample.cs:5-13`）。

### 5.1 コード体系

| 項目 | 形 | 例 | 根拠 |
|---|---|---|---|
| 契約コード | `K` ＋ 数字3桁 | K001〜K006 | `Common/DbInitSample.cs:106-114` |
| 配合番号 | 英字1文字 ＋ 数字5桁 | A04163、B02418 | `Common/DbInitSample.cs:128-135` |
| ビン番号 | 1〜13 | | `Common/DbInitSample.cs:78-93` |
| ビン記号 | 区分の記号の頭 ＋ 連番 | C1、F1、F2、W1、S1〜S3、G1〜G3、AE1〜AE3 | `Common/DbInitSample.cs:78-93` |
| 伝票No の表示 | `出荷No(3桁)-枝番(2桁)-累計台数(2桁)` | 001-02-03 | `Common/DbInitSample.cs:241`、`248-283` |

配合番号の頭の英字は、A が普通ポルトランド、B が早強ポルトランドに対応しています（推測。サンプル 5 件がそうなっているだけ）。数字5桁の意味は読み取れません。A02418 は 24-18-20 で「24」「18」に見えますが、B02418 は 24-12-20 で合いません。

呼び方は「セメントの略称 強度-スランプ-最大寸法 記号」の形です（例 `普通 21-15-20 N`）。JIS A 5308 の呼び方に沿った書き方と見られます（推測）。`YOBI_KYODO`、`SLUMP`、`SAIDAI_SUNPO` と呼び方の中の数字は二重に持っていて、一致は画面でも DB でも検査しません。

### 5.2 マスタの値

- ビンは 13 本すべて使用中です。実際の材料名は砕石2005、陸砂、上水道水、普通ポルトランド、フライアッシュ、AE減水剤などです。
- 計量値の小数桁は、水が 1、混和剤が 2、ほかは 0 です（`Common/DbInitSample.cs:76-77`）。
- 配合は 5 件で、容積割増はすべて 1.015 です。比率を使う区分と使わない区分が混ざっています。たとえば A02418 は骨材も手入力、A05301 は細骨材だけ比率を使います（`Common/DbInitSample.cs:146-176`）。
- 合否判定基準は、セメント ±1%、混和材 ±2%、水 ±1%、骨材と混和剤 ±3% です（`Common/DbInitSample.cs:53-58`）。
- 契約の備考には「午前のみ受入」「ポンプ車打設」「場内速度10km/h」のような運用上の注意が入っています（`Common/DbInitSample.cs:109-113`）。

### 5.3 取引の値

- 出荷日は 2026-12-01〜04 と 07 の 5 日で、予定は1日3件です。伝票は予定ごとに 2〜3 件、伝票ごとに 1〜2 バッチです（`Common/DbInitSample.cs:7`）。
- 枝番の例は 2 つあります。12/01 の K001（001-01 と 001-02）と、12/03 の K003（002-01 と 002-02）です（`Common/DbInitSample.cs:8`）。
- 出荷指示配合値は、12/01 の 001-01 の水（172.0 を 173.0 に）と S1（337 を 335 に）だけです（`Common/DbInitSample.cs:221-238`）。
- 動荷重には、不合格の例が意図して入っています。水 +3%、セメント +2%、混和材 +3%、混和剤 -4% と、境界でちょうど +1% の合格例です（`Common/DbInitSample.cs:384`、`437`、`446`、`464`、`541`）。

## 6. Web 化で注意すべき点

1. **参照の整合を DB で持たせるか決める。** 今は外部キーがなく、削除チェックは画面のコードにあります（2.4 節）。ビンの削除は `T_YOTEI_SHIJI` を見ていません。既存データに参照先のない行がないかを、移行の前に SQL で数えると安全です。
2. **小数は文字で入っている。** 移行時は `TEXT` を `decimal`（`NUMERIC`）に変えます。`"3.30"` の末尾の 0 は表示桁の情報を持っている可能性があります。単位量の表示桁は `KEIRYO_KETA` と保存値の桁の大きい方なので（`Master/FrmHaigo.cs:492-495`）、`NUMERIC` に変えると桁の情報が消えるおそれがあります（推測）。
3. **桁を減らしても既存の値は丸め直さない。** ビンの小数桁を減らしても保存値はそのままで、表示の桁だけが変わります（`Master/FrmBin.Db.cs:125-126`）。Web 版でも同じにするか決めます。
4. **丸めは四捨五入で、0.5 は 0 から遠い方へ。** JavaScript の `Math.round` や銀行丸めとは結果が違います（`Common/Marume.cs:15-17`）。比率で分けた最後のビンは丸めず、残りを入れます（`Master/HaigoHanei.cs:115-120`）。
5. **反映と登録が分かれている。** 画面で「反映」を押してから「登録」する2段階です（H-9、H-10）。サーバーで常に計算し直すと、前の版から移した配合の `TANNI_RYO` が変わる場合があります（`Master/FrmHaigo.cs:409-413`）。
6. **未使用ビンの単位量が消える。** H-14 の動きで、出荷実績がある配合の計画値が消えるおそれがあります（3.3 節の最後）。仕様か不具合かを業務側に確かめます。
7. **コードの大文字小文字。** 契約コードと配合番号は英小文字も通り（`Common/NyuryokuCheck.cs:22`）、重複チェックは `=` で比べます（`Master/FrmKeiyaku.cs:285-289`）。SQLite の既定の比較は大文字小文字を区別するので、`K001` と `k001` が両方登録できると見られます（推論）。ビン記号だけは `UPPER` で比べます。
8. **ビン 13 本、区分ごとの本数の上限は帳票の列で決まる。** 上限はスキーマではなく `TanniryoCalc` にあります（2.5 節）。Web 版の帳票の形を変えるなら、上限もいっしょに見直します。
9. **配合表の列の名前は配合ごとに変わる。** ビンに固定の名前はありません（2.6 節）。
10. **非正規化がある。** `T_JISSEKI` の契約と配合は予定から写した値です。`T_DOKAJU` のバッチ単位の値はビンの行ごとに重複しています。
11. **`_KYU` と `_IKO` のテーブルが残っている DB がある。** 移行で残した古いテーブル（`T_YOTEI_KYU` など）は、Web 版の移行では対象外にします（`Common/DbInitIkoKey.cs:10`）。`T_DOKAJU_KYU` には伝票のない動荷重が残っている場合があります。
12. **マスタに有効期間や無効フラグがない。** 契約と配合は、使われていると消せないだけで、「使わない」状態を持てません。ビンだけ `SHIYO_FLG` があります。
13. **排他制御がない。** 単一 PC の SQLite が前提で、楽観ロック用の列（更新日時やバージョン）がありません。新規と更新の区別は画面の状態で決め、保存時に存在をもう一度確かめているだけです（`Master/FrmKeiyaku.cs:296-305`）。複数人で使う Web 版では足す必要があります。
14. **会社名と工場名を直す画面がない。** `KAISHA_MEI` と `KOJO_MEI` を書く画面は見つかりませんでした（`Settei.SetValue` の呼び出しは合否判定基準と差の桁だけ。`Report/FrmTanniryoJoken.cs:178-185`）。前の版の DB では `KAISHA_MEI` がない場合があります。起動時に足すのは `KOJO_MEI` だけです（`Common/DbInit.cs:174`）。

## 7. 不明点

- 単位量、予定数量、練量の単位。kg/m³ と m³ と推測しているが、コードに書いていない。
- 配合番号の数字5桁の採番規則（5.1 節）。
- H-14（未使用ビンの単位量を消す）が意図した仕様か。
- `YOBI_KYODO`、`SLUMP`、`SAIDAI_SUNPO` と呼び方の文字列が食い違ったとき、どちらが正か。
- `T_YOTEI_SHIJI` の行を、配合やビンを変えたときにどう扱うか。この文書の範囲（マスタ画面）では触っていない。
- 本番の DB に `_KYU` テーブルや `REAL` の列が残っているか。手元に本番の DB ファイルがないので確かめていない。
- コード中の「設計書 5」「設計書 7-2」が指す設計書（`Common/DbInitIko.cs:7`、`Common/DbInit.cs:214`）。リポジトリの中には見当たらない。
