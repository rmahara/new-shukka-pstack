# 出荷領域 現行仕様調査（legacy-shukka）

- 日付: 2026-12-09
- 対象: `legacy-shukka/src/LegacyShukka`（C# WinForms + SQLite）の出荷領域
  - `Shukka/` 配下すべて（FrmYotei 出荷予定、FrmJisseki 出荷実績、FrmDokaju 動荷重）
  - `Common/` のうち出荷画面が使う部分（ShukkaKey, ZairyoKbn, Marume, NyuryokuCheck, Settei, GamenUtil, DbAccess, DbHojo, CodeComboRendo, ComboList, GamenFont, DbInit のテーブル定義）
- 方法: ソースを読んだだけで、アプリは動かしていない
- 凡例
  - 根拠の `path:line` は `src/LegacyShukka/` からの相対パス
  - コードから言い切れないことは「推測」と書く
  - 「コードに制約なし」は、該当するチェックがコードに見当たらないという意味

---

## 0. 全体像

### 0.1 画面とデータの親子関係

```
M_KEIYAKU（契約）  M_HAIGO（配合）            M_BIN（計量ビン）
      │                 │                          │
      └──── T_YOTEI 出荷予定（FrmYotei）            │
              │  キー: 出荷日＋出荷No＋枝番         │
              ├── T_YOTEI_SHIJI 出荷指示配合値（画面なし。§4.5）
              └── T_JISSEKI 出荷実績＝伝票（FrmJisseki）
                    │  キー: 予定のキー＋累計台数
                    └── T_DOKAJU 動荷重（FrmDokaju）─┘
                          キー: 伝票のキー＋バッチ数＋ビン番号
```

- 3 画面ともメニューから開くモーダル画面（`FrmMenu.cs:39-52`、`FrmMenu.cs:69-80`）。
- 業務の流れは「予定を登録 → 予定から伝票（実績）を登録 → 伝票にバッチ（動荷重）を登録」。子がある親は削除できない（R-Y07、R-J11）。
- 状態を表す列（ステータス）はない。予定や伝票の状態は子があるかどうかで決まる（§2.6）。

### 0.2 キーと番号の体系

| 名前 | 列 | 範囲・桁 | 振り方 | 画面での表記 | 根拠 |
|---|---|---|---|---|---|
| 出荷日 | SHUKKA_BI | TEXT `yyyy-MM-dd` | 入力 | `2026-12-01` | `Common/ShukkaKey.cs:11` |
| 出荷No | SHUKKA_NO | 1～999（3桁） | 出荷日ごと・契約ごとに自動 | `001` | `Common/ShukkaKey.cs:17` |
| 枝番 | EDABAN | 1～99（2桁） | 同じ出荷日・同じ契約で配合が違う予定に自動 | `01` | `Common/ShukkaKey.cs:20` |
| 予定番号 | (表示用) | — | 出荷No-枝番 | `001-01` | `Common/ShukkaKey.cs:29-32` |
| 累計台数＝伝票No | RUIKEI_DAISU | 1～（上限なし） | その予定の最大＋1 | `2`（数字だけ） | `Common/ShukkaKey.cs:93-94` |
| 当日伝票累計台数 | TOJITSU_RUIKEI_DAISU | 1～（上限なし） | その出荷日の最大＋1 | `5` | `Common/DbInit.cs:110` |
| バッチ数 | BATCH_NO | 1～99 | その伝票の最大＋1（変更可） | `1` | `Shukka/FrmDokaju.cs:19-20` |
| 当日累計バッチ数 | RUIKEI_BATCH_NO | 1～999 | その出荷日の最大＋1（変更可） | `12` | `Shukka/FrmDokaju.cs:16-17` |

- 伝票のキー文字列 `001-01-02`（出荷No-枝番-累計台数）はコンボの値と行の検索に使う。画面に伝票No としては出さない（`Common/ShukkaKey.cs:73-77`、`Common/ShukkaKey.cs:90-91`）。
- メッセージでの伝票の呼び方は `出荷No 001-01 の伝票No 2`（`Common/ShukkaKey.cs:96-97`、SQL 版は `Common/ShukkaKey.cs:140-143`）。
- キー文字列の解析は、ハイフンで区切った数字の個数が合い、どれも 1 以上の半角数字であることを求める。合わなければ null（`Common/ShukkaKey.cs:152-169`）。

---

## 1. 画面

3 画面に共通すること。
- 上に一覧、下（動荷重は右）に入力欄。一覧で行を選ぶと入力欄に出て直せる。「新規」で入力欄が空になる。
- 一覧は読み取り専用、1 行選択、行全体選択（例: `Shukka/FrmYotei.Designer.cs:289-300`）。
- 登録の前に「よろしいですか？」の確認が出て、終わると「登録しました」と知らせる。削除の確認は「いいえ」が既定のボタン（`Common/GamenUtil.cs:42-47`）。
- 入力エラーは 1 件目だけをメッセージで出し、その欄にフォーカスを移してテキストを全選択する（`Common/GamenUtil.cs:18-30`）。
- フォントはデザイナーの 9pt を起動時に 14pt に広げる。会議室のスクリーン向け（`Common/GamenFont.cs:14-15`、`Common/GamenFont.cs:38-64`）。

### 1.1 出荷予定（FrmYotei）

**目的**: 出荷日ごとに、どの契約（現場）へどの配合を何 m³ 出すかの予定を登録する。キー（出荷No・枝番）は登録のときに自動で振る（`Shukka/FrmYotei.cs:7-13`）。

**操作フロー**

1. 開く。「表示する出荷日」のプルダウンには予定がある出荷日が新しい順に並ぶ。今日の予定があれば今日、なければ一番新しい日を選び、その日の一覧を出す。入力欄は新規の状態（`Shukka/FrmYotei.cs:178-185`、`Shukka/FrmYotei.cs:228-232`、`Shukka/FrmYotei.cs:413-416`）。
2. 表示日を選び直すと、その日の一覧を出して新規の状態に戻す（`Shukka/FrmYotei.cs:95-105`、`Shukka/FrmYotei.cs:207-212`）。
3. 新規: 出荷日・契約・配合・予定数量・開始時刻・備考を入れて「登録」→ 確認 → 追加。採番した番号は登録後のメッセージで知らせる（`Shukka/FrmYotei.cs:113-134`）。
4. 更新: 一覧の行をクリックする（キーボードで行を移した場合も同じ）と入力欄に出る。出荷日・契約・配合は直せない。「登録」で予定数量・開始時刻・備考を更新する（`Shukka/FrmYotei.cs:78-93`、`Shukka/FrmYotei.cs:297-324`）。
5. 削除: 一覧で選んで「削除」→ 確認（既定は「いいえ」）→ 削除。実績がある予定は削除できない（`Shukka/FrmYotei.cs:136-164`）。
6. 登録した後は、その予定の出荷日を表示日に選び、一覧のその行を選んで入力欄に出す（`Shukka/FrmYotei.cs:262-267`）。削除した後は表示日のプルダウンを作り直す。その日の予定がなくなっていれば初期表示の日を選ぶ（`Shukka/FrmYotei.cs:190-196`、`Shukka/FrmYotei.cs:217-222`）。

**入力項目**（`*` はラベルに付いている必須の印）

