# 帳票（単位量計量印字記録・納入書）の現行仕様

- 調査日: 2026-12-09
- 種別: リファレンス（現行コードの事実の記録）
- 対象: `legacy-shukka/src/LegacyShukka/Report/` 配下すべて。補助として `Common/Marume.cs`、`Common/GamenUtil.cs`、`Common/Settei.cs`、`Common/ShukkaKey.cs`、`Common/ZairyoKbn.cs`、`Common/DbAccess.cs`、`Common/DbInit.cs`
- 根拠の書き方: `ファイル:行`。パスは `legacy-shukka/src/LegacyShukka/` からの相対
- 検証: 計算式は `legacy-shukka/publish/shukka.db`（読み取り専用で開いた）の伝票 2026-12-01 001-01-01 で手計算し、DB の設定値（T_DOKAJU.SETTEI_CHI）と一致することを確かめた。Given/When/Then の数値例はこの伝票の値
- 推測で書いた所には「推測」と書く。それ以外はコードで確かめた事実

## 0. 帳票の一覧

| 帳票 | 目的 | 起動元 | 用紙 | 単位 | 主なファイル |
|---|---|---|---|---|---|
| 単位量計量印字記録 | 伝票（1台）ごとに、配合計画値から設定値を出す順算、設定値と計量値の単位量〔A〕〔B〕の差と合否、計量値から配合値を戻す逆算を1枚にまとめる品質記録 | メニュー「単位量計量印字記録」→ 出力条件画面（`FrmMenu.cs:56-58`） | A4 縦。1伝票1ページ（入らなければ続きのページ） | 出荷日・出荷No の範囲で複数伝票 | `TanniryoCalc*.cs`、`TanniryoModel.cs`、`TanniryoLayout.cs`、`TanniryoPrint*.cs`、`FrmTanniryoJoken.cs`、`TanniryoJokenCheck.cs`、`FrmTanniryoPreview.cs` |
| レディーミクストコンクリート納入書 | 現場に渡す納入書。JIS A 5308 の様式に近い枠の表（設計書 7-2 の記述） | 出荷実績画面の「納入書」ボタン。一覧で選んだ1伝票（`Shukka/FrmJisseki.cs:150-161`、`293-300`） | A5 横。1伝票1ページ | 1伝票だけ | `NonyushoData.cs`、`NonyushoLayout.cs`、`NonyushoPrint.cs`、`FrmNonyushoPreview.cs` |

2つの帳票の共通処理は `ChohyoHojo.cs`（文字の描画、用紙の選択、原点の補正）。数値の丸めは `Common/Marume.cs`。

参考資料の画像（`reference/legacy-report-preview/` の `tanniryo-*.png`、`20261207/*.png`、`nonyusho-901-03.png`）は**今のコードより前の版**の出力。単位量計量印字記録は横向きで「混合比率」「表面水率の平均」「設定計」「表面水戻し量」の行があり、納入書の No. は「901-03」の形になっている。今のコードは A4 縦で順算・判定・逆算の3区分、No. は累計台数の数字。仕様の正はコードとし、画像は見た目の雰囲気の参考にとどめる。

---

## 1. 単位量計量印字記録

### 1.1 画面の流れ

1. メニューから出力条件画面 `FrmTanniryoJoken` を開く。
2. 条件を入れて「プレビュー」を押す。入力チェック、合否判定基準と差の桁の**保存**、対象伝票の抽出をする（`Report/FrmTanniryoJoken.cs:98-123`）。
3. 対象が0件なら「条件に合う出荷実績がありません。」を出して止まる（`Report/FrmTanniryoJoken.cs:110-114`）。
4. プレビュー画面 `FrmTanniryoPreview` を開く。開くときに全伝票の計算を先に済ませる（`Report/FrmTanniryoPreview.cs:65-82`、`70`）。
5. 帳票に出さないビンがあれば、プレビューを開いた後に警告を1回出す（`Report/FrmTanniryoPreview.cs:85-91`、`97-109`）。
6. 「印刷」で PrintDialog を出して印刷する。ページ範囲の指定と選択範囲の印刷はできない（`Report/FrmTanniryoPreview.cs:177-202`）。

### 1.2 出力条件画面の入力項目

画面の座標はデザイナーの値（9pt で作り、実行時に `GamenFont.Tekiyo` で 14pt に広げる。`Report/FrmTanniryoJoken.cs:22`）。

| 項目 | 部品 | 初期値 | 入力の決まり | 根拠 |
|---|---|---|---|---|
| 出荷日（開始〜終了） | DateTimePicker（Short 書式）×2 | T_JISSEKI の出荷日の最小〜最大。実績がなければ今日〜今日。DateTimePicker の範囲外の日付は範囲の端に寄せる | 開始 ＞ 終了 はエラー「出荷日の開始が終了より後になっています。」 | `Report/FrmTanniryoJoken.cs:68-81`、`Report/TanniryoJokenCheck.cs:58-65`、`Common/GamenUtil.cs:243-268` |
| 出荷No（開始〜終了） | TextBox×2、最大9文字 | 空欄 | 空欄は条件にしない。入れたら `^[0-9]{3}(-[0-9]{2,3}){0,2}$`（001、001-01、001-01-02）。両方入れたら、短い方の長さまでを文字コード順で比べて開始 ＞ 終了 はエラー | `Report/FrmTanniryoJoken.Designer.cs:115`、`132`、`Report/TanniryoJokenCheck.cs:74-101` |
| 合否判定基準を印字する | CheckBox | オン | オフなら「合否判定基準」の行を印字しない（判定そのものはする） | `Report/FrmTanniryoJoken.Designer.cs:150`、`Report/TanniryoPrint.cs:83-89` |
| 合否判定基準（±%）セメント・混和材・水・細骨材・粗骨材・混和剤 | TextBox×6、最大6文字 | M_SETTEI.HANTEI_KIJUN_1〜6 | 0 以上の数値。小数可。符号・桁区切り・指数は不可 | `Report/FrmTanniryoJoken.cs:84-92`、`155-161`、`Report/TanniryoJokenCheck.cs:21-36` |
| 差の小数桁 | TextBox、最大1文字 | M_SETTEI.GOSA_INJI_KETA | 0〜2 の整数 | `Report/TanniryoJokenCheck.cs:11-14`、`43-53` |
| 「プレビュー」「閉じる」 | Button | | | `Report/FrmTanniryoJoken.Designer.cs:391-405` |

- 合否判定基準と差の桁は、「プレビュー」を押したときに M_SETTEI へ**保存する**（7回の別々の UPSERT。トランザクションなし）。画面にも「「プレビュー」を押したときに設定として保存します」と出ている（`Report/FrmTanniryoJoken.cs:107`、`179-186`、`Common/Settei.cs:72-79`、`Report/FrmTanniryoJoken.Designer.cs:387`）。
- 初期表示で出荷日の読み込みに失敗しても、基準と桁の表示は続ける。失敗はメッセージで出す（`Report/FrmTanniryoJoken.cs:42-62`）。

### 1.3 対象伝票の抽出

`TanniryoCalc.GetDenpyoList`（`Report/TanniryoCalc.cs:163-180`）。

