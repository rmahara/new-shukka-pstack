# 新出荷管理システム 基本設計書

- 日付: 2026-12-09
- 種別: 基本設計（実装前）
- 対象: 旧 `legacy-shukka`（C# WinForms ＋ SQLite）を Web システムに作り直す最初の版
- 入力: `docs/legacy-analysis/` の 3 文書。旧ソース `legacy-shukka/src/LegacyShukka` は根拠の確認だけに使った

## 実装後の更新(P8、2026-12-10)

本文は設計時のままにしてある。実装(P0〜P8)で、本文と変わったところは次のとおり。表の「本文」は、直していない本文の節。

| 本文 | 実装 |
|---|---|
| 2.3 `YMD` の CHECK | `date(c) IS c`(`= c` では、不正な日付で `date()` が NULL になり CHECK を通る)。本文 2.3 には書き込み済み |
| 2.1 小数は「入力した文字のまま保存」 | 移行した値は旧の文字のまま(末尾の 0 も残す)。画面から登録・更新した値は `toText`(`Decimal#toFixed()`)で保存するので、末尾の 0 が落ちる(`2.10` は `2.1`)。値は同じで、SQL では小数を比べない(2.1)。画面と帳票は桁を決めて出し直す(`hyojiSuchi`、`toFixed`) |
| 1.2 `hono/jsx` でサーバー側の HTML を書く | `hono/html` のタグ付きテンプレート(`src/web/views/html.ts`)。埋め込んだ値は自動でエスケープされ、`raw()` はリポジトリの定数の断片だけに使う |
| 6.1、7.2 G14 設定は管理者だけ(一般は ×) | 一般も開いて見られる(保存は管理者だけ。一般の保存は 403)。利用者の決定。G13 ビンは本文のとおり(一般は見るだけ) |
| 6.1 納入書の URL `/shukka/jisseki/{伝票}/nonyusho` | `/shukka/jisseki/{出荷日}/{出荷No-枝番-伝票No}/nonyusho`(PDF は末尾に `.pdf`、保存は `?save=1`)。伝票は出荷日とあわせて 1 つに決まるため |
| 5 章 計算の前提(製造量・容積割増・練量は 0 より大きい) | 製造量・容積割増・練量のどれかが 0 の伝票は、印字記録の画面と PDF で、その伝票を示して止める(409)。割り算が成り立たないため。DB には 0 も入れられる。納入書は止めない |
| 5.4 バッチ 5 つで 0.8 倍 | 0.8 は縮小の下限。必要な縮みが 0.8 より小さければ 0.8 で止め、入らない分はブロックの切れ目で次のページへ送る(`TATE_BAIRITSU_MIN`) |
| 4.2 当日累計バッチ数の重なり | 入力の誤り(422)として、次の番号を示して止める。`kyogo`(409)ではない。`BEGIN IMMEDIATE` の中で調べ、一意制約が最後の守り |
| 6.5 PDF の応答(セキュリティのヘッダー) | `object-src 'none'` を付けない(付けると、ブラウザーの PDF 表示が iframe の中で止まることがある)。HTML の画面は付けたまま |
| 1.4 `pdf/*-draw.ts`、`pdf/fonts/` | `pdf/draw.ts`、`render.ts`、`ops.ts`、`*-layout.ts`。フォントは `assets/fonts/ipag.ttf`(出どころと SHA-256 は `NOTICE`) |
| 1.4 `test/integration/`、`test/e2e/`(Playwright) | HTTP の結合テストは `test/web/` と `test/usecase/`。通しの確認(P8)は Playwright を入れず、HTTP だけで通す `test/e2e/`(`npm run check` の中と `npm run test:e2e`)。ブラウザーの画面の動きは確かめていない |
| 9 章 P8 の 2 つ目(本番の旧 DB の写しでの予行) | 未実施。サンプル DB(`legacy-shukka/publish/shukka.db`)での移行と通しの確認だけ済み。10 章 No.11 のまま |
| (新規) | `.npmrc` に `ignore-scripts=true`。`better-sqlite3` は組み込み済みバイナリを同梱しているのに、`npm ci` が `binding.gyp` を見て作り直そうとし、C++ のビルド環境がない PC で失敗するため |

## 0. この文書の読み方

### 0.1 根拠の書き方

根拠は次の略号で書く。

| 略号 | 文書 |
|---|---|
| `01` | `docs/legacy-analysis/01-shukka.md`（出荷領域） |
| `02` | `docs/legacy-analysis/02-master-and-schema.md`（マスタと DB） |
| `03` | `docs/legacy-analysis/03-report.md`（帳票） |

例えば `01 R-Y05` は 01 のルール R-Y05、`02 §2.4` は 02 の 2.4 節を指す。旧ソースを直接見た所は `src/LegacyShukka/` からの相対パスと行で書く。

- 「推測」は、根拠の文書にもコードにも書いていない前提を置いた所に付ける。
- 「要確認」は、業務側の判断がないと決められない所に付ける。設計は暫定の案で進め、答えが出たら直す。

### 0.2 確定済みの決定（この文書では覆さない）

1. 技術は TypeScript、Node.js、SQLite、decimal ライブラリ、サーバー側の PDF 生成。
2. 出荷指示配合値（`T_YOTEI_SHIJI`）の入力画面は作らない。
3. 発行した帳票は保存しない。印刷のたびに、今のマスタと実績から作り直す（旧と同じ。`03 §4.2`）。
4. 合否判定基準（6 材料）と差の小数桁はシステム全体の設定にする。変更できるのは管理者だけ。帳票の出力条件画面で入れた値はその出力にだけ使い、プレビューで保存しない。
5. 丸めは四捨五入（0.5 は 0 から遠い方へ）。計算はすべて decimal で行い、中間値は丸めない。JavaScript の `Number` と偶数丸めは使わない。

---

## 1. アーキテクチャ

### 1.1 全体の形

1 台のサーバーで動く Node.js のプロセス 1 つが、HTML の画面と PDF を返す。ブラウザーは画面を表示してフォームを送るだけで、業務ルールを持たない。

```
ブラウザー ──HTTP──> Node.js プロセス（1 つ）
                       ├─ web/      ルーティング、フォームの検証（境界）、HTML の生成
                       ├─ usecase/  1 操作 ＝ 1 トランザクション。SQL はここだけに書く
                       ├─ domain/   純粋関数と型。採番の規則、入力の規則、帳票の計算
                       ├─ pdf/      紙面の組み立て（純粋）と描画
                       └─ db/       接続、スキーマ、行を型に変える関数
                                      │
                                   SQLite（WAL、1 ファイル）
```

- 画面はサーバーで HTML を作って返す（SPA にしない）。画面は 12 前後のフォームと一覧で、入力の正はサーバーの検証だけだからである（`01 §4.1.5`）。ブラウザーの JavaScript は、未保存の入力の警告と PDF の埋め込みだけに使う。
- プロセスは 1 つにする。SQLite への書き込みは 1 本に並ぶので、採番の排他が単純になる（4 章）。
- 帳票はサーバーで PDF を作り、ブラウザーの PDF 表示に渡す。プレビューと印刷は同じ PDF なので、ブラウザーの余白や改ページで紙面がずれない（`03 §4.4.2`、`03 §4.4.5`）。

### 1.2 採用するライブラリ

| 用途 | 採用 | 理由 | 比べたもの |
|---|---|---|---|
| Web フレームワーク | **Hono**（`@hono/node-server`） | 小さく、TypeScript の型が最初から付く。`hono/jsx` でサーバー側の HTML をビルドなしで書ける。`app.request()` でネットワークなしに HTTP のテストが書ける。CSRF とクッキーの部品が同梱されている | Express は型が別パッケージで、非同期のエラー処理を自分で書く。Fastify はプラグインの仕組みがこの規模には大きい |
| SQLite | **better-sqlite3** | 同期 API なので、1 つのトランザクションの中で別のリクエストが割り込まない。`transaction(fn).immediate()` で `BEGIN IMMEDIATE` を書ける | `node:sqlite` は Node.js の版によって安定版でない（推測。採用時に確認する） |
| decimal | **decimal.js** | 有効桁数で精度を決める方式が .NET の `decimal` に近い。丸めの方式 `ROUND_HALF_UP` は「0.5 は 0 から遠い方へ」で、旧の `MidpointRounding.AwayFromZero` と同じ（`src/LegacyShukka/Common/Marume.cs:9-17`） | big.js は割り算の桁を小数点以下の桁数で決めるので、桁の大きい値と小さい値で精度が変わる |
| PDF | **pdfkit** | 座標で描く。旧の帳票は 1/100 インチの座標で描いているので、座標をそのまま写せる（`03 §1.5`）。文字幅を測る関数があり、セルに入らない文字を縮める処理が書ける（`03 §4.4.3`） | HTML から Chromium で PDF にする方式は、改ページをブラウザーに任せることになる（`03 §4.4.2`）。Chromium の配布も重い |
| テスト | **Vitest**、E2E は **Playwright** | TypeScript をそのまま動かせる | |

入力の検証には検証ライブラリ（zod など）を入れない。フォームの値はすべて文字列で、検証の規則は `domain/` の parse 関数が持つ。ライブラリを挟むと規則の置き場所が 2 つになる。

### 1.3 層の決まり

| 層 | してよいこと | してはいけないこと | 強制する方法 |
|---|---|---|---|
| `domain/` | 純粋な計算、型、規則 | DB、HTTP、時計、ファイルを触る | ESLint の `no-restricted-imports` で `better-sqlite3`、`hono`、`node:*`、`../db`、`../usecase` の import を禁止する |
| `domain/` の計算 | `Dec` の関数だけで計算する | `Number` での小数計算、`Math.round`、`toFixed` | `Dec` は数値型でないので、`a * b` は型エラーになる。ESLint の `no-restricted-syntax` で `Math.round` と `parseFloat` を禁止する |
| `web/` | フォームの文字列を parse して型付きの入力にする。結果を HTML にする | 業務ルールを書く。SQL を書く | レビュー |
| `usecase/` | トランザクションを開く。SQL を書く。`domain/` を呼ぶ | HTML を作る | レビュー |
| `db/` | 接続、スキーマの適用、DB の行を型に変える parse | 業務ルール | レビュー |

境界での検証は 2 か所にある。1 つはフォームの文字列を型にする所（`web/forms/`）、もう 1 つは DB の行を型にする所（`db/rows.ts`）。内側の層は型を信じ、同じ検証を繰り返さない。

### 1.4 ディレクトリ構成