| 項目 | コントロール | 型・形式 | 桁（MaxLength / チェック） | 必須 | 初期値（新規） | 更新時 | 根拠 |
|---|---|---|---|---|---|---|---|
| 出荷No | txtShukkaNo | 表示のみ `001-01` | — | — | 空 | 表示のみ | `Shukka/FrmYotei.Designer.cs:80-86`、`Shukka/FrmYotei.cs:285`、`Shukka/FrmYotei.cs:305` |
| 出荷日 | txtShukkaBi（TextBox） | `yyyy-MM-dd`、年 2000～2099 | 10 | * | 表示日のプルダウンで選んでいる日（予定が 1 件もなければ空） | 読み取り専用 | `Shukka/FrmYotei.Designer.cs:106-113`、`Shukka/FrmYotei.cs:286`、`Common/NyuryokuCheck.cs:55-65` |
| 契約コード | txtKeiyakuCd ＋ cboKeiyaku | コード（コンボと連動） | 10 | * | 空・未選択 | 読み取り専用・コンボ無効 | `Shukka/FrmYotei.Designer.cs:124-140`、`Common/CodeComboRendo.cs` |
| 配合番号 | txtHaigoNo ＋ cboHaigo | コード（コンボと連動） | 10 | * | 空・未選択 | 読み取り専用・コンボ無効 | `Shukka/FrmYotei.Designer.cs:151-167` |
| 予定数量 m³ | txtYoteiSuryo | 数値。整数 3 桁、小数 2 桁、0 より大 | 6 | * | 空 | 入力可 | `Shukka/FrmYotei.cs:16-18`、`Shukka/FrmYotei.Designer.cs:178-186` |
| 開始時刻 | txtKaishiJikoku | `HH:mm`（00:00～23:59） | 5 | * | 空 | 入力可 | `Shukka/FrmYotei.Designer.cs:197-204` |
| 備考 | txtBiko | 文字列。IME はひらがな | 200 | 任意 | 空 | 入力可 | `Shukka/FrmYotei.cs:20-21`、`Shukka/FrmYotei.Designer.cs:215-222` |

- 出荷日・コード・数値・時刻の欄は IME 無効（`ImeMode.Disable`。例: `Shukka/FrmYotei.Designer.cs:108`）。
- 契約・配合のコンボの表示は `コード　名称`。契約は現場名を付けてコード順、配合は呼び方を付けて番号順（`Common/ComboList.cs:13-27`）。
- 更新で予定数量を出すときは小数 2 桁の書式で出す（`Shukka/FrmYotei.cs:309`）。

**タブ順**: 出荷日 → 契約コード → 契約コンボ → 配合番号 → 配合コンボ → 予定数量 → 開始時刻 → 備考 → 新規 → 登録 → 削除 → 閉じる → 一覧 → 表示日（TabIndex 4,6,7,9,10,12,14,16,17-20,21,23。`Shukka/FrmYotei.Designer.cs`）。開いた直後のフォーカスは出荷日（`Shukka/FrmYotei.cs:71-76`）。

**一覧の列**: 出荷日、出荷No（`001-01`）、開始時刻、契約コード、現場名、配合番号、呼び方、予定数量（`0.00`）、備考（`Shukka/FrmYotei.Designer.cs:294`、`Shukka/FrmYotei.Designer.cs:306-382`）。並びは出荷日・出荷No・枝番（`Shukka/FrmYotei.cs:398-410`）。

### 1.2 出荷実績（FrmJisseki）

**目的**: 予定ごとの出荷 1 台分（伝票）を登録する。伝票No（累計台数）と当日伝票累計台数は登録のときに自動で振る。契約・配合は予定の値をそのまま使う（`Shukka/FrmJisseki.cs:7-14`）。

**操作フロー**

1. 開くと、実績がある最新の出荷日（実績がなければ今日）を選び、その日の伝票の一覧を出す。入力欄は新規の状態（`Shukka/FrmJisseki.cs:234-239`、`Shukka/FrmJisseki.Db.cs:51-54`）。最初のフォーカスは予定コンボ（`Shukka/FrmJisseki.cs:92-97`）。
2. 出荷日（DateTimePicker）を変えると、その日の予定コンボと一覧を出し直して新規の状態にする（`Shukka/FrmJisseki.cs:99-113`、`Shukka/FrmJisseki.cs:244-267`）。
3. 新規: 予定を選ぶと、予定の契約・配合と、振る予定の伝票No・当日伝票累計台数を出す（目安。§2.2 R-J03）。車番・製造量・発時刻を入れて「登録」（`Shukka/FrmJisseki.cs:132-142`、`Shukka/FrmJisseki.cs:341-355`）。
4. 更新: 一覧の行を選ぶと入力欄に出る。予定は変えられない。車番・製造量・発時刻を直して「登録」（`Shukka/FrmJisseki.cs:366-384`）。
5. 削除: 一覧で選んで「削除」。動荷重がある伝票は削除できない（`Shukka/FrmJisseki.cs:192-220`）。
6. 「納入書」: 一覧で選んでいる伝票の納入書をプレビューする（`Shukka/FrmJisseki.cs:150-161`、`Shukka/FrmJisseki.cs:293-300`）。
7. 登録した後は、その伝票を一覧で選んで更新の状態にする（`Shukka/FrmJisseki.cs:180-184`）。削除した後は、その日の一覧を出し直して新規の状態にする（`Shukka/FrmJisseki.cs:212-214`）。

**入力項目**

| 項目 | コントロール | 型・形式 | 桁 | 必須 | 初期値（新規） | 更新時 | 根拠 |
|---|---|---|---|---|---|---|---|
| 出荷日（上） | dtpShukkaBi | 日付（Short 形式） | — | — | 実績の最新日、なければ今日 | 変えると新規の状態に戻る | `Shukka/FrmJisseki.Designer.cs:85-92` |
| 伝票No | txtShukkaNo | 表示のみ（数字） | 10 | — | 空 → 予定を選ぶと次の番号 | 表示のみ | `Shukka/FrmJisseki.cs:67-71`、`Shukka/FrmJisseki.cs:352` |
| 出荷日（下） | txtShukkaBi | 表示のみ | 10 | — | 上の出荷日 | 表示のみ | `Shukka/FrmJisseki.cs:328` |
| 予定 | cboShukkaNoEdaban | その日の予定から選ぶ。表示は `001-01　K001 現場名　A04163` | — | * | 未選択 | 無効（変更不可） | `Shukka/FrmJisseki.Db.cs:20-30`、`Shukka/FrmJisseki.cs:376` |
| 契約コード | txtKeiyakuCd ＋ cboKeiyaku | 表示のみ（予定の値） | 10 | — | 空 → 予定の値 | 表示のみ | `Shukka/FrmJisseki.cs:66-73` |
| 配合番号 | txtHaigoNo ＋ cboHaigo | 表示のみ（予定の値） | 10 | — | 空 → 予定の値 | 表示のみ | 同上 |
| 車番 | txtShaBan | 文字列（文字の種類は問わない） | 10 | * | 空 | 入力可 | `Shukka/FrmJisseki.cs:30`、`Shukka/FrmJisseki.Designer.cs:254-260` |
| 製造量 m³ | txtSeizoRyo | 数値。整数 2 桁、小数 2 桁、0 より大 | 5 | * | 空 | 入力可 | `Shukka/FrmJisseki.cs:32-34`、`Shukka/FrmJisseki.Designer.cs:274-281` |
| 当日伝票累計台数 | txtTojitsuRuikeiDaisu | 表示のみ | 4 | — | 空 → 予定を選ぶと次の番号 | 表示のみ | `Shukka/FrmJisseki.cs:353`、`Shukka/FrmJisseki.Designer.cs:295-302` |
| 発時刻 | txtHatsuJikoku | `HH:mm` | 5 | * | 空 | 入力可 | `Shukka/FrmJisseki.Designer.cs:316-322` |

**タブ順**: 出荷日 → 一覧 → 車番 → 製造量 → 発時刻 → 予定コンボ → 新規 → 登録 → 削除 → 閉じる → 納入書（TabIndex 1,3,9,11,15,17,25-29）。表示のみの欄は TabStop が false、契約と配合のコンボは無効（`Shukka/FrmJisseki.cs:67-73`）。

**一覧の列**: 発時刻、出荷No（`001-01`）、伝票No、車番、施工者名、現場名、配合番号、製造量（`0.00`）、当日伝票累計台数（`Shukka/FrmJisseki.Designer.cs:110`）。並びは発時刻・出荷No・枝番・累計台数（`Shukka/FrmJisseki.Db.cs:37-48`）。

### 1.3 動荷重（表面水含む）（FrmDokaju）

**目的**: 伝票ごとに、ミキサーで練ったバッチの計量記録を登録する。1 バッチにつきビン（材料）ごとの設定値・計量値と、骨材の表面水率を持つ（`Shukka/FrmDokaju.cs:6-13`）。

**操作フロー**