```sql
SELECT SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU FROM (
  SELECT J.*, printf('%03d-%02d-%02d', J.SHUKKA_NO, J.EDABAN, J.RUIKEI_DAISU) AS DENPYO_KEY
  FROM T_JISSEKI J WHERE J.SHUKKA_BI BETWEEN @BI_FROM AND @BI_TO)
WHERE (@NO_FROM IS NULL OR substr(DENPYO_KEY, 1, length(@NO_FROM)) >= @NO_FROM)
  AND (@NO_TO   IS NULL OR substr(DENPYO_KEY, 1, length(@NO_TO))   <= @NO_TO)
ORDER BY SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU
```

- 出荷No の条件は、伝票のキーの文字（出荷No-枝番-累計台数）の**先頭を入力の長さだけ切り出した文字列比較**。「002」なら 002-xx-xx、「002-01」なら 002-01-xx が当たる（`Report/TanniryoCalc.cs:157`、`Common/ShukkaKey.cs:134-137`）。
- 出荷日は TEXT（yyyy-MM-dd）の BETWEEN。
- 出力順は出荷日、出荷No、枝番、累計台数。ページ番号はこの順の通し番号。

### 1.4 プレビュー画面

| 部品 | 内容 | 根拠 |
|---|---|---|
| 拡大率 | 全体表示、50%、75%、100%、150%、200%。初期は全体表示 | `Report/FrmTanniryoPreview.cs:14-22`、`122-139` |
| 前ページ・次ページ、「n / 全ページ」 | 全ページは伝票ごとのページ数の合計 | `Report/FrmTanniryoPreview.cs:141-171` |
| 印刷 | PrintDialog（ページ範囲不可）→ Print | `Report/FrmTanniryoPreview.cs:177-202` |
| 閉じる | | `Report/FrmTanniryoPreview.cs:204-207` |

警告メッセージの形は次のとおり（`Report/FrmTanniryoPreview.cs:97-109`）。紙面には出さない。

```
動荷重に値があるのに帳票に出していないビンがあります。そのビンの値は、計・〔A〕〔B〕・判定にも入れていません。

2026-12-01 出荷No 001-01 の伝票No 2: ビン 6（細骨材）は細骨材の列（3列）に入りきらないため、帳票に出していません。
```

### 1.5 紙面のレイアウト

単位はすべて 1/100 インチ（PrintDocument の既定。1 ＝ 0.254mm）。文字の大きさはポイント。フォントは MS Gothic（等幅）だけ（`Report/TanniryoPrint.cs:14`）。

#### 用紙と大枠

| 要素 | 値 | 根拠 |
|---|---|---|
| 用紙 | A4 縦 827 × 1169。印刷ダイアログでプリンターを変えても A4 縦に戻す。プリンターに A4 がなければプリンターの既定の用紙 | `Report/TanniryoLayout.cs:35-36`、`Report/TanniryoPrint.cs:107-112`、`Report/ChohyoHojo.cs:51-68` |
| 余白 | 左右 40（約10mm）、上下 35（約9mm）。紙面の中は x 40〜787、y 35〜1134 | `Report/TanniryoLayout.cs:39-41`、`183` |
| タイトル帯 | y 35〜71（高さ36）。中央に「単位量計量印字記録」14pt。2ページ目からは「単位量計量印字記録（つづき）」。右寄せで上半分に「P. n」（通し番号）、下半分に会社名（M_SETTEI.KAISHA_MEI）9pt | `Report/TanniryoLayout.cs:61`、`Report/TanniryoPrint.cs:17`、`27`、`196-206` |
| ヘッダー | y 71〜135（16 × 4行）。9pt。項目名の幅 56、その右に値 | `Report/TanniryoLayout.cs:63-65`、`Report/TanniryoPrint.cs:236-249` |
| 列見出し | y 141〜171（ヘッダーの後に 6 空けて高さ30。上下2段） | `Report/TanniryoLayout.cs:67-69`、`191` |
| 表の行 | y 171 から。1行 13.5。紙面の下端 1134 まで（標準の大きさで 71 行入る） | `Report/TanniryoLayout.cs:71`、`194-198` |
| 計算式の説明 | 表の下に 8 空けて、見出し「計算式」（高さ14）と 22 行を2列 × 11行（1行 11）。7pt | `Report/TanniryoLayout.cs:95-103`、`239-253`、`Report/TanniryoPrint.cs:179-193` |
| フッター | なし | |

#### ヘッダーの項目

位置は紙面の中の幅（747）に対する割合（`Report/TanniryoPrint.cs:213-231`）。

| 行 | 0〜0.25 | 0.25〜0.5 | 0.5〜0.75 | 0.75〜1 |
|---|---|---|---|---|
| 0 | 出荷日付（yyyy/MM/dd） | 施工者名（0.25〜0.75） | ← | 配合番号 |
| 1 | 出荷No（出荷No-枝番。例 001-01） | 現 場 名（0.25〜0.75） | ← | 呼 び 方 |
| 2 | 伝票No（累計台数の数字。例 2） | 車    番 | 製 造 量（小数2桁） | 容積割増（小数3桁） |
| 3 | （空き） | 発 時 刻 | 時    刻（0.5〜1。各バッチの計量時刻を空白2つで区切って並べる） | ← |

#### 列

- 左の3欄は「材料」（行の見出し。x 40〜200、幅160）、「単位」（x 200〜234）、「ﾊﾞｯﾁ」（x 234〜252）（`Report/TanniryoLayout.cs:80-84`、`Report/TanniryoPrint.cs:264-277`）。
- 材料の列は x 252 から。その伝票で使う材料の列だけを15列の順のまま並べる。細骨材計・粗骨材計の列は出さない（`Report/TanniryoModel.cs:319`）。
- 列の幅は `min(72, 535 ÷ 列数)`。全列同じ幅。列が7列以下なら 72 で、表の右端は紙面の右端まで届かない（`Report/TanniryoLayout.cs:187-190`）。
- 列見出しは2段。上に配合表の列の名前（例 細骨材①）、下にビン記号（M_BIN.BIN_KIGO。例 S1）。ビンの材料名（M_BIN.ZAIRYO_MEI）は使わない（`Report/TanniryoCalc.cs:447-456`）。

#### 行

上から順算・判定・逆算。「ごと」はバッチごとの行で、バッチ数の小さい順に伝票のバッチの数だけ並ぶ。KETA はそのビンの M_BIN.KEIRYO_KETA。行の定義は `Report/TanniryoCalc.Inji.cs:175-211`。