```
new-shukka-pstack/
├─ package.json / tsconfig.json（strict）/ eslint.config.js / vitest.config.ts
├─ src/
│  ├─ domain/
│  │  ├─ decimal.ts          Dec 型。decimal.js を import してよいのはこのファイルだけ
│  │  ├─ primitives.ts       ブランド型と parse 関数（出荷日、時刻、コード、番号）
│  │  ├─ zairyo-kbn.ts       材料区分の表（名前、記号の頭、本数の上限、表面水率の有無）
│  │  ├─ shukka-key.ts       予定・伝票・バッチのキーと表示文字列（001-01 など）
│  │  ├─ saiban.ts           採番の規則（最大＋1 と上限）
│  │  ├─ haigo-hanei.ts      配合表単位量への反映（02 §3.3）
│  │  ├─ rules/              画面ごとの入力規則（予定、実績、動荷重、マスタ）
│  │  ├─ tanniryo/           単位量計量印字記録の計算（列の割り付け、順算、判定、逆算、書式）
│  │  └─ nonyusho/           納入書の組み立て
│  ├─ usecase/               keiyaku.ts, haigo.ts, bin.ts, settei.ts, yotei.ts, jisseki.ts, dokaju.ts, report.ts, auth.ts
│  ├─ db/                    connection.ts, schema.sql, apply-schema.ts, rows.ts
│  ├─ pdf/                   tanniryo-layout.ts（純粋）, tanniryo-draw.ts, nonyusho-layout.ts, nonyusho-draw.ts, fonts/
│  └─ web/                   server.ts, auth.ts, routes/, forms/, views/, public/（小さな JS と CSS）
├─ tools/
│  ├─ migrate-legacy.ts      旧 DB を読み取り専用で開き、新 DB を作る
│  └─ add-user.ts            利用者を足す（最初の版は画面を作らない）
└─ test/
   ├─ golden/                旧サンプル伝票の期待値
   ├─ integration/           app.request() で HTTP からテストする
   └─ e2e/                   Playwright
```

---

## 2. DB スキーマ

### 2.1 決めたこと

| 項目 | 決定 | 理由・根拠 |
|---|---|---|
| キー | 業務のキー（出荷日＋出荷No＋枝番など）をそのまま主キーにする | キーの値は登録後に変わらない（`01 R-Y06`、`01 R-J07`、バッチは `01 §1.3` の手順 3）。一意の規則がすべて出荷日の範囲で決まり、業務のキーなら制約にそのまま書ける。旧 DB から値を写すだけで移行できる |
| 外部キー | すべての参照に付ける。接続ごとに `PRAGMA foreign_keys = ON` | 旧は外部キーがなく、削除のチェックを画面のコードで守っていた（`02 §2.1`、`02 §6.1`）。ビンの削除が出荷指示配合値を見ていない穴もある（`02 §2.4`） |
| 削除の動き | 子があれば削除させない（`RESTRICT`）。ただし配合の単位量と予定の出荷指示配合値は親といっしょに消す（`CASCADE`）。バッチの明細もバッチといっしょに消す | 旧と同じ動き（`02 §2.4` の表、`02 H-16`、`01 R-Y07`、`01 R-D13`） |
| 一意制約 | `(出荷日, 当日伝票累計台数)` と `(出荷日, 当日累計バッチ数)` を一意にする。`(出荷日, 出荷No, 配合)` も一意にする | 旧はアプリのチェックだけで守り、DB では重なりえた（`01 §4.2.3`、`01 §4.3`）。同じ日・契約・配合の予定は 1 件（`01 R-Y05`） |
| 採番 | `BEGIN IMMEDIATE` のトランザクションの中で最大＋1 を読み、一意制約を最後の守りにする | 4 章 |
| 排他 | 更新するすべての行に `version INTEGER` を持たせ、楽観ロックにする | 旧は最後に書いた人の値が残る（`02 §6.13`、`01 §4.3`）。7 章 |
| 無効フラグ | 契約と配合に `yuko`（1 有効、0 無効）を足す。ビンは今の `SHIYO_FLG` を `shiyo` として残す | 旧は使われた契約・配合を消せず、「使わない」状態も持てない（`02 §6.12`）。無効にした契約・配合は新しい予定の選択肢から外すだけで、登録済みの予定と帳票にはそのまま出る |
| コードの大文字小文字 | 契約コード、配合番号、ビン記号は大文字にそろえて保存する。境界の parse で大文字にし、DB の `CHECK (c = upper(c))` で守る | 旧は `K001` と `k001` を両方登録できると見られる（`02 §6.7`）。コード欄は大文字小文字を無視して探す（`01 R-C04`）。ビン記号は大文字小文字を区別せずに重複を禁じている（`02 B-4`） |
| 小数の保存 | `TEXT` に 10 進の文字で入れる（指数なし、符号なし）。入力した文字のまま保存する | `REAL` は 2 進なので使わない。旧と同じ形なので移行で値が変わらない（`02 §2.1`）。表示の桁は「ビンの桁と、値の末尾の 0 を除いた小数桁の大きい方」で決まり、保存した文字の桁数は使わない（`src/LegacyShukka/Common/NyuryokuCheck.cs:111-137`）。そのため `4.5` と `4.50` の違いはどの画面にも帳票にも出ない |
| SQL での小数の扱い | SQL の中で小数を比べたり集計したりしない。計算はすべて `domain/` の `Dec` で行う | 旧は `CAST(列 AS NUMERIC)` に頼っていた（`01 §2.5`）。バッチの値を見出しの表に分けたので、数値の最大を SQL で取る場面（`01 R-D15`）がなくなる |
| 空の文字列 | 任意の文字列は `NOT NULL DEFAULT ''`。任意の整数と小数は `NULL` | 旧と同じ表し方（`02 §2.1`）。「空」の表し方を 1 つにする |
| 型の強制 | すべての表を `STRICT` にする | SQLite は既定では列の型を強制しない |

### 2.2 2 つの案の比較

設計の分かれ目は 2 つあった。

**出荷No と契約の関係。** 旧は「同じ日・同じ契約は 1 つの出荷No にまとめる」をアプリの採番だけで守り、不整合のときは最小の番号に寄せる（`01 R-Y01` の補足、`01 §4.2.1`）。

- 案 A は、旧と同じく `t_yotei` に契約コードを持たせ、アプリで守る。表は少ないが、1 つの契約が 2 つの出荷No を持つ状態を DB が許す。
- 案 B は、出荷No を「出荷日 × 契約」の表 `t_shukka` にし、`UNIQUE (shukka_bi, keiyaku_cd)` を付ける。予定は `t_shukka` の子になる。

**案 B を採る。** 不整合の状態を DB が作らせないので、最小の番号に寄せる分岐が要らない。`01 R-Y05` も `UNIQUE (shukka_bi, shukka_no, haigo_no)` という普通の一意制約になる。出荷No の最後の予定を消したときは `t_shukka` の行も消す。これで「最大＋1」の振り方が旧と同じになる（`01 R-Y04`）。

**動荷重の形。** 旧の `T_DOKAJU` は 1 行が「バッチ × ビン」で、バッチ単位の値（当日累計バッチ数、計量時刻、練量）をビンの行ごとに重ねて持つ（`02 §2.3`、`01 §4.2.4`）。

- 案 A は、旧の形のまま残す。
- 案 B は、バッチの見出し `t_batch` と明細 `t_batch_meisai` に分ける。

**案 B を採る。** 行ごとに値が違う状態（`01 R-D15`）を作れなくなる。当日累計バッチ数の一意制約もバッチの見出しに 1 つ付ければ済む。

キーについても、連番の代理キー（`id INTEGER`）を全表に付ける案を考えた。外部キーは 1 列で済むが、出荷日が親子で食い違わないよう複合の外部キーを別に張る必要がある。業務のキーは変わらないので、代理キーは採らない。

### 2.3 DDL

`src/db/schema.sql` に置く内容。次の 4 つは記法で、`schema.sql` には式を書き下す。

- `DEC(c)` は `c GLOB '[0-9]*' AND c NOT GLOB '*[^0-9.]*' AND c NOT GLOB '*.' AND c NOT GLOB '*.*.*'`（`^[0-9]+(\.[0-9]+)?$` と同じ）
- `YMD(c)` は `c GLOB '20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(c) IS c`（`date()` は不正な日付で NULL を返し、CHECK は NULL を通すため `= c` ではなく `IS c`。P0 で '2026-13-01' などが通る穴として判明）（年 2000〜2099。`01 R-C03`）
- `HM(c)` は `c GLOB '[0-2][0-9]:[0-5][0-9]' AND c <= '23:59'`（`01 R-C03`）
- `CODE(c, n)` は `c = upper(c) AND length(c) BETWEEN 1 AND n AND c NOT GLOB '*[^0-9A-Z-]*'`（`02 K-3`）

数値の範囲（予定数量は整数 3 桁・小数 2 桁で 0 より大きい、など）は `domain/` の parse が守る。DB は形だけを守る。