1. 開くと、実績がある最新の出荷日（なければ今日）を選ぶ。その日のバッチがあれば、一番上（一番早い）のバッチを表示する（更新の状態）。バッチがなければ入力欄を空にし、入力できない状態にする（`Shukka/FrmDokaju.cs:252-283`、`Shukka/FrmDokaju.cs:429-442`）。他の 2 画面と違い、新規の状態では始まらない。
2. 出荷日を変えると、同じ処理でその日を出し直す（`Shukka/FrmDokaju.cs:98-112`）。
3. 一覧の行を選ぶと、そのバッチを表示する。伝票とバッチ数は変えられず、当日累計バッチ数・計量時刻・練量・明細は直せる（`Shukka/FrmDokaju.cs:126-141`、`Shukka/FrmDokaju.cs:378-391`）。
4. 「新規」: その日の実績が 0 件ならエラーにする。実績があれば新規バッチの入力状態にする。伝票コンボには、直前に表示していたバッチの伝票が選ばれた状態で入る。バッチ数はその伝票の最大＋1、当日累計バッチ数はその日の最大＋1 が入り、どちらも直せる。明細には使用中のビンが空欄で並ぶ（`Shukka/FrmDokaju.cs:143-159`、`Shukka/FrmDokaju.cs:397-413`）。
5. 新規で伝票を選び直すと、伝票の情報（配合・製造量）とバッチ数の初期値を出し直す（`Shukka/FrmDokaju.cs:418-426`）。
6. 「登録」→ 確認 → 保存 → 一覧を出し直して、登録したバッチを表示する（`Shukka/FrmDokaju.cs:197-222`）。
7. 「削除」→ 確認（既定は「いいえ」）→ バッチを削除 → その日を出し直す（その日の先頭のバッチを表示）（`Shukka/FrmDokaju.cs:227-243`）。

**バッチの入力項目**

| 項目 | コントロール | 型・形式 | 桁 | 必須 | 初期値（新規） | 更新時 | 根拠 |
|---|---|---|---|---|---|---|---|
| 出荷日 | dtpShukkaBi | 日付（Short） | — | — | 実績の最新日、なければ今日 | 変えると出し直す | `Shukka/FrmDokaju.Designer.cs:91-98` |
| 伝票No | cboShukkaNo | その日の伝票から選ぶ。表示は `001-01　伝票No 2　08:30　現場名` | — | * | 直前に表示していたバッチの伝票 | 無効（変更不可） | `Shukka/FrmDokaju.Db.cs:19-31`、`Shukka/FrmDokaju.cs:382` |
| （伝票の情報） | lblShukkaJoho | `配合 A04163　製造量 4.50 m³` | — | — | 選んだ伝票から | 同左 | `Shukka/FrmDokaju.cs:298-306` |
| 当日累計バッチ数 | txtRuikeiBatchNo | 整数 1～999 | 3 | * | その日の最大＋1 | 入力可 | `Shukka/FrmDokaju.Designer.cs:252-259` |
| バッチ数 | txtBatchNo | 整数 1～99 | 2 | * | 伝票の最大＋1 | 読み取り専用 | `Shukka/FrmDokaju.Designer.cs:273-280`、`Shukka/FrmDokaju.cs:385` |
| 計量時刻 | txtKeiryoJikoku | `HH:mm` | 5 | * | 空 | 入力可 | `Shukka/FrmDokaju.Designer.cs:294-300` |
| 練量 m³ | txtNeriRyo | 数値。整数 2 桁、小数 2 桁、0 より大 | 5 | * | 空 | 入力可 | `Shukka/FrmDokaju.cs:22-24`、`Shukka/FrmDokaju.Designer.cs:314-321` |

**明細（ビンごと。dgvMeisai）**

| 列 | 型・形式 | 桁 | 入力 | 根拠 |
|---|---|---|---|---|
| ビン | BIN_NO | — | 不可（灰色） | `Shukka/FrmDokaju.Designer.cs:350-359` |
| 記号 | BIN_KIGO（例: G1） | — | 不可 | `Shukka/FrmDokaju.Designer.cs:361-368` |
| 材料名 | ZAIRYO_MEI | — | 不可（灰色） | `Shukka/FrmDokaju.Designer.cs:370-378` |
| （材料区分） | 隠し列 | — | — | `Shukka/FrmDokaju.Designer.cs:380-385` |
| （計量値の小数桁） | 隠し列。KEIRYO_KETA | — | — | `Shukka/FrmDokaju.Designer.cs:387-392` |
| 設定値 | 数値。整数 5 桁、小数はビンの KEIRYO_KETA 桁 | 入力 10 文字 | 可 | `Shukka/FrmDokaju.cs:26-27`、`Shukka/FrmDokaju.Designer.cs:394-402` |
| 計量値 | 同上 | 入力 10 文字 | 可 | `Shukka/FrmDokaju.Designer.cs:404-412` |
| 表面水率(%) | 数値。整数 2 桁、小数 1 桁。空欄可 | 入力 4 文字 | 骨材（細骨材・粗骨材）だけ可。それ以外は灰色の読み取り専用 | `Shukka/FrmDokaju.cs:29-31`、`Shukka/FrmDokaju.cs:467-470` |

- 明細は入ると編集が始まる（EditOnEnter）、セル単位の選択（`Shukka/FrmDokaju.Designer.cs:341`、`Shukka/FrmDokaju.Designer.cs:346`）。表示した後のカレントセルは 1 行目の設定値（`Shukka/FrmDokaju.cs:472-476`）。
- 画面の説明文: 「表面水率は骨材だけ。空欄のビンは登録しません。」（`Shukka/FrmDokaju.Designer.cs:331`）

**タブ順**: 出荷日 → バッチ一覧 → 伝票No → 当日累計バッチ数 → バッチ数 → 計量時刻 → 練量 → 明細 → 新規 → 登録 → 削除 → 閉じる（TabIndex 1,3,5,8,10,12,14,16,17-20）。Shown のハンドラーがないので、開いた直後のフォーカスは出荷日（推測。TabIndex が一番小さく選択できるコントロールになるという WinForms の既定動作による）。

**バッチ一覧の列**: 計量時刻、当日累計、出荷No、伝票No、バッチ数、車番、現場名、配合、練量（`0.00`）（`Shukka/FrmDokaju.Designer.cs:116`）。並びは計量時刻・当日累計バッチ数・出荷No・枝番・累計台数・バッチ数（`Shukka/FrmDokaju.Db.cs:41-56`）。

---

## 2. 業務ルール（Given / When / Then）

ルール ID の頭文字: Y＝予定、J＝実績、D＝動荷重、C＝共通。

### 2.1 出荷予定

**R-Y01 出荷No・枝番の採番（その日にその契約の予定がすでにある）**
- Given 出荷日 D に契約 K の予定がある（その中で一番小さい出荷No を n とする）
- When 契約 K で、まだない配合の予定を新規登録する
- Then キーは (D, n, 出荷No n の枝番の最大＋1) になる
- 根拠: `Shukka/FrmYotei.cs:454-458`、`Shukka/FrmYotei.cs:470-478`
- 補足: 同じ出荷日・同じ契約は 1 つの出荷No にまとめる。MIN を使うので、データの不整合で 1 つの契約が複数の出荷No を持っていても、一番小さい番号に寄せる。

**R-Y02 出荷No・枝番の採番（その日にその契約の予定がない）**
- Given 出荷日 D に契約 K の予定がない
- When 契約 K の予定を新規登録する
- Then キーは (D, その日の出荷No の最大＋1, 1) になる。その日に予定が 1 件もなければ (D, 1, 1)
- 根拠: `Shukka/FrmYotei.cs:459-468`

**R-Y03 番号の上限**
- Given 新しく振る出荷No が 999 を超える、または枝番が 99 を超える
- When 新規登録する
- Then 例外にして登録しない（「出荷No は 999 まで使っているため…」「枝番は 99 まで使っているため…」）
- 根拠: `Shukka/FrmYotei.cs:463-467`、`Shukka/FrmYotei.cs:473-477`、`Common/ShukkaKey.cs:16-20`

**R-Y04 番号の欠番と再利用**
- Given 予定を削除した
- When 同じ出荷日に次の予定を登録する
- Then 番号は「最大＋1」で振るので、真ん中の番号は欠番のまま残る。消したのが一番大きい番号のときだけ、同じ番号をもう一度振る
- 根拠: `Shukka/FrmYotei.cs:461-462`、`Shukka/FrmYotei.cs:470-472`（MAX＋1 の式から導いた）