| 区分 | 見出し | 単位 | ごと | 表示の桁 |
|---|---|---|---|---|
| 順算 | c 配合計画値〔単位量〕 | kg/m3 | | KETA |
| | d 出荷指示配合値 | kg/m3 | | KETA |
| | e 容積保証（1.015） | kg/m3 | ○ | 4桁。括弧はその配合の容積割増（3桁）。全バッチ同じ値 |
| | f 丸め | kg/m3 | ○ | KETA。全バッチ同じ値 |
| | g 表面水補正（%） | % | ○ | 1桁 |
| | h 表面水補正値 | kg/m3 | ○ | 4桁 |
| | i 表面水補正 | kg/m3 | ○ | 4桁 |
| | j 容量変更（見出しの右に「(2.00m3)」） | kg | ○ | 4桁 |
| | k 設定値 | kg | ○ | KETA |
| | m 設定値単位量 | kg/m3 | ○ | KETA＋1 |
| 判定 | 設定値の単位量〔A〕 | kg/m3 | | KETA＋1。骨材は区分ごとに結合 |
| | n 計量値 | kg | ○ | KETA |
| | p 運搬車1台分計量値計 | kg | | KETA。骨材も列ごと |
| | 運搬車1台平均単位量〔B〕 | kg/m3 | | KETA＋1。骨材は区分ごとに結合 |
| | 差（B－A）÷A×100 | | | 差の小数桁。骨材は区分ごとに結合 |
| | 合否判定基準 | | | 「±n%」。印字しない設定なら行ごとなし。骨材は区分ごとに結合 |
| | 合否判定 | | | 合格／不合格。骨材は区分ごとに結合 |
| 逆算 | q 容量変更（見出しの右に練量） | kg/m3 | ○ | 4桁 |
| | r 表面水補正値 | kg/m3 | ○ | 4桁 |
| | s 表面水補正 | kg/m3 | ○ | 4桁 |
| | t 丸め | kg/m3 | ○ | KETA |
| | u 容積保証（1.015） | kg/m3 | ○ | 4桁 |
| | v 丸め | kg/m3 | ○ | KETA |
| | w 逆算した配合値〔単位量〕 | kg/m3 | | KETA |

- 行の数は 9 ＋ 15 × バッチ数。基準を印字しないときは1行少ない。
- 単位の表記は ASCII の「kg/m3」「m3」（上付きの³ではない）。
- 結合する行（〔A〕〔B〕、差、基準、合否）は、細骨材の列と粗骨材の列をそれぞれ1つのセルにまとめ、細骨材計・粗骨材計の値を中央に1つ書く。ほかの列は右寄せ（`Report/TanniryoCalc.Inji.cs:53-66`、`252-260`、`Report/TanniryoPrint.Hyo.cs:47-68`）。
- 行の見出しは、前の行と違うときとブロックの先頭とページの先頭だけ書く。バッチごとの行は最初のバッチの行にだけ見出しが出る。「(練量m3)」、単位、バッチ数はすべての行に書く（`Report/TanniryoPrint.Hyo.cs:23-41`）。
- 合否判定の「不合格」は太字にして、文字の周りに枠（太さ1、文字との間1.5）を描く。白黒印刷で目立たせるため（`Report/TanniryoPrint.Hyo.cs:10-16`、`60-79`）。

#### 罫線

`Report/TanniryoPrint.Hyo.cs:85-128`、太さは `Report/TanniryoPrint.cs:20-24`。

| 線 | 太さ（1/100 インチ） | 引く所 |
|---|---|---|
| 太線 | 1.2（約0.30mm） | 表の外枠、列見出しの下、判定の最初の行（〔A〕）の上、逆算の最初の行（q）の上 |
| 細線 | 0.6（約0.15mm） | ブロックの境目、左3欄の区切り（表の上から下まで）、材料の列の区切り |
| 点線 | 0.4、破線パターン 2・2 | 同じブロックの中の行の区切り（バッチごとの行の間） |

- ブロックは同じ種類の行のまとまり。差・合否判定基準・合否判定の3行は1つのブロック（`Report/TanniryoLayout.cs:258-280`）。
- 結合したセルの中には縦線を引かない（`Report/TanniryoPrint.Hyo.cs:116-123`）。

#### 改ページと縮小

`Report/TanniryoLayout.cs:177-225`、`287-320`。

1. 表の行が紙面の残り（963）に入れば、行の高さ 13.5、本文 8pt のまま。4バッチ（69行）までは入る。
2. 入らなければ、行の高さと本文の文字を同じ倍率で縮める。下限 0.8 倍（5バッチ、84行まで）。
3. 0.8 倍でも入らなければ（6バッチ以上）、0.8 倍のままブロックの境目で次のページに送る。1つのブロックが1ページに入らないときだけ、ブロックの途中で送る。
4. 続きのページにもタイトル（「（つづき）」付き）、ヘッダー、列見出しを描く。
5. 計算式の説明は、表の最後のページの表の下に入ればそこに置く（3バッチまで）。入らなければ次のページの列見出しの位置から置く。説明だけのページにはタイトルとヘッダーを描き、表は描かない（`Report/TanniryoPrint.cs:160-172`）。

横の縮小は別に計算する。本文は、表の全セルの文字の幅を見積もり、一番広い文字が列の幅（左右の余白3ずつを除く）に入る倍率を出す。本文の文字は `8pt × min(縦の倍率, 横の倍率)`、下限 5pt（`Report/TanniryoLayout.cs:197`、`222`、`323-328`）。列見出しの文字は、見出しとビン記号の幅だけで同じ計算をする（下限なし。`Report/TanniryoLayout.cs:215`）。幅の見積りは「半角 0.5 文字、それ以外 1 文字」×ポイント÷72×100（`Report/TanniryoLayout.cs:395-408`）。描くときにさらに実測（`Graphics.MeasureString`）で、入らないセルだけ文字を小さくする（`Report/ChohyoHojo.cs:14-32`）。

### 1.6 計算ロジック

計算は `TanniryoCalc.Keisan`（`Report/TanniryoCalc.cs:325-389`）。DB を使わない純粋な関数で、入力は `TanniryoNyuryoku`、出力は `TanniryoKekka`（`Report/TanniryoModel.cs`）。

共通の決まりは次のとおり。

- すべて `decimal`。丸めは `Math.Round(値, 桁, MidpointRounding.AwayFromZero)`、つまり0から遠い方への四捨五入（`Common/Marume.cs:15-18`）。−0.5 は −1 になる。
- 途中の値（× 容積割増、表面水補正、× 練量、÷ 練量）は丸めずに次の計算に使う。丸めるのは「丸め」の行、設定値、〔A〕〔B〕、差、逆算した配合値だけ。
- データがない所は null（空欄）。0 と区別する。null を含む演算の結果は null（C# の持ち上げ演算子）。
- 列は15列。並びは セメント、混和材①②、水、細骨材①②③、細骨材計、粗骨材①②③、粗骨材計、混和剤①②③（位置 0〜14。細骨材計 7、粗骨材計 11）（`Report/TanniryoCalc.cs:26-32`、`49-57`）。
- 材料区分は 1 セメント、2 混和材、3 水、4 細骨材、5 粗骨材、6 混和剤。骨材は 4 と 5（`Common/ZairyoKbn.cs:8-51`）。