```sql
-- ===== マスタ =====

CREATE TABLE m_keiyaku (
	keiyaku_cd   TEXT    NOT NULL PRIMARY KEY CHECK (CODE(keiyaku_cd, 10)),
	sekosha_mei  TEXT    NOT NULL CHECK (sekosha_mei <> ''),
	genba_mei    TEXT    NOT NULL CHECK (genba_mei <> ''),
	genba_jusho  TEXT    NOT NULL DEFAULT '',
	tel          TEXT    NOT NULL DEFAULT '' CHECK (tel NOT GLOB '*[^0-9-]*'),
	biko         TEXT    NOT NULL DEFAULT '',
	yuko         INTEGER NOT NULL DEFAULT 1 CHECK (yuko IN (0, 1)),
	version      INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE m_haigo (
	haigo_no          TEXT    NOT NULL PRIMARY KEY CHECK (CODE(haigo_no, 10)),
	yobikata          TEXT    NOT NULL CHECK (yobikata <> ''),
	yobi_kyodo        INTEGER CHECK (yobi_kyodo BETWEEN 0 AND 999),
	slump             INTEGER CHECK (slump BETWEEN 0 AND 999),
	saidai_sunpo      INTEGER CHECK (saidai_sunpo BETWEEN 0 AND 999),
	cement_shurui     TEXT    NOT NULL DEFAULT '',
	yoseki_warimashi  TEXT    NOT NULL CHECK (DEC(yoseki_warimashi)),
	biko              TEXT    NOT NULL DEFAULT '',
	saikotsuzai_ritsu TEXT    CHECK (saikotsuzai_ritsu IS NULL OR DEC(saikotsuzai_ritsu)),
	yuko              INTEGER NOT NULL DEFAULT 1 CHECK (yuko IN (0, 1)),
	version           INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE m_bin (
	bin_no      INTEGER NOT NULL PRIMARY KEY CHECK (bin_no BETWEEN 1 AND 13),
	zairyo_kbn  INTEGER NOT NULL CHECK (zairyo_kbn BETWEEN 1 AND 6),
	zairyo_mei  TEXT    NOT NULL CHECK (zairyo_mei <> ''),
	keiryo_keta INTEGER NOT NULL CHECK (keiryo_keta BETWEEN 0 AND 4),
	shiyo       INTEGER NOT NULL DEFAULT 1 CHECK (shiyo IN (0, 1)),
	bin_kigo    TEXT    NOT NULL UNIQUE CHECK (bin_kigo = upper(bin_kigo)
	                      AND length(bin_kigo) BETWEEN 1 AND 5
	                      AND bin_kigo NOT GLOB '*[^0-9A-Z]*'),
	version     INTEGER NOT NULL DEFAULT 1
) STRICT;

-- 配合の単位量。配合の version で排他するので、この表は version を持たない
CREATE TABLE m_haigo_tanni (
	haigo_no      TEXT    NOT NULL REFERENCES m_haigo (haigo_no) ON DELETE CASCADE,
	bin_no        INTEGER NOT NULL REFERENCES m_bin (bin_no) ON DELETE RESTRICT,
	haigo_ryo     TEXT CHECK (haigo_ryo IS NULL OR DEC(haigo_ryo)),
	tanni_ryo     TEXT CHECK (tanni_ryo IS NULL OR DEC(tanni_ryo)),
	kongo_hiritsu TEXT CHECK (kongo_hiritsu IS NULL OR DEC(kongo_hiritsu)),
	PRIMARY KEY (haigo_no, bin_no),
	CHECK (haigo_ryo IS NOT NULL OR tanni_ryo IS NOT NULL OR kongo_hiritsu IS NOT NULL)
) STRICT;
CREATE INDEX ix_haigo_tanni_bin ON m_haigo_tanni (bin_no);

-- システム全体の設定。行は 1 つだけ
CREATE TABLE m_settei (
	id             INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
	kaisha_mei     TEXT    NOT NULL DEFAULT '',
	kojo_mei       TEXT    NOT NULL DEFAULT '',
	hantei_kijun_1 TEXT    NOT NULL CHECK (DEC(hantei_kijun_1)),  -- セメント
	hantei_kijun_2 TEXT    NOT NULL CHECK (DEC(hantei_kijun_2)),  -- 混和材
	hantei_kijun_3 TEXT    NOT NULL CHECK (DEC(hantei_kijun_3)),  -- 水
	hantei_kijun_4 TEXT    NOT NULL CHECK (DEC(hantei_kijun_4)),  -- 細骨材
	hantei_kijun_5 TEXT    NOT NULL CHECK (DEC(hantei_kijun_5)),  -- 粗骨材
	hantei_kijun_6 TEXT    NOT NULL CHECK (DEC(hantei_kijun_6)),  -- 混和剤
	sa_keta        INTEGER NOT NULL CHECK (sa_keta BETWEEN 0 AND 2),
	version        INTEGER NOT NULL DEFAULT 1
) STRICT;

-- ===== 取引 =====

-- 出荷No。出荷日ごとに契約 1 つにつき 1 つ（01 R-Y01, R-Y02）
CREATE TABLE t_shukka (
	shukka_bi  TEXT    NOT NULL CHECK (YMD(shukka_bi)),
	shukka_no  INTEGER NOT NULL CHECK (shukka_no BETWEEN 1 AND 999),
	keiyaku_cd TEXT    NOT NULL REFERENCES m_keiyaku (keiyaku_cd) ON DELETE RESTRICT,
	PRIMARY KEY (shukka_bi, shukka_no),
	UNIQUE (shukka_bi, keiyaku_cd)
) STRICT;
CREATE INDEX ix_shukka_keiyaku ON t_shukka (keiyaku_cd);

CREATE TABLE t_yotei (
	shukka_bi     TEXT    NOT NULL,
	shukka_no     INTEGER NOT NULL,
	edaban        INTEGER NOT NULL CHECK (edaban BETWEEN 1 AND 99),
	haigo_no      TEXT    NOT NULL REFERENCES m_haigo (haigo_no) ON DELETE RESTRICT,
	yotei_suryo   TEXT    NOT NULL CHECK (DEC(yotei_suryo)),
	kaishi_jikoku TEXT    NOT NULL CHECK (HM(kaishi_jikoku)),
	biko          TEXT    NOT NULL DEFAULT '',
	version       INTEGER NOT NULL DEFAULT 1,
	PRIMARY KEY (shukka_bi, shukka_no, edaban),
	UNIQUE (shukka_bi, shukka_no, haigo_no),
	FOREIGN KEY (shukka_bi, shukka_no) REFERENCES t_shukka (shukka_bi, shukka_no) ON DELETE RESTRICT
) STRICT;
CREATE INDEX ix_yotei_haigo ON t_yotei (haigo_no);

-- 出荷指示配合値。入力画面なし（2.5 節）
CREATE TABLE t_yotei_shiji (
	shukka_bi TEXT    NOT NULL,
	shukka_no INTEGER NOT NULL,
	edaban    INTEGER NOT NULL,
	bin_no    INTEGER NOT NULL REFERENCES m_bin (bin_no) ON DELETE RESTRICT,
	shiji_ryo TEXT    NOT NULL CHECK (DEC(shiji_ryo)),
	PRIMARY KEY (shukka_bi, shukka_no, edaban, bin_no),
	FOREIGN KEY (shukka_bi, shukka_no, edaban)
		REFERENCES t_yotei (shukka_bi, shukka_no, edaban) ON DELETE CASCADE
) STRICT;
CREATE INDEX ix_yotei_shiji_bin ON t_yotei_shiji (bin_no);

-- 出荷実績（伝票）。契約と配合は予定から引く（写さない）
CREATE TABLE t_jisseki (
	shukka_bi            TEXT    NOT NULL,
	shukka_no            INTEGER NOT NULL,
	edaban               INTEGER NOT NULL,
	ruikei_daisu         INTEGER NOT NULL CHECK (ruikei_daisu >= 1),
	tojitsu_ruikei_daisu INTEGER NOT NULL CHECK (tojitsu_ruikei_daisu >= 1),
	sha_ban              TEXT    NOT NULL CHECK (sha_ban <> ''),
	seizo_ryo            TEXT    NOT NULL CHECK (DEC(seizo_ryo)),
	hatsu_jikoku         TEXT    NOT NULL CHECK (HM(hatsu_jikoku)),
	version              INTEGER NOT NULL DEFAULT 1,
	PRIMARY KEY (shukka_bi, shukka_no, edaban, ruikei_daisu),
	UNIQUE (shukka_bi, tojitsu_ruikei_daisu),
	FOREIGN KEY (shukka_bi, shukka_no, edaban)
		REFERENCES t_yotei (shukka_bi, shukka_no, edaban) ON DELETE RESTRICT
) STRICT;

-- 動荷重のバッチ（見出し）
CREATE TABLE t_batch (
	shukka_bi       TEXT    NOT NULL,
	shukka_no       INTEGER NOT NULL,
	edaban          INTEGER NOT NULL,
	ruikei_daisu    INTEGER NOT NULL,
	batch_no        INTEGER NOT NULL CHECK (batch_no BETWEEN 1 AND 99),
	ruikei_batch_no INTEGER NOT NULL CHECK (ruikei_batch_no BETWEEN 1 AND 999),
	keiryo_jikoku   TEXT    CHECK (keiryo_jikoku IS NULL OR HM(keiryo_jikoku)),  -- NULL は旧データだけ（2.6 節）
	neri_ryo        TEXT    NOT NULL CHECK (DEC(neri_ryo)),
	version         INTEGER NOT NULL DEFAULT 1,
	PRIMARY KEY (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no),
	UNIQUE (shukka_bi, ruikei_batch_no),
	FOREIGN KEY (shukka_bi, shukka_no, edaban, ruikei_daisu)
		REFERENCES t_jisseki (shukka_bi, shukka_no, edaban, ruikei_daisu) ON DELETE RESTRICT
) STRICT;

-- 動荷重の明細（バッチ × ビン）。設定値と計量値の両方がある行だけを持つ（01 R-D06, R-D10）
CREATE TABLE t_batch_meisai (
	shukka_bi       TEXT    NOT NULL,
	shukka_no       INTEGER NOT NULL,
	edaban          INTEGER NOT NULL,
	ruikei_daisu    INTEGER NOT NULL,
	batch_no        INTEGER NOT NULL,
	bin_no          INTEGER NOT NULL REFERENCES m_bin (bin_no) ON DELETE RESTRICT,
	settei_chi      TEXT    NOT NULL CHECK (DEC(settei_chi)),
	keiryo_chi      TEXT    NOT NULL CHECK (DEC(keiryo_chi)),
	hyomensui_ritsu TEXT    CHECK (hyomensui_ritsu IS NULL OR DEC(hyomensui_ritsu)),
	PRIMARY KEY (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no, bin_no),
	FOREIGN KEY (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no)
		REFERENCES t_batch (shukka_bi, shukka_no, edaban, ruikei_daisu, batch_no) ON DELETE CASCADE
) STRICT;
CREATE INDEX ix_batch_meisai_bin ON t_batch_meisai (bin_no);

-- ===== 認証 =====

CREATE TABLE m_user (
	user_id        INTEGER NOT NULL PRIMARY KEY,
	login_id       TEXT    NOT NULL UNIQUE CHECK (login_id <> ''),
	shimei         TEXT    NOT NULL CHECK (shimei <> ''),
	password_hash  TEXT    NOT NULL,                -- scrypt。塩と係数を含む文字列
	role           TEXT    NOT NULL CHECK (role IN ('kanri', 'ippan')),
	yuko           INTEGER NOT NULL DEFAULT 1 CHECK (yuko IN (0, 1)),
	login_shippai  INTEGER NOT NULL DEFAULT 0,
	lock_made      TEXT,                            -- ISO 8601。ロック中だけ値がある
	version        INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE t_session (
	token_hash TEXT    NOT NULL PRIMARY KEY,         -- クッキーの値の SHA-256。値そのものは保存しない
	user_id    INTEGER NOT NULL REFERENCES m_user (user_id) ON DELETE CASCADE,
	kigen      TEXT    NOT NULL                      -- ISO 8601
) STRICT;
```

スキーマの版は `PRAGMA user_version` で持つ。表を足すときは `db/apply-schema.ts` が版を見て差分を流す。