**R-Y05 同じ出荷日・契約・配合の予定は 1 件だけ**
- Given 出荷日 D・契約 K・配合 H の予定がすでにある
- When 同じ D・K・H で新規登録する
- Then 入力エラー「出荷日 D に、同じ契約・配合の出荷予定（出荷No 001-01）がすでにあります。その予定を直すときは、一覧から選んでください。」を出し、配合番号の欄にフォーカスを移す。画面のチェックを通った後に他の PC が先に登録した場合も、登録のトランザクションの中で例外にする
- 根拠: `Shukka/FrmYotei.cs:343-357`、`Shukka/FrmYotei.cs:509-514`、`Shukka/FrmYotei.cs:431-442`

**R-Y06 登録済みの予定で直せる項目**
- Given 一覧で登録済みの予定を選んでいる
- When 「登録」する
- Then 更新するのは予定数量・開始時刻・備考だけ。出荷日・契約・配合はキーを決める値なので、入力欄を読み取り専用にし、SQL でも更新しない
- 根拠: `Shukka/FrmYotei.cs:317-324`、`Shukka/FrmYotei.cs:527-534`

**R-Y07 予定の削除**
- Given 予定に出荷実績（伝票）が 1 件以上ある
- When 削除する
- Then 「この予定には出荷実績（N 件）があるため、削除できません。」と出して削除しない。画面のチェックを通った後に他の PC が伝票を足した場合も、削除のトランザクションの中で調べ直して例外にする
- 実績がなければ、その予定の出荷指示配合値（T_YOTEI_SHIJI）もいっしょに削除する
- 根拠: `Shukka/FrmYotei.cs:553-561`、`Shukka/FrmYotei.cs:567-579`

**R-Y08 更新と削除の対象がもうない場合**
- Given 選んでいた予定が、他の PC で削除されていた
- When 更新する
- Then 「…の予定がありません（ほかの PC で削除されたかもしれません）。」の例外にする。削除のときは「削除する出荷予定を一覧から選んでください。」にする
- 根拠: `Shukka/FrmYotei.cs:535-539`、`Shukka/FrmYotei.cs:140-145`

**R-Y09 入力チェックの順番と内容**
- When 「登録」する
- Then 次の順に調べ、最初のエラーで止める: 出荷日（必須、`yyyy-MM-dd`、年 2000～2099）→ 契約コード（入力、マスタにあるか）→ 配合番号（同じ）→ 重複（R-Y05。新規のときだけ）→ 予定数量（必須、整数 3 桁・小数 2 桁、0 より大）→ 開始時刻（必須、`HH:mm`）→ 備考（任意、200 文字以内）
- 根拠: `Shukka/FrmYotei.cs:329-338`、`Shukka/FrmYotei.cs:360-371`

**R-Y10 登録の確認メッセージ**
- Given 新規の予定
- When 「登録」する
- Then 確認では番号を出さない（「出荷No・枝番は登録のときに自動で振ります」）。確認から登録までの間に他の PC が同じ日の予定を足すと番号が変わるため。実際の番号は登録後のメッセージ「登録しました（出荷日 D　出荷No 001-01）。」で知らせる
- 根拠: `Shukka/FrmYotei.cs:481-490`、`Shukka/FrmYotei.cs:128`

**R-Y11 実績がある予定でも予定数量は直せる**
- Given 予定に出荷実績がある
- When 予定数量・開始時刻・備考を更新する
- Then 更新できる。製造量の合計と予定数量を比べるチェックもない（コードに制約なし）
- 根拠: `Shukka/FrmYotei.cs:527-541`

### 2.2 出荷実績

**R-J01 伝票No（累計台数）の採番**
- Given 予定 P に伝票がすでに k 件ある（累計台数の最大を m とする）
- When P の伝票を新規登録する
- Then 累計台数は m＋1（伝票がなければ 1）。値は登録のトランザクションの中で読む
- 根拠: `Shukka/FrmJisseki.Db.cs:62-63`、`Shukka/FrmJisseki.Db.cs:121`

**R-J02 当日伝票累計台数の採番**
- Given 出荷日 D の伝票の当日伝票累計台数の最大が t
- When D の伝票を新規登録する（予定が違っても同じ）
- Then 当日伝票累計台数は t＋1（その日の伝票がなければ 1）。更新では変えない
- 根拠: `Shukka/FrmJisseki.Db.cs:71-72`、`Shukka/FrmJisseki.Db.cs:122`、`Shukka/FrmJisseki.Db.cs:97-98`

**R-J03 画面に出す番号は目安**
- Given 新規の状態で予定を選んだ
- When 画面に伝票No と当日伝票累計台数が出る
- Then その値は選んだ時点の最大＋1 にすぎない。登録までに他の PC が伝票を足すと、実際に振る番号は変わる。実際の番号は登録後のメッセージで知らせる
- 根拠: `Shukka/FrmJisseki.cs:337-355`、`Shukka/FrmJisseki.cs:184`

**R-J04 契約と配合は予定から写す**
- When 伝票を新規登録する
- Then 契約コードと配合番号は、INSERT … SELECT で予定（T_YOTEI）から写す。この画面では入力も変更もできない
- 根拠: `Shukka/FrmJisseki.Db.cs:123-128`、`Shukka/FrmJisseki.cs:66-73`

**R-J05 予定がないときは登録できない**
- Given 選んだ予定が他の PC で削除されていた
- When 新規登録する
- Then 「出荷日 D の予定 001-01 がありません。」の例外にする
- 根拠: `Shukka/FrmJisseki.Db.cs:117-120`
- Given その出荷日の予定が 1 件もない
- When 新規登録する
- Then 「この出荷日の出荷予定がありません。先に「出荷予定」の画面で予定を登録してください。」と出して、出荷日にフォーカスを移す
- 根拠: `Shukka/FrmJisseki.cs:398-410`

**R-J06 入力チェックの順番と内容**
- When 「登録」する
- Then 予定（新規のときだけ。選んでいるか）→ 車番（必須、10 文字以内。文字の種類は問わない）→ 製造量（必須、整数 2 桁・小数 2 桁、0 より大）→ 発時刻（必須、`HH:mm`）の順に調べる
- 製造量に 0 を許さない理由は、単位量の計算で割る数に使うため
- 根拠: `Shukka/FrmJisseki.cs:389-395`、`Shukka/FrmJisseki.cs:412-424`

**R-J07 登録済みの伝票で直せる項目**
- Given 一覧で登録済みの伝票を選んでいる
- When 「登録」する
- Then 更新するのは車番・製造量・発時刻だけ。対象がなければ例外にする。新規か更新かは、画面の状態（_isShinki）で決める
- 根拠: `Shukka/FrmJisseki.Db.cs:95-104`、`Shukka/FrmJisseki.cs:172-180`

**R-J08 伝票の削除**
- Given 伝票に動荷重のバッチが 1 つ以上ある
- When 削除する
- Then 「この出荷実績には動荷重（N バッチ）が登録されているため、削除できません。先に「動荷重（表面水含む）」の画面でバッチを削除してください。」と出して削除しない。削除のトランザクションの中でも調べ直す
- 削除した後、残った伝票の伝票No と当日伝票累計台数は振り直さない（欠番になる）。消したのが一番大きい番号のときだけ、次の登録で同じ番号を振る
- 根拠: `Shukka/FrmJisseki.Db.cs:142-151`、`Shukka/FrmJisseki.Db.cs:153-169`

**R-J09 納入書の対象**
- When 「納入書」を押す
- Then 一覧で選んでいる行の伝票の納入書をプレビューする。行を選んでいなければ「納入書を出す伝票を一覧から選んでください。」と出す。入力欄でまだ登録していない変更は使わない（推測。キーだけを渡しているため）
- 根拠: `Shukka/FrmJisseki.cs:150-161`、`Shukka/FrmJisseki.cs:293-300`

### 2.3 動荷重