#### 列の割り付け

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-T01 | 配合 A の M_HAIGO_TANNI で TANNI_RYO があるビンが、細骨材ではビン4（S1）とビン6（S3） | 列を割り付ける | 細骨材① ＝ S1、細骨材② ＝ S3、細骨材③ は空き。区分の中は使うビンをビン番号の小さい順に①②③へ詰める | `Report/TanniryoCalc.cs:122-149` |
| R-T02 | 配合にないビンに、その伝票の動荷重の設定値か計量値がある | 列を割り付ける | 配合のビンを詰めた後ろに、そのビンをビン番号順に足す。表面水率だけの行は「値がある」としない | `Report/TanniryoCalc.cs:129-130`、`330-332`、`401-404` |
| R-T03 | 区分の列の数（セメント1、混和材2、水1、細骨材3、粗骨材3、混和剤3）を超えるビンがある | 列を割り付ける | そのビンは列に入れない（エラーにしない）。動荷重に値があれば警告「ビン n（区分）は区分の列（m列）に入りきらないため、帳票に出していません。」 | `Report/TanniryoCalc.cs:140-144`、`437-443` |
| R-T04 | 動荷重に値があるビンが M_BIN で未使用（SHIYO_FLG ≠ 1）、または M_BIN にない、または材料区分が 1〜6 以外 | 列を割り付ける | 列に入れず、計・〔A〕〔B〕・判定にも入れない。未使用とマスタなしは警告を残す（区分が不正なだけのビンには警告を出さない） | `Report/TanniryoCalc.cs:126-127`、`336`、`411-434` |
| R-T05 | 列の見出しを作る | | 「区分の名前 ＋ ①②③」。列が1つの区分（セメント、水）は丸数字なし。計の列は「細骨材計」「粗骨材計」 | `Report/TanniryoCalc.cs:66-81` |
| R-T06 | 計の列の桁を決める | | その区分の最初の使用中の列の KEIRYO_KETA。なければ 0 | `Report/TanniryoCalc.cs:468-474` |

#### バッチの値の取り出し

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-T07 | 伝票の動荷重 | バッチの一覧を作る | 列に入らないビンの行も含めた全行の BATCH_NO を小さい順に重なりなく並べる | `Report/TanniryoCalc.cs:337` |
| R-T08 | 同じバッチの行 | 練量と計量時刻を決める | 練量はそのバッチの行で最初に null でない NERI_RYO。計量時刻は最初に空でない KEIRYO_JIKOKU（ないバッチは空文字） | `Report/TanniryoCalc.cs:392-396`、`484` |
| R-T09 | 表面水率 | バッチの行に入れる | 骨材（区分4・5）の列だけ。水やセメントの行に HYOMENSUI_RITSU があっても使わない | `Report/TanniryoCalc.cs:339-340` |

#### 判定（〔A〕〔B〕・差・合否）

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-T10 | 列の全バッチの設定値（T_DOKAJU.SETTEI_CHI） | 設定計を出す | null でない値の合計。全バッチ null なら null。計量値計も同じ | `Report/TanniryoCalc.cs:496-505` |
| R-T11 | 製造量 SEIZO_RYO と容積割増 YOSEKI_WARIMASHI | 割る数を出す | 製造量 × 容積割増。どちらかが null か 0 以下なら null で、〔A〕〔B〕・差・判定は全列空欄 | `Report/TanniryoCalc.cs:508-519` |
| R-T12 | セメントの設定計 1151、製造量 3.75、容積割増 1.015、KETA 0 | 〔A〕を出す | 丸め（1151 ÷ 3.80625、0＋1 桁）＝ 302.4。〔B〕は計量値計で同じ式。桁は KETA＋1（`TANNI_KETA_TSUIKA`） | `Report/TanniryoCalc.cs:44`、`525-538` |
| R-T13 | 細骨材①②③の〔A〕が 343.1、304.0、221.2 | 細骨材計の〔A〕を出す | 丸めた後の各列の合計 868.3。粗骨材計も同じ。値が1つもなければ null | `Report/TanniryoCalc.cs:535-536`、`541-548` |
| R-T14 | 差を出す列 | | セメント、混和材①②、水、混和剤①②③の各列と、細骨材計・粗骨材計。細骨材・粗骨材の個別の列は差を出さない | `Report/TanniryoCalc.cs:551-559` |
| R-T15 | 水の〔A〕136.72、〔B〕135.44、差の桁 0 | 差を出す | 丸め（（B − A）÷ A × 100、差の桁）＝ 丸め（−0.936…）＝ −1。**丸めた後の A と B** を使う。A が null か 0、B が null なら差を出さない。−0 は 0 にする | `Report/TanniryoCalc.cs:565-580`、`611-614` |
| R-T16 | 水の差 −1、水の基準 1 | 合否を判定する | −基準 ≦ 差 ≦ ＋基準 なら合格。境界は合格なので −1 は合格。判定は丸めた後の差でする。差 −1.5 は丸めで −2 になり不合格、−0.5 は −1 になり合格（基準 1 のとき） | `Report/TanniryoCalc.cs:581-585` |
| R-T17 | 基準 | 基準を決める | M_SETTEI.HANTEI_KIJUN_{材料区分}。キーがないか数値でなければ 0（差がちょうど 0 のときだけ合格） | `Common/Settei.cs:94-98`、`114-122` |
| R-T18 | 細骨材計の〔A〕868.3、〔B〕862.7、基準 3、差の桁 0 | 差と合否を出す | 差 ＝ 丸め（−0.645）＝ −1、合格。結合したセルに「-1%」「±3%」「合格」 | 同上 |

- 帳票の「k 設定値」の行は順算で出した値で、〔A〕は DB の SETTEI_CHI から出す。2つが違っても警告は出さない。サンプルの伝票 001-01-01 のバッチ1は全ビンで一致した（S1 698、水 273.1 など）。

#### 順算（出荷指示配合値から設定値へ）

`Report/TanniryoCalc.Junsan.cs:65-135`。計算する列は使用中で計でない列だけ（`Report/TanniryoCalc.Junsan.cs:33-36`）。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-T19 | ビンに T_YOTEI_SHIJI.SHIJI_RYO がない（行がないか NULL） | 出荷指示配合値（d）を決める | 配合計画値（M_HAIGO_TANNI.TANNI_RYO）を使う | `Report/TanniryoCalc.cs:258-268`、`593-608` |
| R-T20 | セメントの d 302、容積割増 1.015、KETA 0 | e と f を出す | e ＝ 302 × 1.015 ＝ 306.53、f ＝ 丸め（306.53、0）＝ 307 | `Report/TanniryoCalc.Junsan.cs:70-77` |
| R-T21 | 細骨材①（S1）の f 340、表面水率 2.6 | 骨材の h と i を出す | i ＝ 340 ×（1 ＋ 2.6 ÷ 100）＝ 348.84、h ＝ i − f ＝ 8.84。表面水率が null の骨材は 0% とする | `Report/TanniryoCalc.Junsan.cs:41-44`、`114-126` |
| R-T22 | 水の f 175.6、骨材5列の表面水（f × 表面水率 ÷ 100）の合計 39.064 | 水の h と i を出す | i ＝ 175.6 − 39.064 ＝ 136.536、h ＝ −39.064。水の列がなければ表面水の合計はどこにも引かれない | `Report/TanniryoCalc.Junsan.cs:127-133` |
| R-T23 | セメント・混和材・混和剤の列 | h と i を出す | 空欄。j は f から出す | `Report/TanniryoCalc.Junsan.cs:92` |
| R-T24 | S1 の i 348.84、練量 2.00 | j と k を出す | j ＝ 348.84 × 2.00 ＝ 697.68、k ＝ 丸め（697.68、0）＝ 698。水は j ＝ 273.072、k ＝ 273.1（KETA 1） | `Report/TanniryoCalc.Junsan.cs:92-97` |
| R-T25 | セメントの k 614、練量 2.00、容積割増 1.015 | m を出す | m ＝ 614 ÷ 2.00 ÷ 1.015 ＝ 302.463…。値は丸めずに持ち、表示で KETA＋1 桁に丸めて「302.5」 | `Report/TanniryoCalc.Junsan.cs:98`、`Report/TanniryoCalc.Inji.cs:186` |
| R-T26 | 練量が null か 0 以下のバッチ | j、k、m を出す | そのバッチの j、k、m は空欄（e〜i は出る） | `Report/TanniryoCalc.Junsan.cs:47-50`、`92-95` |
| R-T27 | 容積割増が null か 0 以下 | 順算をする | e 以降の順算はすべて空欄 | `Report/TanniryoCalc.cs:352`、`Report/TanniryoCalc.Junsan.cs:72` |