接続を開くたびに次を実行する。

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;   -- 品質記録なので、電源断で最後のトランザクションを失わない側を選ぶ
PRAGMA busy_timeout = 5000;
```

### 2.4 旧 9 表からの変更点

| 旧 | 新 | 変更 | 理由 |
|---|---|---|---|
| `M_KEIYAKU` | `m_keiyaku` | `yuko` と `version` を足す。コードは大文字。施工者名と現場名を `NOT NULL` に | 2.1 節の無効フラグ、排他、大文字小文字。画面では必須（`02 K-4`） |
| `M_HAIGO` | `m_haigo` | `yuko` と `version` を足す。容積割増を `NOT NULL` に | 容積割増は必須（`02 H-3`）。null のときの計算の分岐（`03 R-T11`、`R-T27`、`R-T33`）が要らなくなる |
| `M_HAIGO_TANNI` | `m_haigo_tanni` | 外部キー。全部 `NULL` の行を禁じる | 全部空欄の行は持たない決まり（`02 H-13`） |
| `M_BIN` | `m_bin` | `SHIYO_FLG` を `shiyo` に。`BIN_KIGO` を `NOT NULL UNIQUE`、大文字に。`version` を足す | `02 B-3`、`02 B-4` |
| `M_SETTEI` | `m_settei` | キーと値の表をやめ、型の付いた 1 行の表にする | 基準がない、または数値でないときに 0 として扱う動き（`03 R-T17`）を、状態ごと作れなくする。会社名・工場名も同じ表に置き、管理者が画面で直せるようにする（`02 §6.14`） |
| `T_YOTEI` | `t_shukka` ＋ `t_yotei` | 契約を `t_shukka` に移す | 2.2 節 |
| `T_YOTEI_SHIJI` | `t_yotei_shiji` | 外部キー。`SHIJI_RYO` を `NOT NULL` に | 旧は「行がない」と「NULL」が同じ意味（`03 R-T19`）。表し方を「行がない」の 1 つにする |
| `T_JISSEKI` | `t_jisseki` | 写していた契約コードと配合番号の列を消す。当日伝票累計台数を `NOT NULL UNIQUE` に | 予定の契約と配合は登録後に変わらない（`01 R-Y06`）ので、結合で同じ値が取れる。写しがなければ食い違わない（`02 §6.10`） |
| `T_DOKAJU` | `t_batch` ＋ `t_batch_meisai` | バッチの値を見出しに分ける | 2.2 節 |
| （なし） | `m_user`、`t_session` | 足す | 7 章 |

### 2.5 出荷指示配合値（`t_yotei_shiji`）の扱い

**決定。データは「旧 DB からの移行（1 回）」と「開発・テスト用のシード」だけで入れる。取込の画面やコマンドは作らない。**

- 表は残す。帳票の順算が読むからである（`03 R-T19`）。
- 値の出所は次の 2 つだけになる。
  1. 本番は、旧 DB の `T_YOTEI_SHIJI` の行を移行で写したもの。`SHIJI_RYO` が `NULL` の行は写さない。旧の帳票はその行を「行がない」と同じに扱うので、結果は変わらない（`03 §1.7` の `SHIJI_RYO IS NOT NULL`）。
  2. 開発とテストは、旧サンプルと同じ 2 行（2026-12-01 の予定 001-01 の水 173.0、ビン 4 の 335）。`02 §5.3`、`src/LegacyShukka/Common/DbInitSample.cs:224-237`。
- 移行の後は、新しい行が増えない。予定を消すと、その予定の行は `ON DELETE CASCADE` で消える（`01 R-Y07`）。
- 帳票の順算は「行があればその値、なければ配合計画値（`m_haigo_tanni.tanni_ryo`）」を使う（`03 R-T19`）。帳票の画面にはどちらの値を使ったかを出さない（旧と同じ）。
- 理由。旧にも入力画面がなく、書き込むのはサンプルの作成と予定の削除だけである（`01 §4.5.1`）。運用で誰がどこから入れているか分からないまま取込の仕組みを作ると、形を外すおそれがある。
- **要確認**。本番の旧 DB に `T_YOTEI_SHIJI` の行があるか。あれば、誰がどうやって入れたのか。運用で入れる必要があるなら、CSV の取込を後の版で足す。

### 2.6 旧 DB からの移行

`tools/migrate-legacy.ts` は旧 DB を読み取り専用で開き、新しい DB ファイルを作る。旧 DB は書き換えない。作るファイルは毎回新しくするので、何度流しても同じ結果になる。

移す前に次を数え、1 件でもあれば移行を止めて一覧を出す。止めたものは業務側に直し方を聞く（**要確認**）。

1. 親のない子。予定のない伝票、伝票のない動荷重、マスタにない契約・配合・ビン、出荷指示配合値の参照先のないビン（`01 §4.4`、`02 §2.4`、`02 §6.1`）。
2. 数値にならない小数の文字と、指数・桁区切りの付いた文字（`01 §4.4`、`03 §4.1.6`）。指数と桁区切りは、値を変えずに 10 進の文字へ直せるなら直す。
3. 大文字にすると重なるコード（`K001` と `k001` など）。
4. 当日伝票累計台数と当日累計バッチ数の重なり（`01 §4.2.3`、`01 R-D04` の例外）。
5. 同じ日・同じ契約で出荷No が 2 つ以上ある予定（`01 R-Y01` の補足）。
6. 伝票の写しの契約・配合が予定と違うもの。
7. 必須の値の空き。製造量、練量、発時刻、開始時刻、車番。設定値だけ、または計量値だけのビンの行。表面水率だけのビンの行。
8. `_KYU` と `_IKO` の表。移さない（`02 §6.11`）。`T_DOKAJU_KYU` に行があれば件数だけ出す。

止めずに直すものは次の 2 つ。

- バッチの値がビンの行ごとに違うとき（`01 R-D15`）。計量時刻は最大、練量は数値として最大、当日累計バッチ数は最大を取る。旧の画面と同じ読み方なので、利用者が見ていた値と同じになる。空の計量時刻は `NULL` にする。
- 設定のキーがないとき。旧の既定値（基準 1, 2, 1, 3, 3, 3、差の桁 0）で埋め、移行の記録に出す（`02 §2.2` の `M_SETTEI`）。

---

## 3. 型の設計

### 3.1 decimal のブランド型

```ts
// src/domain/decimal.ts。decimal.js を import してよいのはこのファイルだけ
declare const decBrand: unique symbol;
export type Dec = { readonly [decBrand]: true };   // 中身は Decimal。外からは四則演算できない

export function parseDec(text: string): Dec | null;   // ^[0-9]+(\.[0-9]+)?$ だけを受ける（01 R-C01）
export function dec(literal: string): Dec;            // 定数用。dec('1.015') のように文字列で書く
export function add(a: Dec, b: Dec): Dec;             // sub, mul, div も同じ形
export function sum(values: readonly Dec[]): Dec | null;   // 空なら null（03 R-T10）
export function round(a: Dec, keta: number): Dec;     // 0.5 は 0 から遠い方へ。結果の -0 は 0
export function cmp(a: Dec, b: Dec): -1 | 0 | 1;
export function isPositive(a: Dec): boolean;
export function toFixed(a: Dec, keta: number): string;    // 丸めてから固定小数。-0 は "0"（03 R-T34）
export function shosuKeta(a: Dec): number;            // 末尾の 0 を数えない小数桁（01 R-D07）
export function toText(a: Dec): string;               // DB に保存する文字
```

- `Dec` は数値型ではないので、`a * b` や `a + 1.015` は型エラーになる。`Number` が計算に紛れ込む道を型で塞ぐ。
- decimal.js の設定は `Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })` を 1 つだけ作る。`round` は丸めの方式を毎回引数で渡し、全体の設定に頼らない。
- 精度 40 桁は .NET の `decimal`（有効 28〜29 桁）より多い。割り算の末尾の桁が違っても、結果が変わるのは丸めの境目の 28 桁目にちょうど値が乗るときだけである（推測。その確率は無視できると見る）。

### 3.2 意味のある値のブランド型

フォームの文字列と DB の行は、次の parse 関数を通して初めて型になる。parse 関数は `domain/primitives.ts` の 1 か所にある。

| 型 | 中身 | 規則 | 根拠 |
|---|---|---|---|
| `ShukkaBi` | `string` | `yyyy-MM-dd`、年 2000〜2099。予定だけでなく、すべての日付の欄に同じ規則をかける | `01 R-C03`、`01 §4.1.3` |
| `Jikoku` | `string` | `HH:mm`、00:00〜23:59、時は 2 桁 | `01 R-C03` |
| `KeiyakuCd`、`HaigoNo` | `string` | 半角英数字とハイフン、10 文字以内、大文字にそろえる | `02 K-3`、2.1 節 |
| `BinKigo` | `string` | 半角英数字 1〜5 文字、大文字にそろえる | `02 B-3` |
| `BinNo` | `1 \| 2 \| … \| 13` | | `02 B-1` |
| `KeiryoKeta` | `0 \| 1 \| 2 \| 3 \| 4` | | `02 B-5` |
| `SaKeta` | `0 \| 1 \| 2` | | `03 §1.2` |
| `ShukkaNo` | `number` のブランド | 1〜999 | `01 R-Y03` |
| `Edaban` | `number` のブランド | 1〜99 | `01 R-Y03` |
| `RuikeiDaisu`、`TojitsuRuikeiDaisu` | `number` のブランド | 1 以上 | `01 §0.2` |
| `BatchNo` | `number` のブランド | 1〜99 | `01 R-D01` |
| `RuikeiBatchNo` | `number` のブランド | 1〜999 | `01 R-D02` |

量（kg、m³、%）は単位ごとに型を分けない。量を受け取るのは帳票の計算だけで、取り違えは 5 章の照合テストが落とすからである。

キーは型を重ねて作る。

```ts
type YoteiKey  = { shukkaBi: ShukkaBi; shukkaNo: ShukkaNo; edaban: Edaban };
type DenpyoKey = YoteiKey & { ruikeiDaisu: RuikeiDaisu };
type BatchKey  = DenpyoKey & { batchNo: BatchNo };
```

### 3.3 材料区分とビンの本数の上限

材料区分の性質は 1 つの表に置き、ほかの場所は表から引く。

```ts
// src/domain/zairyo-kbn.ts
export const ZAIRYO_KBN = {
	1: { mei: 'セメント', kigo: 'C',  maxBins: 1, hyomensui: false },
	2: { mei: '混和材',   kigo: 'F',  maxBins: 2, hyomensui: false },
	3: { mei: '水',       kigo: 'W',  maxBins: 1, hyomensui: false },
	4: { mei: '細骨材',   kigo: 'S',  maxBins: 3, hyomensui: true  },
	5: { mei: '粗骨材',   kigo: 'G',  maxBins: 3, hyomensui: true  },
	6: { mei: '混和剤',   kigo: 'AE', maxBins: 3, hyomensui: false },
} as const;
export type ZairyoKbn = keyof typeof ZAIRYO_KBN;               // 1 | 2 | 3 | 4 | 5 | 6
export type KotsuzaiKbn = 4 | 5;                               // 表面水率を持つ区分
```

- 根拠は `02 §2.5`、`src/LegacyShukka/Common/ZairyoKbn.cs`。上限の合計 13 はビン番号の範囲 1〜13 と同じで、帳票の列数から来ている（`02 §6.8`）。
- 合計が 13 であることは単体テストで確かめる。
- 区分ごとの本数の上限（未使用のビンも数える。`02 B-6`）は、ビンを保存するトランザクションの中で調べる。書き込みは `BEGIN IMMEDIATE` で 1 本に並ぶので、調べてから書くまでに別の書き込みは入らない。DB のトリガーにも同じ上限を書く案は、上限の持ち主が 2 つになるので採らない。

帳票の列は、区分ごとに長さの決まったタプルで表す。区分の上限を超える列は型の上で作れない。

```ts
type Slots<N extends 1 | 2 | 3, T> =
	N extends 1 ? [T | null] : N extends 2 ? [T | null, T | null] : [T | null, T | null, T | null];