**R-D01 バッチ数（伝票の中の番号）**
- Given 新規バッチで伝票 S を選んだ
- When 入力欄が出る
- Then バッチ数の初期値は S のバッチ数の最大＋1（なければ 1）。直してもよい（1～99）
- 根拠: `Shukka/FrmDokaju.Db.cs:112-117`、`Shukka/FrmDokaju.cs:405`、`Shukka/FrmDokaju.cs:418-426`

**R-D02 当日累計バッチ数（1 日の製造順の通し番号）**
- Given 出荷日 D
- When 新規バッチの入力欄が出る
- Then 当日累計バッチ数の初期値は D の最大＋1（なければ 1）。直してもよい（1～999）。伝票や予定をまたいで続く番号
- 根拠: `Shukka/FrmDokaju.Db.cs:103-110`、`Shukka/FrmDokaju.cs:407`、`Shukka/FrmDokaju.cs:10-12`

**R-D03 バッチ数の重複禁止**
- Given 伝票 S にバッチ数 b のバッチがすでにある
- When 新規でバッチ数 b を登録する
- Then 「バッチ数 b は、出荷No … ですでに使っています。…（次の番号は n）を入力してください。」と出す。登録のトランザクションの中でも調べて例外にする（既存のバッチを丸ごと置き換えないため）
- 根拠: `Shukka/FrmDokaju.cs:519-538`、`Shukka/FrmDokaju.Db.cs:198-201`

**R-D04 当日累計バッチ数の重複禁止**
- Given 出荷日 D のほかのバッチ（自分以外）が当日累計バッチ数 r を使っている
- When r で登録する
- Then 「当日累計バッチ数 r は、この出荷日に 出荷No 001-01 の伝票No 2 で使っています。…」と出す。トランザクションの中でも調べる
- 例外: 登録済みのバッチを更新するときに番号を変えていなければ調べない。前の版の DB で番号が重なっていても、ほかの値を直せるようにするため
- 根拠: `Shukka/FrmDokaju.cs:540-562`、`Shukka/FrmDokaju.Db.cs:128-154`、`Shukka/FrmDokaju.Db.cs:202-212`

**R-D05 バッチ単位の入力チェック**
- When 「登録」する
- Then 伝票No（選んでいるか）→ 編集中のセルを確定（EndEdit）→ 当日累計バッチ数（必須、3 桁以内の整数、1 以上）→ バッチ数（必須、2 桁以内、1 以上）→ 計量時刻（必須、`HH:mm`）→ 練量（必須、整数 2 桁・小数 2 桁、0 より大）→ 明細（R-D06）→ バッチ数の重複（R-D03）→ 当日累計の重複（R-D04）の順に調べる
- 根拠: `Shukka/FrmDokaju.cs:197-207`、`Shukka/FrmDokaju.cs:483-517`

**R-D06 明細の入力チェック**
- Given 明細のある行
- When 「登録」する
- Then
  - 設定値と計量値は、両方入れるか両方空にする。片方だけならエラー
  - 表面水率を入れた行は、設定値と計量値も必須（「〇〇の表面水率を入れるときは、設定値と計量値も入力してください。」）
  - 設定値・計量値は整数 5 桁以内、小数はビンの KEIRYO_KETA 桁以内。マイナスは不可で、0 は可
  - 表面水率は空欄可。入れるなら整数 2 桁・小数 1 桁以内
  - 設定値と計量値を入れた行が 1 行もなければ「設定値と計量値を1ビン以上入力してください。」
  - エラーのセルにフォーカスを移して編集を始める
- 根拠: `Shukka/FrmDokaju.cs:564-589`、`Shukka/FrmDokaju.cs:591-623`、`Shukka/FrmDokaju.cs:625-658`

**R-D07 保存してある値の小数桁を許す**
- Given ビンの KEIRYO_KETA を後から減らした。保存してある値の小数桁は KEIRYO_KETA より多い（例: 桁 1、値 3.074）
- When そのバッチを表示して、値を変えずに登録する
- Then 表示は max(KEIRYO_KETA, 値の実際の小数桁) 桁で行うので、値を丸めない（3.074 のまま）。チェックも、表示した文字のまま変えていなければ表示した桁まで許す。新しく打ち直した値は KEIRYO_KETA 桁まで
- 根拠: `Common/NyuryokuCheck.cs:110-137`、`Common/GamenUtil.cs:210-236`、`Shukka/FrmDokaju.cs:465-466`、`Shukka/FrmDokaju.cs:610`

**R-D08 表面水率は骨材だけ**
- Given ビンの材料区分が細骨材（4）か粗骨材（5）以外
- When 明細を出す
- Then 表面水率のセルを灰色の読み取り専用にする
- 根拠: `Shukka/FrmDokaju.cs:467-470`、`Common/ZairyoKbn.cs:47-51`

**R-D09 明細に出るビン**
- Given バッチを表示する、または新規で入力する
- When 明細を作る
- Then 使用中（SHIYO_FLG=1）のビンと、そのバッチに登録済みのビン（使用をやめたビンも含む）を、ビン番号順に出す。新規のときは使用中のビンが空欄で並ぶ
- 根拠: `Shukka/FrmDokaju.Db.cs:58-74`

**R-D10 保存は「消して入れ直す」**
- When バッチを登録する（新規でも更新でも）
- Then 1 つのトランザクションの中で、そのバッチ（伝票のキー＋バッチ数）の行を全部消し、設定値が空欄でない明細の行だけを入れ直す。当日累計バッチ数・計量時刻・練量はバッチ単位の値で、すべてのビンの行に同じ値を入れる。更新で設定値と計量値を空にしたビンの行は消える
- 根拠: `Shukka/FrmDokaju.Db.cs:156-186`、`Shukka/FrmDokaju.cs:679-701`

**R-D11 更新するバッチが他の PC で消されていても作り直す**
- Given 表示していたバッチが、他の PC で削除されていた
- When そのまま「登録」（更新）する
- Then エラーにならず、バッチを作り直す。更新のときはバッチがあるかを調べず（新規のときだけ重複を調べる）、DELETE が 0 件のまま INSERT するため。予定（R-Y08）と実績（R-J07）は対象がなければ例外にするので、扱いが違う
- 根拠: `Shukka/FrmDokaju.Db.cs:191-213`、`Shukka/FrmDokaju.Db.cs:173-184`

**R-D12 伝票がないときは登録できない**
- Given 選んでいる伝票が他の PC で削除されていた
- When バッチを登録する
- Then 「…（出荷日 D）の出荷実績がありません。」の例外にする
- 根拠: `Shukka/FrmDokaju.Db.cs:194-197`

**R-D13 バッチの削除**
- When 表示しているバッチを削除する
- Then 確認の後、そのバッチの行を全部消す。削除を止める条件はない。当日累計バッチ数とバッチ数は振り直さない
- 根拠: `Shukka/FrmDokaju.cs:227-243`、`Shukka/FrmDokaju.Db.cs:215-219`

**R-D14 新規ボタンの前提**
- Given 選んでいる出荷日の実績（伝票）が 0 件
- When 「新規」を押す
- Then 「この出荷日の出荷実績がありません。先に「出荷実績」の画面で伝票を登録してください。」と出す
- 根拠: `Shukka/FrmDokaju.cs:143-151`

**R-D15 バッチ単位の値が行ごとに違うときの読み方**
- Given 前の版の DB で、同じバッチの行の間で計量時刻や練量が違う、または空
- When 一覧に出す、またはバッチを表示する
- Then 計量時刻は MAX、練量は数値として一番大きい値、当日累計バッチ数は MAX を使う。計量時刻が空のバッチは空文字として一覧の先頭に出る
- 根拠: `Shukka/FrmDokaju.Db.cs:33-56`、`Shukka/FrmDokaju.Db.cs:79-101`

### 2.4 共通の入力ルール

**R-C01 数値**
- 半角の 0-9 と小数点だけを数字とみなす。符号（+ と -）、カンマ、全角数字は不可。先頭の 0（例: `007`）は可。前後の空白は無視する
- 整数部 n 桁以内、小数部 m 桁以内を正規表現で調べる
- 根拠: `Common/NyuryokuCheck.cs:36-52`、`Common/NyuryokuCheck.cs:80-83`