#### 逆算（計量値から配合値へ）

`Report/TanniryoCalc.Junsan.cs:149-232`。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-T28 | S1 のバッチ1の計量値 693、練量 2.00、表面水率 2.6 | q、r、s を出す | q ＝ 693 ÷ 2.00 ＝ 346.5、s ＝ 346.5 ÷ 1.026 ＝ 337.7193…、r ＝ s − q ＝ −8.7807…。表面水率が null の骨材は 0% | `Report/TanniryoCalc.Junsan.cs:161-167`、`193-205` |
| R-T29 | 骨材から除いた表面水（q − s）の合計 | 水の s を出す | 水の s ＝ 水の q ＋ 除いた表面水の合計（r はプラス） | `Report/TanniryoCalc.Junsan.cs:206-212` |
| R-T30 | S1 のバッチ1の s 337.7193…、容積割増 1.015、KETA 0 | t、u、v を出す | t ＝ 丸め（s、0）＝ 338、u ＝ 338 ÷ 1.015 ＝ 333.0049…、v ＝ 丸め（u、0）＝ 333。s がない列（セメントなど）は q を丸める | `Report/TanniryoCalc.Junsan.cs:173-178` |
| R-T31 | S1 の v がバッチ1 333（練量 2.00）、バッチ2 334（練量 1.75） | w を出す | w ＝ 丸め（（333 × 2.00 ＋ 334 × 1.75）÷（2.00 ＋ 1.75）、0）＝ 丸め（333.4666…）＝ 333。v と練量の両方があるバッチだけで計算する | `Report/TanniryoCalc.Junsan.cs:219-232` |
| R-T32 | 練量が null か 0 以下のバッチ | 逆算をする | そのバッチの q 以降は空欄。w の平均からも外れる | `Report/TanniryoCalc.Junsan.cs:161`、`224` |
| R-T33 | 容積割増が null か 0 以下 | 逆算をする | q〜t は出る。u、v、w は空欄 | `Report/TanniryoCalc.Junsan.cs:176-177` |

- 〔A〕〔B〕は製造量で割るのに対し、w は練量の合計で重み付けする。練量の合計と製造量が違う伝票では、2つの基準が食い違う。サンプルの伝票は 2.00 ＋ 1.75 ＝ 3.75 ＝ 製造量で一致していた。帳票のコードは一致を確かめていない。

#### 表示の書式

`Report/TanniryoCalc.Inji.cs:75-129`。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-T34 | 数値と桁 | 文字にする | 四捨五入（0から遠い方）してから固定小数（`F{桁}`）。桁区切りなし。−0 は 0 | `Report/TanniryoCalc.Inji.cs:75-82` |
| R-T35 | 差 0.6、差の桁 1 | 文字にする | 「+0.6%」。0 は「0%」、負は「-1%」 | `Report/TanniryoCalc.Inji.cs:87-95` |
| R-T36 | 基準 2.50 | 文字にする | 「±2.5%」（末尾の 0 を付けない） | `Report/TanniryoCalc.Inji.cs:100-107`、`122-129` |
| R-T37 | 合否 true、false、null | 文字にする | 「合格」「不合格」、空欄 | `Report/TanniryoCalc.Inji.cs:112-119` |
| R-T38 | 表面水率 | 表示する | 小数1桁で表示する。計算には DB の値をそのまま使う | `Report/TanniryoCalc.cs:35`、`Report/TanniryoCalc.Inji.cs:181` |

計算式の説明（表の下に出す22行。`Report/TanniryoCalc.Inji.cs:23-47`）は設計書 7 章の表と同じ文。

### 1.7 読み込む DB テーブルと列

数値の列はすべて TEXT で持つ（`Common/DbInit.cs:45-148`）。読むときは `decimal.Parse`（NumberStyles.Number と指数を許す。空文字は null）（`Common/DbAccess.cs:211-224`）。

| テーブル | 列 | 使い方 | 根拠 |
|---|---|---|---|
| T_JISSEKI | SHUKKA_BI、SHUKKA_NO、EDABAN、RUIKEI_DAISU | 抽出とキー。初期表示で MIN、MAX(SHUKKA_BI) | `Report/TanniryoCalc.cs:165-171`、`Report/FrmTanniryoJoken.cs:70` |
| T_JISSEKI | KEIYAKU_CD、HAIGO_NO、SHA_BAN、SEIZO_RYO、HATSU_JIKOKU | ヘッダーと割る数 | `Report/TanniryoCalc.cs:226-251` |
| M_KEIYAKU | SEKOSHA_MEI、GENBA_MEI | ヘッダー（LEFT JOIN。ないと空欄） | 同上 |
| M_HAIGO | YOBIKATA、YOSEKI_WARIMASHI | ヘッダー、割る数、順算・逆算 | 同上 |
| T_YOTEI_SHIJI | BIN_NO、SHIJI_RYO（予定のキー、SHIJI_RYO IS NOT NULL） | 出荷指示配合値 | `Report/TanniryoCalc.cs:258-268` |
| M_BIN | BIN_NO、ZAIRYO_KBN、KEIRYO_KETA、SHIYO_FLG、BIN_KIGO（ZAIRYO_MEI は読むが帳票には使わない） | 列の割り付け、桁、列見出し | `Report/TanniryoCalc.cs:270-283` |
| M_HAIGO_TANNI | BIN_NO、TANNI_RYO（HAIGO_NO で絞る） | 配合計画値、配合で使うビン | `Report/TanniryoCalc.cs:285-295` |
| T_DOKAJU | BATCH_NO、BIN_NO、NERI_RYO、SETTEI_CHI、KEIRYO_CHI、HYOMENSUI_RITSU、KEIRYO_JIKOKU（伝票のキー） | バッチの行、〔A〕〔B〕、逆算 | `Report/TanniryoCalc.cs:297-313` |
| M_SETTEI | HANTEI_KIJUN_1〜6、GOSA_INJI_KETA（読み書き）、KAISHA_MEI（読み） | 基準、差の桁、会社名 | `Common/Settei.cs:11-20`、`82-98` |

読まない列は T_DOKAJU.RUIKEI_BATCH_NO、T_JISSEKI.TOJITSU_RUIKEI_DAISU、M_HAIGO_TANNI.HAIGO_RYO と KONGO_HIRITSU、T_YOTEI の全列。