// 列の割り付けの結果（03 R-T01〜R-T03）。15 列の並びはこの型から決まる
type RetsuWaritsuke = { [K in ZairyoKbn]: Slots<(typeof ZAIRYO_KBN)[K]['maxBins'], ReportBin> };
type ReportBin = { binNo: BinNo; kbn: ZairyoKbn; kigo: BinKigo; keta: KeiryoKeta };
```

### 3.4 動荷重の明細

保存する明細の行は、設定値と計量値を必ず両方持つ（`01 R-D06`、`R-D10`）。表面水率は骨材のビンだけが持つ（`01 R-D08`）。

```ts
type MeisaiRow =
	| { kind: 'kotsuzai'; binNo: BinNo; settei: Dec; keiryo: Dec; hyomensui: Dec | null }
	| { kind: 'sonota';   binNo: BinNo; settei: Dec; keiryo: Dec };

type NonEmpty<T> = readonly [T, ...T[]];

type BatchInput = {
	key: BatchKey;
	ruikeiBatchNo: RuikeiBatchNo;
	keiryoJikoku: Jikoku;            // 新しく書くときは必須（01 R-D05）
	neriRyo: Dec;                    // 0 より大きい（01 R-D05）
	meisai: NonEmpty<MeisaiRow>;     // 1 ビン以上（01 R-D06）
};
```

- `kind` は、parse するときのビンの材料区分で決める。DB の行を読むとき、表面水率があるのに今のビンが骨材でなければ、`sonota` として読み、表面水率を捨てる。帳票はその値を使わないからである（`03 R-T09`）。
- 読むときの `keiryoJikoku` は `Jikoku | null` にする。旧データに空の計量時刻があるため（`01 §4.2.10`）。

### 3.5 設定と帳票の条件

```ts
type HanteiKijun = { readonly [K in ZairyoKbn]: Dec };   // 6 材料すべてが必ずある

type Settei = {
	kaishaMei: string; kojoMei: string;
	hanteiKijun: HanteiKijun; saKeta: SaKeta; version: number;
};

// 出力条件画面の値。この出力にだけ使い、保存しない
type TanniryoJoken = {
	shukkaBiFrom: ShukkaBi; shukkaBiTo: ShukkaBi;
	shukkaNoFrom: ShukkaNoPrefix | null; shukkaNoTo: ShukkaNoPrefix | null;
	hanteiKijun: HanteiKijun; saKeta: SaKeta; kijunInji: boolean;
};
// 001、001-01、001-01-02 のどれか（03 §1.2）。比べるときは数字の組で比べる（8 章の No.14）
type ShukkaNoPrefix =
	| { shukkaNo: ShukkaNo }
	| { shukkaNo: ShukkaNo; edaban: Edaban }
	| { shukkaNo: ShukkaNo; edaban: Edaban; ruikeiDaisu: RuikeiDaisu };
```

`HanteiKijun` は 6 区分すべてのキーを持つ型なので、「基準がないから 0」という状態（`03 R-T17`）は作れない。

### 3.6 状態

予定と伝票の状態は列に持たない。子があるかで決まる（`01 §2.6`）。一覧を読むときに子の件数を数え、次の型にする。

```ts
type YoteiJotai  = { kind: 'jisseki_nashi' } | { kind: 'jisseki_ari'; kensu: number };   // 削除できるのは前者だけ（01 R-Y07）
type DenpyoJotai = { kind: 'batch_nashi' }   | { kind: 'batch_ari'; kensu: number };     // 同上（01 R-J08）
```

画面のモード（新規・更新・空）も状態の列や真偽値で持たない。URL で決める（6.3 節）。新規は `GET /shukka/yotei?bi=…`、更新は `GET /shukka/yotei?bi=…&yotei=001-01` である。旧の `_isShinki` と `_sentakuKey` を合わせる必要がなくなる（`01 §2.6` の画面のモード）。

usecase の結果は次の形に統一する。

```ts
type Kekka<T> =
	| { ok: true; value: T }
	| { ok: false; error:
		| { kind: 'nyuryoku'; errors: FieldError[] }   // 入力の誤り
		| { kind: 'nai' }                               // 対象がない（ほかの人が消した）
		| { kind: 'kyogo' }                             // version が合わない（ほかの人が先に直した）
		| { kind: 'kinshi'; message: string } };        // 子があるので消せない、上限を超えた、など
```

---

## 4. 採番

### 4.1 共通の方法

1. 新規登録の usecase は、`db.transaction(fn).immediate()` で `BEGIN IMMEDIATE` を開く。SQLite はこの時点で書き込みのロックを取るので、ほかの書き込みはこのトランザクションが終わるまで待つ。
2. トランザクションの中で最大＋1 を読み、そのまま `INSERT` する。読むことと書くことの間に別の書き込みは入らない。
3. 番号の列には一意制約がある（2.3 節）。万一 2 つのトランザクションが同じ番号を書いても、後の方は制約違反で失敗し、ロールバックする。
4. 最大＋1 と上限の判定は `domain/saiban.ts` の純粋関数にする。

```ts
function tsugiNo(saidai: number | null, jogen: number | null): { ok: true; no: number } | { ok: false };
```

better-sqlite3 は同期 API で、Node.js のプロセスは 1 つなので、プロセスの中ではトランザクションが重ならない。`BEGIN IMMEDIATE` は、移行やバックアップのような別のプロセスが同じファイルに書くときのための守りである。ロック待ちは `busy_timeout = 5000` ミリ秒まで待ち、超えたら「ほかの処理と重なりました。もう一度登録してください」と出す。

### 4.2 番号ごとの振り方

| 番号 | 振るとき | 読む値 | 上限 | 根拠 |
|---|---|---|---|---|
| 出荷No | 予定の新規登録 | `t_shukka` にその日・その契約の行があればその番号。なければその日の `MAX(shukka_no) + 1` で行を足す | 999 | `01 R-Y01`〜`R-Y03` |
| 枝番 | 予定の新規登録 | その日・その出荷No の `MAX(edaban) + 1` | 99 | `01 R-Y01`、`R-Y03` |
| 累計台数（伝票No） | 伝票の新規登録 | その予定の `MAX(ruikei_daisu) + 1` | なし（**要確認**） | `01 R-J01`、`01 §4.5.3` |
| 当日伝票累計台数 | 伝票の新規登録 | その日の `MAX(tojitsu_ruikei_daisu) + 1` | なし（**要確認**） | `01 R-J02` |
| バッチ数 | 動荷重の新規登録 | 利用者が入れた値。初期値はその伝票の最大＋1 | 99 | `01 R-D01`、`R-D03` |
| 当日累計バッチ数 | 動荷重の新規登録と更新 | 利用者が入れた値。初期値はその日の最大＋1 | 999 | `01 R-D02`、`R-D04` |

- 予定を消して、その出荷No の予定がなくなったら、同じトランザクションで `t_shukka` の行も消す。番号の振り直しはしない。欠番はそのまま残り、一番大きい番号を消したときだけ次にその番号を振る。旧と同じ（`01 R-Y04`、`R-J08`、`R-D13`）。欠番を許すかは **要確認**（`01 §4.5.5`）。
- 新規の画面に出す伝票No と当日伝票累計台数は目安である。登録したときに振った番号を、登録後のメッセージで知らせる（`01 R-J03`、`01 R-Y10`）。
- バッチ数と当日累計バッチ数は利用者が入れた値をそのまま使う。トランザクションの中で重なりを調べ、重なれば旧と同じ文言で次の番号を示して止める（`01 R-D03`、`R-D04`）。旧の「番号を変えていなければ重なりを調べない」例外（`01 R-D04`）は持たない。重なりは移行で解消し（2.6 節の 4）、DB の一意制約で新たに生まれないからである。

---

## 5. 丸め・計算モジュールとテスト

### 5.1 計算モジュールの形

旧の計算は DB を読まない純粋な関数にまとまっている（`03 §1.6`、`03 §4.1.1`）。新でも同じ境界で分ける。

```ts
// src/domain/tanniryo/keisan.ts
function keisanTanniryo(input: TanniryoNyuryoku): TanniryoKekka;

type TanniryoNyuryoku = {
	seizoRyo: Dec;                                   // 伝票の製造量
	yosekiWarimashi: Dec;                            // 配合の容積割増
	haigoTanni: ReadonlyMap<BinNo, Dec>;             // 配合計画値（tanni_ryo があるビンだけ）
	shiji: ReadonlyMap<BinNo, Dec>;                  // 出荷指示配合値（行があるビンだけ。2.5 節）
	bins: readonly Bin[];                            // 今の m_bin
	batches: readonly BatchForCalc[];                // バッチ数の小さい順
	hanteiKijun: HanteiKijun;                        // 出力条件画面の値
	saKeta: SaKeta;
};
type TanniryoKekka = {
	retsu: RetsuWaritsuke;
	keikoku: readonly Keikoku[];                     // 帳票に出さないビン（03 R-T03, R-T04）
	junsan: …; hantei: …; gyakusan: …;               // 値は Dec | null。文字にするのは format.ts
};