**R-C02 必須と文字数**
- 空白だけの入力は未入力とみなす。文字数は前後の空白を除いて数える（数えるのは .NET の文字数＝UTF-16 のコード単位）
- 保存するときも前後の空白を除く（例: `Shukka/FrmYotei.cs:381-386`）
- 根拠: `Common/NyuryokuCheck.cs:24-34`

**R-C03 日付と時刻**
- 日付は `yyyy-MM-dd` で、年は 2000～2099 だけ。チェックは出荷予定の出荷日の欄（TextBox）だけにかかる
- 時刻は `HH:mm` で 00:00～23:59。時は 2 桁が必要で、`8:30` は不可
- 根拠: `Common/NyuryokuCheck.cs:12-19`、`Common/NyuryokuCheck.cs:54-71`、`Common/GamenUtil.cs:103-130`

**R-C04 コード欄とコンボの連動**
- Given コード欄にコードを打った
- When フォーカスが外れる、または Enter を押す
- Then 表記がまったく同じ項目を先に探し、なければ大文字小文字を無視して探す。見つかればコンボで選び、コード欄をマスタの表記に直す（`k001` → `K001`）。見つからなければコンボを未選択にして、打った値は残す
- コンボから選ぶと、コード欄にそのコードが入る
- 登録のときに調べ直し、空なら「〇〇を入力するか、一覧から選んでください。」、マスタになければ「未登録の〇〇です（xxx）。」
- Enter はビープを鳴らさない（SuppressKeyPress）
- 根拠: `Common/CodeComboRendo.cs:52-84`、`Common/CodeComboRendo.cs:94-108`、`Common/CodeComboRendo.cs:129-150`、`Common/CodeComboRendo.cs:155-175`

### 2.5 計算と丸め

- 出荷領域の画面には計算式がない。値は入力したものを保存し、計算は帳票（Report）で行う（`Shukka/` 配下に `Marume.` と `Settei.` を呼ぶところはない。grep で確認）。
- `Marume.Round` は四捨五入（MidpointRounding.AwayFromZero）。出荷画面からは呼ばない（`Common/Marume.cs:15-18`）。
- `Settei`（M_SETTEI）は帳票の会社名・工場名、合否判定基準、差の小数桁を持つ。出荷画面からは使わない（`Common/Settei.cs:10-26`）。
- 小数の保存: 小数の列は TEXT で、decimal を InvariantCulture の文字にして入れる。decimal は小数の桁数を持つので、入力した表記の桁がそのまま残る（`4.5` は `"4.5"`、`4.50` は `"4.50"`）。double と float は渡せない（`Common/DbAccess.cs:49-69`、`Common/DbAccess.cs:9-12`）。
- 表示の丸め:
  - 予定数量・製造量・練量は入力欄で小数 2 桁（`Shukka/FrmYotei.cs:309`、`Shukka/FrmJisseki.cs:381`、`Shukka/FrmDokaju.cs:389`）、一覧で `0.00`（例: `Shukka/FrmYotei.Designer.cs:367`）。
  - 設定値・計量値は R-D07 のとおり丸めない。
  - 表面水率は小数 1 桁で表示する（`Shukka/FrmDokaju.cs:464`）。保存値の小数桁が 2 桁以上なら、表示で丸めた値が登録時にそのまま保存される（推測。そういうデータは前の版の DB にしかありえない。設定値と違い、Tag を使った許容はない）。
- SQL の中で小数の列を比べる、並べる、集計するときは `CAST(列 AS NUMERIC)` を使う（`Common/DbAccess.cs:11`、`Shukka/FrmDokaju.Db.cs:48`）。

### 2.6 状態遷移

状態の列はない。子があるかどうかと、画面の内部の状態で決まる。

**データの状態**

```
予定:  [なし] --登録--> [登録済・実績なし] --伝票を追加--> [実績あり]
                          |    ^                           |
                          |    +-------- 伝票を全部削除 ----+
                          +--削除--> [なし]        （実績ありは削除不可 R-Y07）

伝票:  [なし] --登録--> [登録済・動荷重なし] --バッチを追加--> [動荷重あり]
                          |    ^                                |
                          |    +-------- バッチを全部削除 ------+
                          +--削除--> [なし]        （動荷重ありは削除不可 R-J08）

バッチ: [なし] --登録--> [登録済] --削除--> [なし]（削除を止める条件なし R-D13）
```

**画面のモード**

| 画面 | モード | 判定 | 入る操作 | キーの欄 |
|---|---|---|---|---|
| 予定 | 新規 | `_sentakuKey == null` | 開く、新規、表示日の変更、削除の後 | 入力可 |
| 予定 | 更新 | `_sentakuKey != null` | 一覧の行を選ぶ、登録の後 | 読み取り専用 |
| 実績 | 新規 | `_isShinki == true` | 開く、新規、日付の変更、削除の後 | 予定コンボ有効 |
| 実績 | 更新 | `_isShinki == false` | 一覧の行を選ぶ、登録の後 | 予定コンボ無効 |
| 動荷重 | 新規 | `_isShinki == true` | 新規 | 伝票・バッチ数 入力可 |
| 動荷重 | 更新 | `_isShinki == false` かつ表示中 | 開く・日付の変更・削除の後（バッチがあるとき）、行を選ぶ、登録の後 | 伝票無効・バッチ数読み取り専用 |
| 動荷重 | 空 | `_isShinki == false` かつ未選択 | 開く・日付の変更・削除の後（バッチがないとき） | すべて入力不可 |

根拠: `Shukka/FrmYotei.cs:27-28`、`Shukka/FrmYotei.cs:281-324`、`Shukka/FrmJisseki.cs:20-24`、`Shukka/FrmJisseki.cs:321-384`、`Shukka/FrmDokaju.cs:33-37`、`Shukka/FrmDokaju.cs:378-442`

---

## 3. DB

### 3.1 テーブルと列（出荷領域）

接続: `shukka.db`（exe と同じフォルダ）、`Pooling=false`、`ForeignKeys=false`（`Common/DbAccess.cs:15-37`）。外部キー制約はなく、親子の整合はアプリのコードで守っている。

**T_YOTEI 出荷予定**（`Common/DbInit.cs:85-97`）

| 列 | 型 | PK | 内容 |
|---|---|---|---|
| SHUKKA_BI | TEXT NOT NULL | ○ | 出荷日 `yyyy-MM-dd` |
| SHUKKA_NO | INTEGER NOT NULL | ○ | 出荷No |
| EDABAN | INTEGER NOT NULL | ○ | 枝番 |
| KEIYAKU_CD | TEXT | | 契約コード（NULL 可の定義だが、画面では必須） |
| HAIGO_NO | TEXT | | 配合番号（同上） |
| YOTEI_SURYO | TEXT | | 予定数量（decimal の文字） |
| KAISHI_JIKOKU | TEXT | | 開始時刻 `HH:mm` |
| BIKO | TEXT | | 備考 |

**T_YOTEI_SHIJI 出荷指示配合値**（`Common/DbInit.cs:98-107`）: SHUKKA_BI, SHUKKA_NO, EDABAN, BIN_NO（PK）、SHIJI_RYO TEXT。行がないビンは配合計画値（M_HAIGO_TANNI.TANNI_RYO）を使う。

**T_JISSEKI 出荷実績**（`Common/DbInit.cs:108-123`）

| 列 | 型 | PK | 内容 |
|---|---|---|---|
| SHUKKA_BI, SHUKKA_NO, EDABAN | | ○ | 親の予定のキー |
| RUIKEI_DAISU | INTEGER NOT NULL | ○ | 累計台数＝伝票No |
| KEIYAKU_CD, HAIGO_NO | TEXT | | 予定から写す |
| SHA_BAN | TEXT | | 車番 |
| SEIZO_RYO | TEXT | | 製造量 |
| HATSU_JIKOKU | TEXT | | 発時刻 `HH:mm` |
| TOJITSU_RUIKEI_DAISU | INTEGER | | 当日伝票累計台数（一意制約なし） |

**T_DOKAJU 動荷重**（`Common/DbInit.cs:124-142`）: 1 行は 1 バッチ × 1 ビン