---

## 2. レディーミクストコンクリート納入書

### 2.1 画面の流れ

1. 出荷実績画面の一覧で伝票を1行選び、「納入書」を押す。選んでいなければ「納入書を出す伝票を一覧から選んでください。」を出す（`Shukka/FrmJisseki.cs:150-161`）。
2. プレビュー画面 `FrmNonyushoPreview` を開く。開くときにデータを組み立てる。失敗したらメッセージを出して閉じる（`Report/FrmNonyushoPreview.cs:56-70`）。
3. 部品は拡大率（単位量と同じ6択）、「印刷」、「PDF出力」、「閉じる」。ページ送りはない（1ページだけ）（`Report/FrmNonyushoPreview.Designer.cs:71-109`）。
4. 「印刷」は PrintDialog を出して印刷する（`Report/FrmNonyushoPreview.cs:109-134`）。
5. 「PDF出力」は SaveFileDialog で保存先を選び、Windows の「Microsoft Print to PDF」プリンターでファイルに印刷して、できた PDF を既定のアプリで開く（`Report/FrmNonyushoPreview.cs:136-194`）。

#### PDF 出力の決まり

`Report/NonyushoPrint.cs:71-270`。

- 初期ファイル名は `納入書_{出荷日}_{出荷No-枝番}_{伝票No}.pdf`。例 `納入書_2026-12-01_001-01_2.pdf`（`Report/NonyushoPrint.cs:71-75`）。
- 保存先のファイル名の拡張子が `.pdf`（大文字小文字を区別しない）でなければ、何も消さず何も出力しない。ファイル名に使えない文字を含む名前（代替データストリームなど）も認めない（`Report/NonyushoPrint.cs:81-94`、`134-138`）。
- 「Microsoft Print to PDF」がない PC では、有効にする方法を書いたメッセージを出す（`Report/NonyushoPrint.cs:139-144`）。
- 保存先と同じフォルダの一時ファイル `~nonyusho_{GUID}.pdf` に出力し、できてから保存先に上書きで移す。失敗しても古い PDF が残る（`Report/NonyushoPrint.cs:146-174`）。
- できたかどうかは、200ms ごとに排他で開けて 0 バイトより大きいかで見る。上限 10 秒（`Report/NonyushoPrint.cs:32-33`、`233-270`）。

### 2.2 紙面のレイアウト

A5 横 827 × 583（1/100 インチ）。紙が A5 横より大きいときは左上の A5 横の範囲に描く（`Report/NonyushoLayout.cs:42-44`、`155`）。印刷ダイアログでプリンターを変えても A5 横に戻す。プリンターに A5 がなければ既定の用紙（`Report/NonyushoPrint.cs:276-281`）。余白は左右 35、上下 30（`Report/NonyushoLayout.cs:46-48`）。紙面の中は x 35〜792（幅757）、y 30〜553。

文字は MS Gothic。タイトル 14pt、宛先 12pt、項目名 8pt、小見出し（呼び方・配合表の列見出し）7pt、値 9pt。入らない文字は 5pt まで縮める（`Report/NonyushoLayout.cs:56-62`、`210-220`）。枠の罫線は 0.7、表の外枠と右上の枠は太線 1.6（`Report/NonyushoPrint.cs:27-29`、`324-325`）。

座標は `Report/NonyushoLayout.cs:152-207` の定数から計算した値。

| 要素 | x | y | 内容・寄せ |
|---|---|---|---|
| タイトル | 35〜792 | 30〜66 | 「レディーミクストコンクリート納入書」中央、枠なし |
| 宛先 | 35〜512 | 70〜114 | 施工者名 ＋「 殿」、左寄せ、枠なし。下端 y 114 に下線 |
| 右上の枠（太線） | 532〜792 | 70〜114 | 2行（22ずつ）。項目名の幅90、値170。「No.」伝票No、「納入年月日」 |
| 製造会社名・工場名 | 35〜155 ／ 155〜792 | 122〜150 | 会社名と工場名を全角空白でつなぐ。片方が空なら片方だけ |
| 納入場所 | 35〜155 ／ 155〜792 | 150〜178 | 現場名 |
| 運搬車番号・納入時刻 | 35〜155、155〜305、305〜395、395〜425、425〜515、515〜545、545〜792 | 178〜206 | 「運搬車番号」、車番、「納入時刻」、「発」、発時刻（中央）、「着」、着の値（空欄。中央） |
| 納入容積・累計 | 35〜155、155〜305、305〜395、395〜792 | 206〜234 | 「納入容積」、製造量 ＋「 m³」、「累計」、累計 ＋「 m³」 |
| 呼び方 | 項目名 35〜155。値の5列 155〜305、305〜405、405〜505、505〜642、642〜792 | 234〜284（見出し22 ＋ 値28） | 見出し「コンクリートの種類による記号」「呼び強度」「スランプ(cm)」「粗骨材の最大寸法(mm)」「セメントの種類による記号」。値は中央 |
| 配合表(kg/m³) | 項目名 35〜155。13列は幅 49 ずつ | 284〜334（見出し22 ＋ 値28） | 見出しは配合表の列の名前。値は右寄せ |
| 比の行 | 4組。1組の幅 189.25（項目名120 ＋ 値69.25） | 334〜362 | 「水セメント比(%)」「水結合材比(%)」「細骨材率(%)」「スラッジ固形分率(%)」。値は右寄せ |
| 備考 | 35〜155 ／ 155〜792 | 362〜402 | 2行（20ずつ）。左寄せ |
| 表の外枠（太線） | 35〜792 | 122〜402 | |
| 荷受職員認印 | 572〜682 | 412〜480（見出し18 ＋ 印50） | 見出しは中央。印の欄は空 |
| 出荷係 | 682〜792 | 412〜480 | 同上 |

単位の表記は上付きの「m³」（U+00B3）。単位量計量印字記録の「m3」とは違う。

### 2.3 計算と組み立て

`NonyushoData.Kumitate`（`Report/NonyushoData.cs:196-229`）。DB を使わない。