// src/domain/nonyusho/kumitate.ts
function kumitateNonyusho(input: NonyushoNyuryoku): NonyushoData;
```

- 計算の結果は `Dec | null` で持つ。文字にするのは `format.ts` の役目にする（`03 R-T34`〜`R-T38`）。
- 中間値（× 容積割増、表面水補正、× 練量、÷ 練量）は丸めない。丸めるのは「丸め」の行、設定値、〔A〕〔B〕、差、逆算した配合値だけ（`03 §1.6` の共通の決まり）。
- 差は丸めた後の〔A〕〔B〕から出す。合否は丸めた後の差で決め、境界は合格（`03 R-T15`、`R-T16`）。
- 次の分岐は持たない。DB と境界の検証で、その状態が起きないからである。
  - 製造量・容積割増が null または 0 以下（`03 R-T11`、`R-T27`、`R-T33`）。2.3 節で `NOT NULL`、境界で 0 より大きいことを検証する。
  - 練量が null または 0 以下（`03 R-T26`、`R-T32`）。同上。
  - 基準がない（`03 R-T17`）。3.5 節。
  - 移行の事前検査（2.6 節）で、旧データにもこの状態がないことを確かめる。

### 5.2 丸めの仕様

| 入力 | 桁 | 結果 | 確かめること |
|---|---|---|---|
| `2.25` | 1 | `2.3` | 旧のコメントの例（`src/LegacyShukka/Common/Marume.cs:10`） |
| `-0.5` | 0 | `-1` | 0 から遠い方へ（`03 R-T16`） |
| `2.5` | 0 | `3` | 偶数丸めなら 2 になる |
| `1.005` | 2 | `1.01` | `Number` なら 1.00 になる |
| `-0.4` | 0 | `0` | `-0` を `0` にする（`03 R-T15`） |
| `306.53` | 0 | `307` | `03 R-T20` |
| 差 `-1.5`、基準 1 | 0 | `-2`、不合格 | `03 R-T16` |
| 差 `-0.5`、基準 1 | 0 | `-1`、合格 | `03 R-T16` |

書式は `03 R-T34`〜`R-T37` のとおり。差は「+0.6%」「0%」「-1%」、基準は末尾の 0 を付けずに「±2.5%」、合否は「合格」「不合格」、null は空欄。

### 5.3 照合テストの期待値（旧サンプル伝票 2026-12-01 001-01-01）

テストの入力は旧サンプルの値を写した固定データ（`test/golden/denpyo-20261201-001-01-01.ts`）にする。

- 伝票。製造量 3.75、配合 A04163、容積割増 1.015（`src/LegacyShukka/Common/DbInitSample.cs:248`）。
- 出荷指示配合値。水 173.0、ビン 4 は 335（同 `:229-230`）。
- バッチ 1 は練量 2.00、バッチ 2 は練量 1.75（同 `:306-313`）。
- 設定。基準 1, 2, 1, 3, 3, 3、差の桁 0（`02 §2.2`）。

**表 A。`03` のルールにある値（旧 DB の値で手計算を確かめたもの）。テストの第一の期待値にする。**

| ルール | 期待値 |
|---|---|
| `03 R-T01` | 細骨材①②③ ＝ S1、S2、S3。粗骨材①② ＝ G1、G2 |
| `03 R-T12` | セメントの〔A〕 ＝ round(1151 ÷ 3.80625, 1) ＝ 302.4 |
| `03 R-T13` | 細骨材①②③の〔A〕 343.1、304.0、221.2、細骨材計の〔A〕 868.3 |
| `03 R-T15` | 水の〔A〕 136.72、〔B〕 135.44、差 −1 |
| `03 R-T16` | 水の差 −1、基準 1 で合格 |
| `03 R-T18` | 細骨材計の〔B〕 862.7、差 −1、「-1%」「±3%」「合格」 |
| `03 R-T20` | セメントの e ＝ 306.53、f ＝ 307 |
| `03 R-T21` | S1 の f 340、表面水率 2.6 で i ＝ 348.84、h ＝ 8.84 |
| `03 R-T22` | 水の f 175.6、表面水の合計 39.064、i ＝ 136.536、h ＝ −39.064 |
| `03 R-T24` | S1 の j ＝ 697.68、k ＝ 698。水の j ＝ 273.072、k ＝ 273.1 |
| `03 R-T25` | セメントの m ＝ 614 ÷ 2.00 ÷ 1.015。表示は「302.5」 |
| `03 R-T28` | S1 のバッチ 1 で q ＝ 346.5、s ＝ 337.7193…、r ＝ −8.7807… |
| `03 R-T30` | S1 のバッチ 1 で t ＝ 338、u ＝ 333.0049…、v ＝ 333 |
| `03 R-T31` | S1 の w ＝ round((333 × 2.00 ＋ 334 × 1.75) ÷ 3.75, 0) ＝ 333 |
| `03 R-N04` | 水セメント比 ＝ round(172.0 ÷ 302 × 100, 1) ＝ 57.0 |

**表 B。順算の設定値 k と旧 DB の `SETTEI_CHI` の照合（全 18 セル）。**

順算の k は、旧 DB に保存してある設定値と一致する。`03` はバッチ 1 の一致を確かめている（`03 §1.6` の判定の注記）。この設計書を書くときに、バッチ 2 も `03` の式で計算し直し、全ビンで一致することを確かめた（Python の `decimal` と `ROUND_HALF_UP` による再計算。旧 exe の出力ではない）。

| ビン | C1 | W1 | S1 | S2 | S3 | G1 | G2 | AE1 | AE2 |
|---|---|---|---|---|---|---|---|---|---|
| バッチ 1 の k | 614 | 273.1 | 698 | 618 | 450 | 1105 | 912 | 6.14 | 3.06 |
| バッチ 2 の k | 537 | 247.3 | 608 | 539 | 392 | 967 | 795 | 5.37 | 2.68 |

出典は `src/LegacyShukka/Common/DbInitSample.cs:307`、`:311`。

**表 C。この設計書で計算し直した値（旧の帳票の出力とは照合していない）。** 表 A と同じ式で出した値で、テストには入れる。旧システムで同じ伝票を印刷した紙と照合するまでは「再計算値」として扱い、食い違えば旧の紙を正とする（**要確認**。旧システムを動かして印刷できる人と環境があるか）。

| 列 | 〔A〕 | 〔B〕 | 差 | 合否 |
|---|---|---|---|---|
| セメント | 302.4 | 301.9 | 0 | 合格 |
| 水 | 136.72 | 135.44 | −1 | 合格 |
| 細骨材計 | 868.3 | 862.7 | −1 | 合格 |
| 粗骨材計 | 992.9 | 994.9 | 0 | 合格 |
| 混和剤① | 3.024 | 3.011 | 0 | 合格 |
| 混和剤② | 1.508 | 1.495 | −1 | 合格 |

逆算した配合値 w は、セメント 302、水 171.5、S1 333、S2 295、S3 207、G1 540、G2 447、AE1 3.01、AE2 1.50。

### 5.4 テストの種類

| 種類 | 対象 | 完了の判定 |
|---|---|---|
| 単体 | `decimal.ts`、`primitives.ts`、`saiban.ts`、`haigo-hanei.ts`、`format.ts` | 5.2 節の表がすべて通る。`02 §3.3` の A04163 の反映（843、比率 40・35・25 で 337、295、211）が通る |
| 照合 | `keisanTanniryo`、`kumitateNonyusho` | 5.3 節の表 A〜C がすべて通る。表 A と表 B は旧の値なので、通らなければ実装を直す |
| 規則 | `03` の R-T01〜R-T38、R-N01〜R-N13 のうち、5.1 節で消した分岐以外 | ルール 1 つにテスト 1 つ以上。テスト名にルール番号を入れる |
| 紙面の組み立て | `pdf/tanniryo-layout.ts`（純粋） | バッチ 4 つで標準の大きさ 1 ページ、5 つで 0.8 倍 1 ページ、6 つで 2 ページ（`03 §1.5` の改ページと縮小） |
| PDF | `pdf/*-draw.ts` | 001-01-01 の PDF から文字を取り出し、表 A の値が載っていることを確かめる |

テストは、利用者から見える値（帳票に載る数字と文字）を確かめる。関数の中の途中の値（h、i、q、r、s など）は、帳票の行として紙に載るので、同じく確かめてよい。

---

## 6. 画面

### 6.1 画面一覧

| ID | 画面 | URL | 権限 | 旧の画面 | 根拠 |
|---|---|---|---|---|---|
| G01 | ログイン | `/login` | だれでも | なし | 7 章 |
| G02 | メニュー | `/` | 全員 | `FrmMenu` | `01 §1` |
| G11 | 契約マスタ | `/master/keiyaku` | 編集は全員 | `FrmKeiyaku` | `02 §3.1` |
| G12 | 配合情報 | `/master/haigo` | 編集は全員（**要確認**） | `FrmHaigo` | `02 §3.3` |
| G13 | 計量ビンマスタ | `/master/bin` | 編集は管理者。一般は見るだけ | `FrmBin` | `02 §3.2` |
| G14 | 設定 | `/admin/settei` | 管理者だけ | なし（基準と差の桁は `FrmTanniryoJoken` が書いていた） | 0.2 節の 4、`02 §6.14` |
| G21 | 出荷予定 | `/shukka/yotei?bi=` | 全員 | `FrmYotei` | `01 §1.1` |
| G22 | 出荷実績 | `/shukka/jisseki?bi=` | 全員 | `FrmJisseki` | `01 §1.2` |
| G23 | 動荷重（表面水含む） | `/shukka/dokaju?bi=` | 全員 | `FrmDokaju` | `01 §1.3` |
| G31 | 単位量計量印字記録 出力条件 | `/report/tanniryo` | 全員 | `FrmTanniryoJoken` | `03 §1.2` |
| G32 | 単位量計量印字記録 プレビュー | `/report/tanniryo/preview?…` | 全員 | `FrmTanniryoPreview` | `03 §1.4` |
| G33 | 納入書 プレビュー | `/shukka/jisseki/{伝票}/nonyusho` | 全員 | `FrmNonyushoPreview` | `03 §2.1` |

PDF そのものは `/report/tanniryo.pdf?…` と `/shukka/jisseki/{伝票}/nonyusho.pdf` で返す。G32 と G33 は PDF を `<iframe>` で埋め込んだ HTML である。

### 6.2 画面遷移

```mermaid
flowchart LR
	G01[G01 ログイン] --> G02[G02 メニュー]
	G02 --> G11[G11 契約] & G12[G12 配合] & G13[G13 ビン] & G14[G14 設定]
	G02 --> G21[G21 出荷予定]
	G21 -- 予定の行の「実績へ」 --> G22[G22 出荷実績]
	G22 -- 伝票の行の「動荷重へ」 --> G23[G23 動荷重]
	G22 -- 「納入書」 --> G33[G33 納入書プレビュー]
	G23 -- 「この伝票の印字記録」 --> G31[G31 出力条件]
	G02 --> G31
	G31 -- 「プレビュー」 --> G32[G32 印字記録プレビュー]
```

業務の流れ（マスタ → 出荷予定 → 出荷実績 → 動荷重 → 帳票）を、行のリンクでたどれるようにする。リンクは出荷日と選んだ行を URL で渡す。旧はメニューから 1 画面ずつモーダルで開いていた（`01 §4.1.11`）。

### 6.3 画面に共通する決まり

- 上に一覧、下に入力欄の配置は旧と同じ（`01 §1`）。一覧の行を選ぶと、その行の更新の URL に移る。
- 登録、更新、削除は POST で送り、終わったら一覧の URL へリダイレクトする（POST の後に GET で表示し直す方式）。完了のメッセージ（「登録しました（出荷日 D　出荷No 001-01）。」など）は 1 回だけ出す。
- 入力の誤りは、形の誤りをまとめて欄の横に出す。DB を見る検査（重複、子の有無）は、形の誤りがないときだけ行う。旧は 1 件目だけを出していた（`01 §1`、`01 R-Y09`）。
- 確認のダイアログは、削除の前にだけ出す（既定の選択は「いいえ」。`01 §1`）。登録の前の「よろしいですか？」は出さない（**要確認**。旧はすべての登録で出していた）。
- 入力欄を変えてから別の行やページに移ろうとしたら、ブラウザーの警告を出す（`beforeunload`）。旧は確認なしで捨てていた（`01 §4.1.1`）。
- タブの順は画面の並びのとおりにする（`01 §4.1.6`）。
- コード欄は `<input list>` と `<datalist>` で選択肢を出す。大文字小文字を無視して探し、マスタの表記に直すのはサーバーで行う（`01 R-C04`）。無効の契約・配合は新規の予定の選択肢に出さない。
- 数値と時刻の欄は `inputmode="decimal"` などを付ける。IME を強制はできないので、全角の数字はサーバーの検証で止める（`01 §4.1.4`、`01 R-C01`）。
- 文字の大きさは旧の 14pt 相当（およそ 18.7px）を既定にする（`01 §4.1.12`）。
- 出荷日の初期値は旧と同じにする。出荷予定は、今日の予定があれば今日、なければ予定がある最新の日（`01 §1.1`）。出荷実績と動荷重は、実績がある最新の日、なければ今日（`01 §1.2`、`01 §1.3`）。「今日」は日本時間で決める。

### 6.4 画面ごとの要点

- **G21 出荷予定。** 新規は出荷日・契約・配合・予定数量・開始時刻・備考。更新できるのは予定数量・開始時刻・備考だけ（`01 R-Y06`）。実績がある予定の削除ボタンは押せない状態にし、サーバーでも止める（`01 R-Y07`）。
- **G22 出荷実績。** 予定を選ぶと、目安の伝票No と当日伝票累計台数を出す（`01 R-J03`）。その日の予定が 0 件なら、出荷予定への案内を出す（`01 R-J05`）。
- **G23 動荷重。** 開いたときは一覧だけを出し、行を選ぶか「新規」を押すまで入力欄を出さない。旧は一番早いバッチを自動で開いていた（`01 §1.3` の手順 1）。明細は使用中のビンと、そのバッチに登録済みのビンをビン番号順に出す（`01 R-D09`）。表面水率の欄は骨材のビンだけに出す（`01 R-D08`）。保存した値は丸めずに入力欄へ出す（`01 R-D07`）。
- **G12 配合情報。**「配合表単位量に反映」を押すとサーバーで計算し、結果を入力欄に入れて返す（`02 §3.3`）。登録のとき、サーバーは送られた配合表単位量が反映の結果と一致するかを確かめる。単位量と比率を表示したときから変えていなければ、確かめない（`02 H-9`、`H-10`）。
- **G31 出力条件。** 基準と差の桁の初期値は `m_settei` から入れる。値は URL のクエリーで G32 に渡し、保存しない（0.2 節の 4）。出荷日の初期値は「実績がある最新の日〜同じ日」にする。旧は全期間で、そのまま押すと全伝票を計算していた（`03 §4.5`）。
- **G32 印字記録プレビュー。** 帳票に出さないビンがあれば、PDF の上に一覧で出す。紙面には出さない（`03 §1.4`、`03 §4.5`）。
- **G33 納入書プレビュー。** 「PDF を保存」は `Content-Disposition: attachment` で返し、ファイル名は旧と同じ `納入書_{出荷日}_{出荷No-枝番}_{伝票No}.pdf` にする（`03 §2.1`）。

### 6.5 帳票の PDF

- 用紙は単位量計量印字記録が A4 縦、納入書が A5 横（`03 §1.5`、`03 §2.2`）。PDF の用紙を固定するので、旧のプリンターの用紙の差し替えとハードマージンの補正は要らない（`03 §3`、`03 §4.4.6`）。
- 座標は旧の 1/100 インチの値に 0.72 を掛けて pt にする。
- 紙面の組み立て（改ページ、縮小の倍率、計算式の説明の置き場所）は `pdf/tanniryo-layout.ts` の純粋関数にする。文字幅の見積りは旧と同じ「半角 0.5 文字、それ以外 1 文字」の式を使う（`03 §1.5`）。描くときに実測で入らないセルだけを縮め、下限は 5pt（`03 §3`）。
- フォントは等幅の IPA ゴシック（IPAGothic）を埋め込む。MS Gothic は Linux のサーバーで使えない可能性が高い（`03 §4.4.4`。推測）。丸数字（①②③）、「m³」、「〔〕」、「±」の字形があるかを P7 で確かめる（**要確認**）。
- 「不合格」は太字と枠で示す（`03 §1.5`、`03 §4.4.9`）。

---

## 7. 認証・権限と同時編集

### 7.1 認証

- ログイン ID とパスワードで入る。パスワードは `node:crypto` の `scrypt` で塩付きのハッシュにして保存する。
- ログインに成功したら、32 バイトの乱数をクッキーに入れる。DB にはその SHA-256 だけを保存する（`t_session`）。クッキーは `HttpOnly`、`SameSite=Lax`。HTTPS で配るなら `Secure` も付ける。
- セッションの期限は 12 時間（推測。1 日の勤務で切れない長さ）。期限が切れたらログイン画面に戻す。
- ログインに 5 回続けて失敗したら、その ID を 15 分止める（`m_user.login_shippai`、`lock_made`）。
- POST はすべて Hono の `csrf` ミドルウェアで `Origin` を確かめる。
- 最初の版は利用者を管理する画面を作らない。管理者が `tools/add-user.ts` で足す。

### 7.2 権限

| 操作 | 管理者（`kanri`） | 一般（`ippan`） | 理由 |
|---|---|---|---|
| 出荷予定・出荷実績・動荷重の登録・更新・削除 | ○ | ○ | 日々の業務 |
| 帳票の出力 | ○ | ○ | |
| 契約マスタの編集 | ○ | ○ | 新しい現場の登録は日々の事務の作業である（推測） |
| 配合情報の編集 | ○ | ○ | **要確認**。単位量を直すと過去の伝票の帳票も変わる（`03 §4.2`）ので、管理者だけにする案もある |
| 計量ビンマスタの編集 | ○ | 見るだけ | 区分、桁、使用を変えると、過去のすべての帳票が変わる（`03 R-T04`、`02 B-7`）。変えることはまれ（推測） |
| 設定（基準、差の桁、会社名、工場名） | ○ | × | 0.2 節の 4 |
| 利用者の追加 | `tools/add-user.ts` | × | |

権限はルートのミドルウェアで確かめる。画面のボタンを隠すのは補助で、サーバーの確認が正である。

### 7.3 同時編集

1. 更新の画面を出すときに、行の `version` をフォームの隠し項目に入れる。
2. 更新と削除は `WHERE <キー> AND version = ?` で書き、更新では `version = version + 1` にする。
3. 0 件だったら、キーだけでもう一度読む。行がなければ「ほかの人が削除しました」（`nai`）、あれば「ほかの人が先に更新しました」（`kyogo`）を出す。
4. `kyogo` のときは最新の内容を入力欄に出し直し、送った値は入力欄の上に読み取り専用で並べる。送った値をそのまま入力欄に戻すと、次の登録で相手の変更を黙って上書きするからである。
5. 動荷重のバッチは、見出しの `version` で明細ごと守る。明細の置き換え（消して入れ直す。`01 R-D10`）は、見出しの `version` が合ったときだけ行う。
6. 更新しようとしたバッチがもうないときは `nai` にする。旧はバッチを作り直していた（`01 R-D11`）。予定と実績の扱い（`01 R-Y08`、`R-J07`）にそろえる（`01 §4.2.5`）。
7. 削除できるか（子の有無）と重複は、画面で調べた後に、書き込みのトランザクションの中でもう一度調べる（`01 §4.3`）。DB の外部キーと一意制約が最後の守りになる。

---

## 8. 旧システムの不具合・穴の扱い

「直す」は Web 版で動きを変えるもの、「踏襲」は旧と同じにするもの。

| No. | 旧の動き | 扱い | 理由 | 根拠 |
|---|---|---|---|---|
| 1 | 帳票のプレビューで合否判定基準と差の桁を共有の設定に保存する | 直す | 確定済みの決定（0.2 節の 4）。ある人の試しのプレビューが別の人の判定を変える | `03 §4.3` |
| 2 | 基準と差の桁の保存が 7 回の別々の書き込みで、途中で失敗すると一部だけ変わる | 直す | `m_settei` の 1 行を 1 回で更新する | `03 §4.3` |
| 3 | 基準がない、または数値でないと 0 として判定する | 直す | `m_settei` の列を `NOT NULL` にし、型でも 6 材料を必須にした（3.5 節） | `03 R-T17` |
| 4 | 会社名と工場名を直す画面がない | 直す | G14 で管理者が直す | `02 §6.14` |
| 5 | 外部キーがない | 直す | 2.1 節 | `02 §2.1`、`02 §6.1` |
| 6 | ビンの削除が出荷指示配合値を見ず、参照先のない行が残る | 直す | `t_yotei_shiji.bin_no` の外部キーで止める | `02 §2.4` |
| 7 | `K001` と `k001` を両方登録できる | 直す | 大文字にそろえる（2.1 節）。移行で重なれば止める | `02 §6.7` |
| 8 | 楽観ロックがなく、最後に書いた人の値が残る | 直す | 7.3 節 | `02 §6.13`、`01 §4.3` |
| 9 | 更新しようとしたバッチが消されていると作り直す | 直す | 7.3 節の 6 | `01 R-D11` |
| 10 | 当日伝票累計台数と当日累計バッチ数が DB で一意でない | 直す | 一意制約を付ける。旧データの重なりは移行で止めて業務側に聞く | `01 §4.2.3` |
| 11 | 伝票に契約と配合を写し、動荷重のバッチの値をビンの行ごとに持つ | 直す | 2.2 節、2.4 節 | `02 §6.10`、`01 §4.2.4` |
| 12 | 入力中の値を確認なしで捨てる | 直す | `beforeunload` の警告 | `01 §4.1.1` |
| 13 | 出荷実績のタブの順が画面の並びと違う | 直す | 画面の並びのとおり | `01 §4.1.6` |
| 14 | 帳票の出荷No の範囲を文字の先頭で比べるので、累計台数が 100 以上になると順番が崩れる | 直す | 出荷No・枝番・累計台数の数字の組で比べる。99 以下では旧と結果が同じ | `03 §1.3`、`03 §5.2.2` |
| 15 | 実績と動荷重の画面で 2000〜2099 年の外の日付を選べる | 直す | すべての日付の欄に同じ規則をかける（3.2 節） | `01 §4.1.3` |
| 16 | 表面水率を小数 1 桁で表示し、そのまま登録すると丸めた値が保存される（推測） | 直す | 保存した値を丸めずに入力欄へ出す。変えていなければ桁の検査を通す（`01 R-D07` と同じ扱い） | `01 §2.5` |
| 17 | 配合の未使用ビンの単位量を、配合の登録のたびに消す。出荷実績がある配合でも消え、帳票の配合計画値が変わる | 直す（**要確認**） | 暫定で消さない。未使用のビンは帳票に出ないので（`03 R-T04`）、残しても使用中の間の帳票は変わらない。意図した仕様かを業務側に聞く | `02 H-14`、`02 §3.3` の最後、`02 §7` |
| 18 | 起動のたびに移行の処理が動く | 直す | 移行は `tools/migrate-legacy.ts` で 1 回だけ | `01 §4.2.11`、`02 §4` |
| 19 | 帳票に出さないビンの警告がメッセージボックスだけで、PDF だけを配ると伝わらない | 直す | G32 のページの上に一覧で出す。紙面には出さない（旧と同じ） | `03 §4.5` |
| 20 | 帳票の出力条件の初期値が全期間 | 直す | 実績がある最新の日だけにする | `03 §4.5` |
| 21 | 登録の入力の誤りを 1 件ずつしか出さない | 直す | 形の誤りはまとめて出す（6.3 節） | `01 §1` |
| 22 | 動荷重の画面が、開くと一番早いバッチを更新の状態で開く | 直す | ほかの画面と同じく一覧から始める | `01 §1.3` |
| 23 | 帳票は印刷のたびに今のマスタで作り直し、控えを残さない | 踏襲 | 確定済みの決定（0.2 節の 3） | `03 §4.2` |
| 24 | ビンを未使用にすると、過去の伝票の帳票からもそのビンが消える | 踏襲 | 23 の帰結。ビンの編集は管理者だけにする（7.2 節） | `03 R-T04` |
| 25 | ビンの小数桁を減らしても保存した値を丸め直さない | 踏襲 | 保存値を変えない方が安全。表示は桁の大きい方 | `02 B-7`、`01 R-D07` |
| 26 | 番号を振り直さず欠番が残る | 踏襲（**要確認**） | 伝票No は紙に載る番号なので、振り直すと紙と合わなくなる | `01 §4.2.2`、`01 §4.5.5` |
| 27 | 実績がある予定でも予定数量を直せる。製造量の合計と予定数量、練量の合計と製造量などを比べない | 踏襲（**要確認**） | 業務で超過や変更があるかが分からない | `01 R-Y11`、`01 §4.2.6`、`01 §4.5.4` |
| 28 | 〔A〕〔B〕は製造量で割り、逆算の w は練量の合計で重み付けする。2 つが違っても警告しない | 踏襲（**要確認**） | 27 と同じく数量の関係の検査を入れるかの判断による | `03 §5.1.6` |
| 29 | 順算の設定値 k と DB の設定値が違っても警告しない | 踏襲（**要確認**） | 警告の文言と出す場所を業務側と決める必要がある | `03 §5.1.5` |
| 30 | 水の列がない配合では、骨材の表面水の補正がどこにも反映されない | 踏襲（**要確認**） | そうした配合が実際にあるか分からない | `03 R-T22`、`03 §5.1.7` |
| 31 | 骨材の計の列の桁は、区分の最初のビンの桁 | 踏襲（**要確認**） | 区分の中で桁が違うビンが実際にあるか分からない | `03 R-T06`、`03 §5.1.8` |
| 32 | 納入書の配合表は、出荷指示配合値がある予定でも配合計画値を出す。備考は常に「配合の種別: 標準配合」 | 踏襲（**要確認**） | 納入書の記載の正しさは業務の判断 | `03 R-N02`、`R-N11`、`03 §5.1.1` |
| 33 | 納入書のセメントの記号は呼び方の最後の語から取り、`CEMENT_SHURUI` を使わない。呼び強度などは列から取り、呼び方と照合しない | 踏襲（**要確認**） | どちらを正とするかは業務の判断 | `03 R-N06`、`R-N07`、`03 §5.1.2` |
| 34 | 深夜 0 時をまたぐ出荷は、出荷日の中で順番が崩れる（推測） | 踏襲（**要確認**） | 0 時をまたぐ運用があるか分からない | `01 §4.2.7` |
| 35 | 累計台数と当日伝票累計台数に上限がない | 踏襲（**要確認**） | 1 日の現実的な台数が分からない | `01 §4.5.3` |
| 36 | 車番は自由な文字列で、マスタと照合しない | 踏襲 | 照合するマスタがない | `01 §4.2.9` |
| 37 | 予定を消すと出荷指示配合値もいっしょに消える | 踏襲 | `ON DELETE CASCADE`（2.3 節） | `01 R-Y07` |
| 38 | 配合の反映と登録が 2 段階 | 踏襲 | サーバーで常に計算し直すと、移行した配合の配合表単位量が変わる場合がある | `02 §6.5`、`02 H-9`、`H-10` |
| 39 | スラッジ固形分率と着時刻は常に空欄、認印の欄は手書き | 踏襲（**要確認**） | 入力や電子印を扱うかは業務の判断 | `03 R-N12`、`03 §5.1.3`、`03 §5.1.10` |
| 40 | 合否判定基準を印字しない設定でも判定はする | 踏襲 | 旧の仕様どおり | `03 §1.2` |

---

## 9. 実装フェーズ

各フェーズは、その終わりに 1 つのコマンドか手順で確かめられる単位に分けた。前のフェーズの確認が通るまで次に進まない。計算と移行を画面より先に置くのは、最も間違えやすく、画面がなくても確かめられるからである。

### P0 土台

- 内容。`package.json`、`tsconfig.json`（strict）、ESLint の層の規則（1.3 節）、Vitest、`npm run check`（型検査、lint、テスト）。`schema.sql` と `apply-schema.ts`。
- 完了条件。
  - [ ] 空の DB に `schema.sql` を流せる。
  - [ ] 親のない子を `INSERT` すると外部キー違反になるテストが通る（`foreign_keys` が有効なことの確認）。
  - [ ] `DEC`、`YMD`、`HM`、`CODE` の `CHECK` が、`'1.'`、`'.5'`、`'1.2.3'`、`'2026-02-30'`、`'24:00'`、`'k001'` を拒むテストが通る。
  - [ ] `src/domain/` から `better-sqlite3` を import すると `npm run check` が落ちる。

### P1 ドメインの基礎

- 内容。`decimal.ts`、`primitives.ts`、`zairyo-kbn.ts`、`shukka-key.ts`、`saiban.ts`、`haigo-hanei.ts`。
- 完了条件。
  - [ ] 5.2 節の丸めの表がすべて通る。
  - [ ] 3.2 節の parse 関数ごとに、受ける値と拒む値のテストが通る（`01 R-C01`〜`R-C03`）。
  - [ ] 材料区分の上限の合計が 13 になるテストが通る。
  - [ ] `02 §3.3` の A04163 の反映のテストが通る。

### P2 帳票の計算

- 内容。`domain/tanniryo/`（列の割り付け、順算、判定、逆算、書式）と `domain/nonyusho/`。
- 完了条件。
  - [ ] 5.3 節の表 A、表 B、表 C がすべて通る。
  - [ ] 5.4 節の「規則」のテストが、対象のルールすべてにある。

### P3 旧 DB の移行

- 内容。`tools/migrate-legacy.ts`（2.6 節）。
- 完了条件。
  - [ ] `legacy-shukka/publish/shukka.db` を入力にして新 DB ができ、表ごとの件数が旧と合う（動荷重は「バッチ数」と「明細の行数」で合わせる）。
  - [ ] 新 DB から読んだ伝票 2026-12-01 001-01-01 で、P2 の照合テストが同じ結果になる。
  - [ ] 2.6 節の事前検査ごとに、問題を 1 件入れた旧 DB で移行が止まるテストが通る。
  - [ ] 同じ入力で 2 回流して、できた DB の中身が同じになる。

### P4 認証とマスタ

- 内容。G01、G02、G11〜G14。
- 完了条件。
  - [ ] `02` の K-1〜K-7、B-1〜B-9、H-1〜H-17 のうち Web に当てはまるものが、`app.request()` の結合テストで通る（H-14 は 8 章 No.17 の暫定の動き）。
  - [ ] 一般の利用者で G13 の更新と G14 を開くと 403 になる。
  - [ ] 同じ行を 2 つの `version` で更新すると、後の方が `kyogo` になる。
  - [ ] ログインの失敗 5 回で 15 分止まる。

### P5 出荷予定と出荷実績

- 内容。G21、G22、採番（4 章）。
- 完了条件。
  - [ ] `01` の R-Y01〜R-Y11、R-J01〜R-J08 の結合テストが通る。
  - [ ] 2 つのプロセスから同じ出荷日に予定と伝票を 100 件ずつ同時に登録し、出荷No・枝番・当日伝票累計台数が重ならない。
  - [ ] 実績がある予定を消そうとすると止まる。外部キーでも止まる。

### P6 動荷重

- 内容。G23。
- 完了条件。
  - [ ] `01` の R-D01〜R-D15 のうち、8 章で直したもの（R-D04 の例外、R-D11）以外の結合テストが通る。R-D11 は `nai` になるテストにする。
  - [ ] 明細の表面水率が骨材以外のビンで送られたら、入力の誤りになる。

### P7 帳票の出力

- 内容。G31〜G33、`pdf/`。
- 完了条件。
  - [ ] 5.4 節の「紙面の組み立て」と「PDF」のテストが通る。
  - [ ] G31 で基準を変えてプレビューしても、`m_settei` が変わらない。
  - [ ] 帳票に出さないビンがある伝票で、G32 に警告の一覧が出る。
  - [ ] PDF に丸数字、「m³」、「〔〕」、「±」が字形の欠けなしで出る（目で確かめる）。
  - [ ] 旧システムで印刷した 001-01-01 の紙と重ねて、項目の位置と値が合う（**要確認**。旧の紙を用意できるか）。

### P8 通しの確認と移行の予行

- 内容。Playwright の E2E、本番の旧 DB の写しでの移行の予行。
- 完了条件。
  - [ ] E2E が、マスタの登録 → 予定 → 実績 → 動荷重 → 印字記録の PDF → 納入書の PDF を 1 本の流れで通す。
  - [ ] 本番の旧 DB の写しで P3 の事前検査を流し、止まったものを業務側と決着させた記録がある（**要確認**。写しを受け取れるか）。

---

## 10. 要確認事項のまとめ

| No. | 内容 | 関係する節 |
|---|---|---|
| 1 | 本番に出荷指示配合値の行があるか、運用で入れる必要があるか | 2.5 節 |
| 2 | 移行の事前検査で止まったデータの直し方 | 2.6 節 |
| 3 | 配合情報の編集を一般にも許すか | 7.2 節 |
| 4 | 未使用ビンの単位量を消す動き（`02 H-14`）が意図した仕様か | 8 章 No.17 |
| 5 | 欠番を許すか | 8 章 No.26 |
| 6 | 数量・時刻の関係（製造量と予定数量、練量の合計と製造量、k と DB の設定値）を検査するか | 8 章 No.27〜29 |
| 7 | 水のない配合、桁の違う骨材のビン、0 時をまたぐ出荷が実際にあるか | 8 章 No.30、31、34 |
| 8 | 納入書の記載（配合計画値、備考、セメントの記号、スラッジ、着時刻、認印） | 8 章 No.32、33、39 |
| 9 | 累計台数・当日伝票累計台数の上限 | 4.2 節、8 章 No.35 |
| 10 | 登録の前の確認ダイアログを残すか | 6.3 節 |
| 11 | 旧システムで 001-01-01 を印刷した紙、本番の旧 DB の写しを用意できるか | 5.3 節、9 章 P7、P8 |
| 12 | PDF のフォントの字形（丸数字、m³、〔〕、±） | 6.5 節 |
| 13 | サーバーの置き場所と HTTPS の有無（社内 LAN と推測） | 7.1 節 |