| 列 | 型 | PK | 内容 |
|---|---|---|---|
| SHUKKA_BI, SHUKKA_NO, EDABAN, RUIKEI_DAISU | | ○ | 伝票のキー |
| BATCH_NO | INTEGER NOT NULL | ○ | バッチ数（伝票の中の番号） |
| BIN_NO | INTEGER NOT NULL | ○ | ビン番号 |
| RUIKEI_BATCH_NO | INTEGER | | 当日累計バッチ数（バッチ単位の値。一意制約なし） |
| KEIRYO_JIKOKU | TEXT | | 計量時刻（バッチ単位の値） |
| NERI_RYO | TEXT | | 練量（バッチ単位の値） |
| SETTEI_CHI, KEIRYO_CHI | TEXT | | 設定値・計量値 |
| HYOMENSUI_RITSU | TEXT | | 表面水率（骨材だけ。NULL 可） |

**参照するマスタ**: M_KEIYAKU（KEIYAKU_CD, SEKOSHA_MEI, GENBA_MEI…）、M_HAIGO（HAIGO_NO, YOBIKATA, YOSEKI_WARIMASHI…）、M_BIN（BIN_NO, ZAIRYO_KBN, ZAIRYO_MEI, KEIRYO_KETA, SHIYO_FLG, BIN_KIGO）（`Common/DbInit.cs:44-74`）。

### 3.2 画面ごとの読み書き

| 画面 | 読む | 書く |
|---|---|---|
| 出荷予定 | T_YOTEI、M_KEIYAKU（現場名・コンボ）、M_HAIGO（呼び方・コンボ）、T_JISSEKI（件数） | T_YOTEI（INSERT / UPDATE / DELETE）、T_YOTEI_SHIJI（DELETE だけ） |
| 出荷実績 | T_YOTEI（コンボ・存在確認）、T_JISSEKI、M_KEIYAKU、M_HAIGO（コンボ）、T_DOKAJU（件数） | T_JISSEKI（INSERT … SELECT / UPDATE / DELETE） |
| 動荷重 | T_JISSEKI（コンボ・存在確認）、T_DOKAJU、M_KEIYAKU（現場名）、M_BIN | T_DOKAJU（DELETE ＋ INSERT / DELETE） |

### 3.3 SQL の要点

- 値はすべてパラメータで渡す（`@名前`）。文字列連結で値を埋め込まない（`Common/DbAccess.cs:8-9`）。キーの WHERE と JOIN の条件は `YoteiKey` / `DenpyoKey` の定数とメソッドで組み立てる（`Common/ShukkaKey.cs:22-70`、`Common/ShukkaKey.cs:84-143`）。
- 表示用の番号は SQL の `printf('%03d-%02d', …)` で作る（`Common/ShukkaKey.cs:67-70`）。
- 採番はすべて `IFNULL(MAX(列), 0) + 1` で、新規のときはトランザクションの中で読む（`Shukka/FrmYotei.cs:461-472`、`Shukka/FrmJisseki.Db.cs:63`、`Shukka/FrmJisseki.Db.cs:72`）。動荷重の初期値はトランザクションの外で読み、画面に出す（`Shukka/FrmDokaju.Db.cs:104-117`）。
- 予定の一覧は `WHERE @SHUKKA_BI IS NULL OR Y.SHUKKA_BI = @SHUKKA_BI` で、日付を渡さなければ全件（`Shukka/FrmYotei.cs:398-410`）。
- 実績の登録は `INSERT INTO T_JISSEKI … SELECT … FROM T_YOTEI Y WHERE <予定のキー>` で、契約と配合を写す（`Shukka/FrmJisseki.Db.cs:123-128`）。
- 動荷重の一覧は T_DOKAJU を伝票＋バッチ数で GROUP BY し、練量は相関サブクエリで数値として最大の行を取る（`Shukka/FrmDokaju.Db.cs:41-56`）。
- 動荷重の明細は `M_BIN LEFT JOIN T_DOKAJU` で、`WHERE B.SHIYO_FLG = 1 OR D.BIN_NO IS NOT NULL`。新規のときはどの伝票にも当たらないキー `("",0,0,0)` で読み、空欄の行を作る（`Shukka/FrmDokaju.Db.cs:62-74`）。
- DataTable は `DataTable.Load` を使わずに自前で詰める。`Load` は主キーの情報で行をまとめてしまうため（`Common/DbAccess.cs:82-108`）。
- トランザクションは `RunInTransaction` で、例外が出たらロールバックして投げ直す（`Common/DbAccess.cs:162-181`）。BEGIN の種類は既定（DEFERRED）（推測。`BeginTransaction()` に引数がないため）。
- 起動のたびに、当日伝票累計台数が空の伝票に番号を振る移行が動く（`Common/DbInit.cs:182-212`）。

### 3.4 出荷領域の外から出荷テーブルを使う箇所（影響範囲）

- 契約・配合の削除: 予定や実績で使っていれば削除できない（`Master/FrmKeiyaku.cs:321-340`、`Master/FrmHaigo.Db.cs:202-221`）。
- ビンの削除: 動荷重で使っていれば削除できない（`Master/FrmBin.Db.cs:148-173`）。
- 帳票: 納入書は T_JISSEKI を読む（`Report/NonyushoData.cs:138`、`Report/NonyushoData.cs:178`）。計量印字記録・単位量は T_JISSEKI・T_DOKAJU・T_YOTEI_SHIJI を読む（`Report/TanniryoCalc.cs:168`、`Report/TanniryoCalc.cs:229`、`Report/TanniryoCalc.cs:265`、`Report/TanniryoCalc.cs:301`）。

---

## 4. Web 化で注意すべき点

### 4.1 WinForms 特有の挙動

1. **未保存の入力を黙って捨てる**: 日付の変更、一覧の行の選択、「新規」のどれでも、入力中の値を確認なしで上書きする（`Shukka/FrmJisseki.cs:99-113`、`Shukka/FrmYotei.cs:78-111`、`Shukka/FrmDokaju.cs:98-141`）。Web では、ページの移動や再読み込みでも同じことが起きる。dirty チェックを入れるかどうかを決める必要がある。
2. **行の選択イベント**: SelectionChanged は一覧にフォーカスがあるときだけ処理し、マウスは CellClick で拾う（`Shukka/FrmYotei.cs:78-93`）。データをつないだときに自動で起きる選択を無視するための工夫。開いた直後に Shown で選択を外しているのも同じ理由（`Shukka/FrmYotei.cs:71-76`）。Web では「行をクリックしたら編集フォームに読み込む」と明示的に作ればよい。
3. **DateTimePicker**: Short 形式の表示は OS のロケールに従う。ValueChanged は値が変わるたび（キーで年月日を動かすたび）に一覧を読み直す（`Shukka/FrmJisseki.cs:99-113`）。範囲の制限がないので（推測。MinDate と MaxDate を設定していない。既定は 1753～9998 年）、実績と動荷重の画面では 2000～2099 年の外の日も選べる。予定の出荷日だけが TextBox で、2000～2099 年のチェックがある。範囲外の日付が DB にあっても、表示では MinDate～MaxDate に収める（`Common/GamenUtil.cs:260-274`）。
4. **IME の制御**: コード・数値・時刻の欄は ImeMode.Disable、備考は Hiragana。ブラウザーでは IME を強制できない。`inputmode` と、サーバーでの全角と半角のチェックで代わりにする。
5. **MaxLength とチェックの二重化**: TextBox の MaxLength（予定数量 6、製造量 5 など）で文字数を絞り、そのうえで登録時に正規表現で調べる。Web ではサーバーのチェックが唯一の正になる。MaxLength は補助にすぎない。
6. **タブ順の不自然さ（推測で不具合）**: 出荷実績では、最初のフォーカスが予定コンボ（TabIndex 17）なのに、車番 9・製造量 11・発時刻 15 のほうがタブ順で前にある。予定を選んで Tab を押すと、無効や TabStop=false の欄を飛ばして「新規」ボタン（25）に行く（`Shukka/FrmJisseki.cs:96`、`Shukka/FrmJisseki.Designer.cs:261`、`Shukka/FrmJisseki.Designer.cs:281`、`Shukka/FrmJisseki.Designer.cs:321`、`Shukka/FrmJisseki.Designer.cs:342`）。Web では画面上の並びどおり（予定 → 車番 → 製造量 → 発時刻）にするのがよい。
7. **Enter キー**: コード欄の Enter はコードの確定で、フォームの送信ではない（`Common/CodeComboRendo.cs:57-66`）。Web のフォームは Enter で送信するので、挙動を決めておく必要がある。
8. **編集中のセルの確定**: 動荷重は登録の前に `dgvMeisai.EndEdit()` で編集中のセルを確定する（`Shukka/FrmDokaju.cs:203`）。明細は入ると編集が始まる（`Shukka/FrmDokaju.Designer.cs:341`）。Web で表形式の入力にするなら、セルの移動とキー操作を作り込む必要がある。
9. **隠し列**: 明細の材料区分と小数桁は隠し列に持ち、行ごとの判定に使う（`Shukka/FrmDokaju.Designer.cs:380-392`）。Web では行のデータモデルに持たせる。
10. **コントロール名と意味のずれ**: 実績の `txtShukkaNo` と `colShukkaNo` は伝票No、動荷重の `cboShukkaNo` は伝票を選ぶコンボ（`Shukka/FrmJisseki.Designer.cs:138-146`、`Shukka/FrmDokaju.Designer.cs:220-229`）。新しいコードでは名前を引き継がない。
11. **モーダルで開く**: メニューから 1 画面ずつモーダルで開く（`FrmMenu.cs:69-80`）。複数の画面を同時に開く前提はない。Web では複数のタブで同時に開けるので、§4.3 の同時実行の問題が起きやすくなる。
12. **大きいフォント**: 会議室のスクリーン向けに 14pt（`Common/GamenFont.cs:14-15`）。Web の文字サイズを決めるときの参考になる。