| ID | Given | When | Then | 根拠 |
|---|---|---|---|---|
| R-N01 | 配合の M_HAIGO_TANNI | 配合表の列を割り付ける | 単位量計量印字記録と同じ `GetBinRetsu` で、TANNI_RYO があるビンだけを詰める。動荷重は使わない。計の列（7、11）は出さない | `Report/NonyushoData.cs:71`、`285-305` |
| R-N02 | 配合表の列 | 値を文字にする | 配合計画値（TANNI_RYO）を、そのビンの KEIRYO_KETA で表示する。出荷指示配合値（T_YOTEI_SHIJI）は使わない。ビンのない列は見出しだけで値は空 | `Report/NonyushoData.cs:311-324` |
| R-N03 | 同じ予定（出荷日・出荷No・枝番）の伝票 | 累計を出す | 発時刻の文字コード順、同じ時刻は累計台数の小さい順に並べ、先頭からこの伝票までの製造量を足す。製造量 null は 0 として足す。この伝票が見つからなければ null（空欄）。小数2桁 | `Report/NonyushoData.cs:175-187`、`235-248` |
| R-N04 | 配合計画値の水 172.0、セメント 302 | 水セメント比を出す | 丸め（172.0 ÷ 302 × 100、1）＝ 57.0。水が null、セメントが null か 0 なら空欄 | `Report/NonyushoData.cs:253-260` |
| R-N05 | 混和材①②の配合計画値 | 水結合材比を出す | 水 ÷（セメント ＋ 混和材①② の合計）× 100 を小数1桁に丸める。混和材の合計が 0（すべて空欄を含む）、水が null、割る数が 0 なら空欄。セメント null は 0 として足す | `Report/NonyushoData.cs:222-224`、`266-280` |
| R-N06 | 呼び方「普通 21-15-20 N」 | 呼び方の記号を出す | 空白（半角、全角、タブ）で分けた最初の語「普通」をコンクリートの種類による記号に、語が3つ以上なら最後の語「N」をセメントの種類による記号にする。語が2つ以下ならセメントの記号は空欄 | `Report/NonyushoData.cs:66`、`73`、`200`、`215`、`219` |
| R-N07 | M_HAIGO の YOBI_KYODO、SLUMP、SAIDAI_SUNPO | 呼び強度、スランプ、粗骨材の最大寸法を出す | 列の整数をそのまま出す。呼び方の文字列からは取らない。M_HAIGO.CEMENT_SHURUI は使わない | `Report/NonyushoData.cs:160-162`、`216-218` |
| R-N08 | 施工者名 | 宛先を作る | 施工者名 ＋ 半角空白 ＋「殿」。施工者名が空でも「 殿」が出る | `Report/NonyushoData.cs:51`、`206` |
| R-N09 | 出荷日 2026-12-01 | 納入年月日を作る | 「2026年12月1日」。日付でなければそのまま | `Report/NonyushoData.cs:327-334` |
| R-N10 | 製造量 4.25 | 納入容積を作る | 「4.25 m³」。null なら空欄（単位も付けない） | `Report/NonyushoData.cs:57`、`213`、`Report/NonyushoLayout.cs:384-387` |
| R-N11 | 備考 | 作る | 1行目は固定文「配合の種別: 標準配合」、2行目は M_HAIGO.BIKO | `Report/NonyushoData.cs:54`、`227` |
| R-N12 | 細骨材率、スラッジ固形分率、着時刻 | 作る | 細骨材率は M_HAIGO.SAIKOTSUZAI_RITSU を小数1桁で。スラッジ固形分率と着時刻は常に空欄 | `Report/NonyushoData.cs:212`、`225-226` |
| R-N13 | No. | 作る | 伝票No（累計台数の数字。例 2）。出荷No-枝番は紙面に出ない | `Report/NonyushoData.cs:151`、`204` |

### 2.4 読み込む DB テーブルと列

| テーブル | 列 | 使い方 | 根拠 |
|---|---|---|---|
| T_JISSEKI | SHUKKA_BI、SHA_BAN、HATSU_JIKOKU、SEIZO_RYO、HAIGO_NO、KEIYAKU_CD（伝票のキー） | 本体 | `Report/NonyushoData.cs:135-142` |
| T_JISSEKI | RUIKEI_DAISU、HATSU_JIKOKU、SEIZO_RYO（予定のキー） | 累計 | `Report/NonyushoData.cs:175-187` |
| M_KEIYAKU | SEKOSHA_MEI、GENBA_MEI | 宛先、納入場所 | `Report/NonyushoData.cs:135-142` |
| M_HAIGO | YOBIKATA、YOBI_KYODO、SLUMP、SAIDAI_SUNPO、SAIKOTSUZAI_RITSU、BIKO | 呼び方、細骨材率、備考 | 同上 |
| M_BIN | BIN_NO、ZAIRYO_KBN、KEIRYO_KETA、SHIYO_FLG（BIN_KIGO、ZAIRYO_MEI は読むが使わない） | 列の割り付けと桁 | `Report/NonyushoData.cs:165` |
| M_HAIGO_TANNI | BIN_NO、TANNI_RYO | 配合表 | `Report/NonyushoData.cs:166` |
| M_SETTEI | KAISHA_MEI、KOJO_MEI | 製造会社名・工場名 | `Report/NonyushoData.cs:167-168` |

T_DOKAJU、T_YOTEI_SHIJI、M_HAIGO.YOSEKI_WARIMASHI、M_HAIGO.CEMENT_SHURUI は読まない。

---

## 3. 2つの帳票に共通する描画の決まり

- 文字は1行で書き、折り返さない。縦は中央。幅に入らなければ、実測の幅との比で文字を小さくする（下限は呼ぶ側が決める。単位量の本文 5pt、列見出し 0pt、納入書 5pt）（`Report/ChohyoHojo.cs:14-48`）。
- 幅は `Graphics.MeasureString` と `StringFormat.GenericTypographic`（余白なし）で測る。プレビューと印刷で使う Graphics が違うので、幅の実測はプリンターによって変わりうる（推測）。
- プリンターに印刷するときは、原点を印刷できる範囲の左上から紙の左上へ戻す（`HardMarginX`、`HardMarginY` だけ平行移動）。プレビューでは何もしない（`Report/ChohyoHojo.cs:73-79`）。
- 単位量計量印字記録は、ページ数を A4 縦（827 × 1169）で先に計算してから、描くときは実際の `PageBounds` でレイアウトを計算し直す（`Report/TanniryoPrint.cs:61-63`、`157`）。A4 がないプリンターで別の用紙になると、先に数えたページ数と描いた内容が合わない可能性がある（推測。動かしていない）。

---

## 4. Web 化（HTML、PDF 出力）で注意すること

### 4.1 計算の再現

1. 計算は `TanniryoCalc.Keisan` と `NonyushoData.Kumitate` のとおり、DB を読む部分と分けた純粋な関数として移す。Given/When/Then の R-T、R-N の行をそのままテストの例にできる。サンプル DB の伝票 001-01-01 は、順算の設定値が DB の SETTEI_CHI と一致するので、移した後の照合データに使える。
2. 数値は10進の固定小数で計算する。JavaScript の `Number`（2進の浮動小数）では 306.53 のような値が正しく表せない。サーバー側の decimal 型か、10進演算のライブラリを使う。
3. 丸めは「0から遠い方への四捨五入」に合わせる。.NET の `Math.Round` の既定、Python の `round`、Java の `HALF_EVEN` は偶数への丸めで結果が違う。負の値（差）で −0.5 が −1 になることが合否に効く（R-T16）。
4. 途中の値は丸めずに持つ。.NET の decimal は有効28〜29桁で割り算をする。Java の BigDecimal などで割り算の桁を決めるときは、表示の小数4桁と丸めの境目で差が出ないだけの桁を取る。
5. −0 を「0」にする処理（R-T15、R-T34）を移す。
6. DB の数値は TEXT で、`"3.30"` のように末尾の0を持つ。数値型に移しても、表示の桁は KEIRYO_KETA で決まるので帳票は変わらない。旧 DB は指数表記と桁区切りも読める（`Common/DbAccess.cs:221`）。移行で読めない値があれば、旧システムではプレビューが例外で開かない。

### 4.2 帳票の値がいつの DB の状態で決まるか

- どちらの帳票も、印刷のたびに今のマスタと実績から作り直す。保存した控えはない。M_BIN の桁と使用、M_HAIGO_TANNI、M_HAIGO の容積割増と呼び方、M_SETTEI の基準と会社名、M_KEIYAKU の名前を後で変えると、過去の伝票を刷り直したときの内容が変わる。
- 納入書の累計は、同じ予定に後から伝票を足したり、発時刻を直したりすると変わる（R-N03）。
- Web では、発行した帳票をそのまま残す（PDF か入力値の控え）のか、毎回作り直すのかを決める必要がある。品質記録として「印刷したときの内容」を残すべきかは業務の判断（不明点 5.1）。

### 4.3 出力条件画面の副作用

- 「プレビュー」を押すと、合否判定基準と差の桁を M_SETTEI に保存する。全利用者で共有の設定。Web で複数の人が同時に使うと、ある人の試しのプレビューが別の人の判定を変える。Web では「条件として渡す値」と「既定値として保存する値」を分けるのがよい（推測による提案）。
- 7件の保存は別々の UPSERT で、途中で失敗すると一部だけ変わる（`Report/FrmTanniryoJoken.cs:179-186`）。

### 4.4 レイアウトと印刷の再現性

1. 単位の換算。1/100 インチ ＝ 0.254mm、1pt ＝ 1/72 インチ。CSS では `@page { size: A4 portrait; margin: 0 }` と `@page { size: A5 landscape; margin: 0 }` にして、余白は紙面の中で持つと座標を写しやすい。例として単位量の余白は 10.16mm × 8.89mm、納入書は 8.89mm × 7.62mm。
2. 改ページはブラウザの CSS 改ページに任せない。ブラウザによって行の切れ方が変わる。旧システムの決まり（71行まで標準、0.8 倍まで縮める、ブロックの境目で送る、計算式の説明の置き場所）を、ページを組む処理で先に計算する。
3. 文字を縮めてセルに入れる処理（shrink to fit）は HTML にない。文字の幅を測って `font-size` を決める処理を書くか、座標で描く PDF ライブラリを使う。下限 5pt を守る。
4. フォント。旧システムは MS Gothic だけを使い、幅の見積りも「半角は全角の半分」の等幅を前提にしている。Linux のサーバーで PDF を作るなら、ライセンス上 MS Gothic は使えない可能性が高い（推測）。代わりの等幅ゴシック（IPA ゴシックなど）は字幅が違うので、縮小の結果と改ページを確かめ直す。納入書の「m³」と単位量の丸数字（①②③）、「〔〕」「±」の字形がそのフォントにあることも確かめる。
5. ブラウザから印刷すると、ブラウザのヘッダー、フッター、余白、縮小印刷が入り、紙面がずれる。紙面を合わせたいなら、サーバーで作った PDF を配るのが確実。
6. 旧システムはプリンターの印刷できない範囲（ハードマージン）を引いて原点を合わせている。PDF にすると、この補正はいらない。実機プリンターで旧帳票と重ねて比べる確認が要る。
7. 線の太さ（単位量 1.2、0.6、0.4、納入書 1.6、0.7。1/100 インチ）と点線（2・2）を mm か pt に直して指定する。
8. 結合セル（骨材の〔A〕〔B〕、差、基準、合否）の中には縦線を引かない。HTML の表なら `colspan`、座標描画なら線を引く範囲を分ける。
9. 「不合格」は太字と枠で白黒でも目立たせている。色だけで表すと白黒印刷で消える。

### 4.5 画面と出力の形

- 単位量計量印字記録の出荷日の初期値は「全実績の最小日〜最大日」なので、何も変えずに押すと全伝票を計算する。旧システムはプレビューを開く前に全伝票を計算する（`Report/FrmTanniryoPreview.cs:70`）。Web では初期値を狭くするか、ページごとに計算して出す。
- 帳票に出さないビンの警告は、紙面に出ずメッセージボックスで1回だけ出る。Web では画面の上に一覧で出す。PDF だけを配ると警告が伝わらない。
- 納入書は1伝票ずつしか出せない。Web で複数伝票をまとめて出すかは要件次第（不明点）。
- 納入書の PDF は「Microsoft Print to PDF」に依存している。Web ではサーバーで PDF を作るので、プリンターの有無の確認と一時ファイルの待ち合わせはいらなくなる。初期ファイル名の決まり（`納入書_{出荷日}_{出荷No-枝番}_{伝票No}.pdf`）と、拡張子 `.pdf` 以外を出さない決まりは残す。
- ページ番号「P. n」は出力した全伝票を通した番号。伝票の中での「n / m」ではない。

---

## 5. 不明点と確認したいこと

### 5.1 業務の判断が要るもの

1. 納入書の配合表は配合計画値で、出荷指示配合値（T_YOTEI_SHIJI）がある予定でも計画値を出す。備考は常に「配合の種別: 標準配合」。指示値で練った車の納入書として正しいか（R-N02、R-N11）。
2. 納入書のセメントの種類による記号は、呼び方の最後の語から取り、M_HAIGO.CEMENT_SHURUI を使わない。呼び強度・スランプ・最大寸法は列から取り、呼び方の文字列と合っているかは確かめない。どちらを正とするか（R-N06、R-N07）。
3. スラッジ固形分率は常に空欄。将来入れる予定があるか。
4. 合否判定基準が M_SETTEI にないと 0 になり、差がちょうど 0 のときだけ合格になる。既定値を持つべきか（R-T17）。
5. 帳票の「k 設定値」（順算）と〔A〕の元の DB の設定値が違っても警告しない。Web でも同じでよいか。
6. 〔A〕〔B〕は製造量で割り、逆算の w は練量の合計で重み付けする。練量の合計と製造量が違う伝票を許すか（1.6 の逆算の注記）。
7. 水の列がない配合では、骨材の表面水の補正量がどこにも反映されず、警告もない（R-T22、R-T29）。そうした配合が実際にあるか。
8. 同じ区分の骨材で KEIRYO_KETA が違うビンがあると、計の列の桁は最初のビンの桁になる（R-T06）。そうしたマスタが実際にあるか。
9. 発行した帳票の内容を残す必要があるか（4.2）。
10. 納入書の「着」時刻と認印は手書き前提。Web で入力や電子印を扱うか。

### 5.2 コードから決めきれなかったもの

1. ヘッダーの4行目の左（0〜0.25）は空いている。設計書には「前の版の累計台数は伝票No と同じになるのでなくした」とある。Web で何か入れるか。
2. 出荷No の範囲は文字の先頭の比較なので、累計台数が100以上（3桁）になると「001-01-100」が「001-01-99」より前に並ぶ。累計台数が100を超える運用があるか（推測ではありえにくい）。
3. 参考資料の画像はすべて前の版のもの。今の A4 縦の紙面の実物を、旧システムを動かして画像に残してから比べる必要がある（このドキュメントは画像なしでコードから書いた）。
4. `publish/LegacyShukka.exe` が今のソースと同じ版かは確かめていない。数値の照合は `publish/shukka.db` の値をこのドキュメントの式で計算して行った。