### 4.2 暗黙の仕様（コードにしか書いていないこと）

1. **出荷No は契約ごと、枝番は配合ごと**: 同じ出荷日・同じ契約の予定は 1 つの出荷No にまとめ、配合が違えば枝番を分ける。同じ配合の 2 件目は作れない（R-Y01、R-Y02、R-Y05）。
2. **番号は振り直さない**: 予定・伝票・バッチを削除すると欠番になる。一番大きい番号を消したときだけ、次の登録でその番号を再利用する（R-Y04、R-J08、R-D13）。「欠番を作らない」「再利用しない」のどちらにするかは、業務側に確かめる必要がある。
3. **当日伝票累計台数と当日累計バッチ数は DB で一意にしていない**: 一意はアプリのチェックだけで守っている。前の版の DB では重なっていることがあり、それを許したまま直せるようにしている（R-D04 の例外、`Shukka/FrmDokaju.cs:541-543`）。
4. **動荷重は非正規化**: バッチ単位の値（当日累計バッチ数・計量時刻・練量）を、ビンの行ごとに同じ値で持つ（`Common/DbInit.cs:127`）。新しい DB ではバッチ（見出し）と明細（ビン）を分けるのが自然（提案）。分けるときは、行ごとに値が違う既存データの扱い（R-D15）を決めておく必要がある。
5. **更新の扱いが画面ごとに違う**: 予定と実績は、対象がなければ例外にする。動荷重は作り直す（R-D11）。統一するかを決める必要がある。
6. **数量どうしの関係を調べていない**（コードに制約なし）: 製造量の合計と予定数量、練量の合計と製造量、発時刻と開始時刻、計量時刻と発時刻は比べていない。実績を登録した後でも予定数量は直せる（R-Y11）。
7. **日付をまたぐ出荷を考えていない**: 時刻は `HH:mm` の文字列で、一覧は文字列の順に並べる（`Shukka/FrmJisseki.Db.cs:46`）。深夜 0 時をまたぐ出荷は、出荷日の中で順番が崩れる（推測）。
8. **小数の桁を入力のまま保存する**: `4.5` と `4.50` は別の文字で入る（§2.5）。新しい DB で DECIMAL 型にすると、この違いはなくなる。設定値と計量値はビンの桁と保存値の桁の大きい方で表示するので（R-D07）、元の桁数を残す必要があるかを決めておく。
9. **車番は自由な文字列**: 10 文字以内なら文字の種類を問わない（R-J06）。マスタとの照合もない。
10. **計量時刻が空のデータがある**: 前の版の DB には計量時刻が空のバッチがあり、一覧の先頭に出る（`Shukka/FrmDokaju.Db.cs:37-38`）。新しく登録するときは必須。
11. **起動時のデータ修正**: 起動のたびに、当日伝票累計台数が空の伝票に番号を振る（`Common/DbInit.cs:186-212`）。データを移すときに一度だけ実行すれば足りる。

### 4.3 同時実行（複数の PC）

- コメントに「ほかの PC が…」が繰り返し出てくる（例: `Shukka/FrmYotei.cs:482-484`、`Shukka/FrmYotei.cs:509`、`Shukka/FrmJisseki.Db.cs:113`）。複数の PC から 1 つの SQLite ファイル（共有フォルダ上）を使う運用だと推測する。
- 採番はトランザクションの中で `MAX＋1` を読む。SQLite はデータベース全体で書き込みを 1 つに直列化するので、同時に登録すると片方がロック待ち・ビジーか主キー違反の例外になり、「登録できませんでした」と出る（推測）。新しく作る RDBMS で READ COMMITTED のまま同じ書き方をすると、当日伝票累計台数（一意制約なし）が重なるおそれがある。採番の表かロック、一意制約が要る。
- 更新に楽観ロック（バージョン列や更新日時）はない。最後に書いた人の値が残る。
- 削除できるかと重複は、画面で調べた後にトランザクションの中でもう一度調べる（R-Y05、R-Y07、R-J08、R-D03、R-D04）。Web でも、サーバー側の 1 つのトランザクションでこの二重チェックを再現する必要がある。

### 4.4 データ移行で気をつけること

- 小数は TEXT（decimal の文字）。前の版の REAL と INTEGER の値も読めるようにしている（`Common/DbAccess.cs:207-224`）。移す前に、数値にならない値がないか確かめる。
- 外部キーがないので、親のない子（予定のない伝票、伝票のないバッチ、マスタにない契約・配合・ビン）がないかを、移す前に調べる。
- 出荷領域のキーは、前の版の DB から何度か作り直されている（予定番号 YOTEI_NO から出荷日＋出荷No＋枝番へ、バッチ数の分割など。`Common/DbInit.cs:157-183`）。前の版の DB がまだ残っているか、全部この版に上がっているかを確かめる必要がある。

### 4.5 不明点（業務側に確かめること）

1. **出荷指示配合値（T_YOTEI_SHIJI）を入力する画面がない**: 書き込みはサンプルデータの作成（`Common/DbInitSample.cs:235`）と、予定の削除のときの DELETE（`Shukka/FrmYotei.cs:576`）だけ。帳票の順算では読んでいる（`Report/TanniryoCalc.cs:255-265`）。実際の運用で誰がどこから入れるのか、Web で入力画面が要るのか。
2. **設計書**: コメントに「設計書 5」「設計書 7-2」とある（`Common/ShukkaKey.cs:7`、`Shukka/FrmJisseki.cs:152`）が、リポジトリにない。手に入るなら照らし合わせたい。
3. **番号の上限**: 累計台数と当日伝票累計台数には、コード上の上限がない（入力欄の MaxLength 4 は表示のみの欄）。1 日の台数とバッチ数の現実的な上限はいくつか。
4. **数量のチェック**: §4.2 の 6 にある量どうし・時刻どうしの関係を、Web で調べるべきか。
5. **欠番の扱い**: §4.2 の 2。伝票No・当日伝票累計台数に欠番があってよいか（帳票や外部への報告に影響しないか）。
6. **動荷重の入力元**: この版は手入力。実際の運用でバッチャープラントの計量記録を取り込む予定はあるか（推測で要件になりうる）。
7. **前の版の DB のデータ**: 当日累計バッチ数の重複、計量時刻が空、表面水率の小数桁が 2 桁以上などのデータが本番に残っているか。残っていれば、移すときに直すのか、Web でも許すのか。
8. **更新の衝突**: §4.3 の楽観ロックを入れるかどうか。今は最後に書いた人の値が残る。
