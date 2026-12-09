-- 新出荷管理システムのスキーマ（設計書 docs/design/01-basic-design.md 2.3 節）
--
-- 設計書の記法 DEC / YMD / HM / CODE は、ここでは式に書き下してある。
--   DEC  ^[0-9]+(\.[0-9]+)?$ と同じ形の 10 進の文字
--   YMD  yyyy-MM-dd。年 2000〜2099。実在する日付だけ
--   HM   HH:mm。00:00〜23:59
--   CODE 大文字の英数字とハイフン
-- 数値の範囲は domain/ の parse が守る。DB は形だけを守る。

-- ===== マスタ =====

CREATE TABLE m_keiyaku (
	keiyaku_cd   TEXT    NOT NULL PRIMARY KEY CHECK ((keiyaku_cd = upper(keiyaku_cd) AND length(keiyaku_cd) BETWEEN 1 AND 10 AND keiyaku_cd NOT GLOB '*[^0-9A-Z-]*')),
	sekosha_mei  TEXT    NOT NULL CHECK (sekosha_mei <> ''),
	genba_mei    TEXT    NOT NULL CHECK (genba_mei <> ''),
	genba_jusho  TEXT    NOT NULL DEFAULT '',
	tel          TEXT    NOT NULL DEFAULT '' CHECK (tel NOT GLOB '*[^0-9-]*'),
	biko         TEXT    NOT NULL DEFAULT '',
	yuko         INTEGER NOT NULL DEFAULT 1 CHECK (yuko IN (0, 1)),
	version      INTEGER NOT NULL DEFAULT 1
) STRICT;

CREATE TABLE m_haigo (
	haigo_no          TEXT    NOT NULL PRIMARY KEY CHECK ((haigo_no = upper(haigo_no) AND length(haigo_no) BETWEEN 1 AND 10 AND haigo_no NOT GLOB '*[^0-9A-Z-]*')),
	yobikata          TEXT    NOT NULL CHECK (yobikata <> ''),
	yobi_kyodo        INTEGER CHECK (yobi_kyodo BETWEEN 0 AND 999),
	slump             INTEGER CHECK (slump BETWEEN 0 AND 999),
	saidai_sunpo      INTEGER CHECK (saidai_sunpo BETWEEN 0 AND 999),
	cement_shurui     TEXT    NOT NULL DEFAULT '',
	yoseki_warimashi  TEXT    NOT NULL CHECK ((yoseki_warimashi GLOB '[0-9]*' AND yoseki_warimashi NOT GLOB '*[^0-9.]*' AND yoseki_warimashi NOT GLOB '*.' AND yoseki_warimashi NOT GLOB '*.*.*')),
	biko              TEXT    NOT NULL DEFAULT '',
	saikotsuzai_ritsu TEXT    CHECK (saikotsuzai_ritsu IS NULL OR (saikotsuzai_ritsu GLOB '[0-9]*' AND saikotsuzai_ritsu NOT GLOB '*[^0-9.]*' AND saikotsuzai_ritsu NOT GLOB '*.' AND saikotsuzai_ritsu NOT GLOB '*.*.*')),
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
	haigo_ryo     TEXT CHECK (haigo_ryo IS NULL OR (haigo_ryo GLOB '[0-9]*' AND haigo_ryo NOT GLOB '*[^0-9.]*' AND haigo_ryo NOT GLOB '*.' AND haigo_ryo NOT GLOB '*.*.*')),
	tanni_ryo     TEXT CHECK (tanni_ryo IS NULL OR (tanni_ryo GLOB '[0-9]*' AND tanni_ryo NOT GLOB '*[^0-9.]*' AND tanni_ryo NOT GLOB '*.' AND tanni_ryo NOT GLOB '*.*.*')),
	kongo_hiritsu TEXT CHECK (kongo_hiritsu IS NULL OR (kongo_hiritsu GLOB '[0-9]*' AND kongo_hiritsu NOT GLOB '*[^0-9.]*' AND kongo_hiritsu NOT GLOB '*.' AND kongo_hiritsu NOT GLOB '*.*.*')),
	PRIMARY KEY (haigo_no, bin_no),
	CHECK (haigo_ryo IS NOT NULL OR tanni_ryo IS NOT NULL OR kongo_hiritsu IS NOT NULL)
) STRICT;
CREATE INDEX ix_haigo_tanni_bin ON m_haigo_tanni (bin_no);

-- システム全体の設定。行は 1 つだけ
CREATE TABLE m_settei (
	id             INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
	kaisha_mei     TEXT    NOT NULL DEFAULT '',
	kojo_mei       TEXT    NOT NULL DEFAULT '',
	hantei_kijun_1 TEXT    NOT NULL CHECK ((hantei_kijun_1 GLOB '[0-9]*' AND hantei_kijun_1 NOT GLOB '*[^0-9.]*' AND hantei_kijun_1 NOT GLOB '*.' AND hantei_kijun_1 NOT GLOB '*.*.*')),  -- セメント
	hantei_kijun_2 TEXT    NOT NULL CHECK ((hantei_kijun_2 GLOB '[0-9]*' AND hantei_kijun_2 NOT GLOB '*[^0-9.]*' AND hantei_kijun_2 NOT GLOB '*.' AND hantei_kijun_2 NOT GLOB '*.*.*')),  -- 混和材
	hantei_kijun_3 TEXT    NOT NULL CHECK ((hantei_kijun_3 GLOB '[0-9]*' AND hantei_kijun_3 NOT GLOB '*[^0-9.]*' AND hantei_kijun_3 NOT GLOB '*.' AND hantei_kijun_3 NOT GLOB '*.*.*')),  -- 水
	hantei_kijun_4 TEXT    NOT NULL CHECK ((hantei_kijun_4 GLOB '[0-9]*' AND hantei_kijun_4 NOT GLOB '*[^0-9.]*' AND hantei_kijun_4 NOT GLOB '*.' AND hantei_kijun_4 NOT GLOB '*.*.*')),  -- 細骨材
	hantei_kijun_5 TEXT    NOT NULL CHECK ((hantei_kijun_5 GLOB '[0-9]*' AND hantei_kijun_5 NOT GLOB '*[^0-9.]*' AND hantei_kijun_5 NOT GLOB '*.' AND hantei_kijun_5 NOT GLOB '*.*.*')),  -- 粗骨材
	hantei_kijun_6 TEXT    NOT NULL CHECK ((hantei_kijun_6 GLOB '[0-9]*' AND hantei_kijun_6 NOT GLOB '*[^0-9.]*' AND hantei_kijun_6 NOT GLOB '*.' AND hantei_kijun_6 NOT GLOB '*.*.*')),  -- 混和剤
	sa_keta        INTEGER NOT NULL CHECK (sa_keta BETWEEN 0 AND 2),
	version        INTEGER NOT NULL DEFAULT 1
) STRICT;

-- ===== 取引 =====

-- 出荷No。出荷日ごとに契約 1 つにつき 1 つ（01 R-Y01, R-Y02）
CREATE TABLE t_shukka (
	shukka_bi  TEXT    NOT NULL CHECK ((shukka_bi GLOB '20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(shukka_bi) IS shukka_bi)),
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
	yotei_suryo   TEXT    NOT NULL CHECK ((yotei_suryo GLOB '[0-9]*' AND yotei_suryo NOT GLOB '*[^0-9.]*' AND yotei_suryo NOT GLOB '*.' AND yotei_suryo NOT GLOB '*.*.*')),
	kaishi_jikoku TEXT    NOT NULL CHECK ((kaishi_jikoku GLOB '[0-2][0-9]:[0-5][0-9]' AND kaishi_jikoku <= '23:59')),
	biko          TEXT    NOT NULL DEFAULT '',
	version       INTEGER NOT NULL DEFAULT 1,
	PRIMARY KEY (shukka_bi, shukka_no, edaban),
	UNIQUE (shukka_bi, shukka_no, haigo_no),
	FOREIGN KEY (shukka_bi, shukka_no) REFERENCES t_shukka (shukka_bi, shukka_no) ON DELETE RESTRICT
) STRICT;
CREATE INDEX ix_yotei_haigo ON t_yotei (haigo_no);

-- 出荷指示配合値。入力画面なし（設計書 2.5 節）
CREATE TABLE t_yotei_shiji (
	shukka_bi TEXT    NOT NULL,
	shukka_no INTEGER NOT NULL,
	edaban    INTEGER NOT NULL,
	bin_no    INTEGER NOT NULL REFERENCES m_bin (bin_no) ON DELETE RESTRICT,
	shiji_ryo TEXT    NOT NULL CHECK ((shiji_ryo GLOB '[0-9]*' AND shiji_ryo NOT GLOB '*[^0-9.]*' AND shiji_ryo NOT GLOB '*.' AND shiji_ryo NOT GLOB '*.*.*')),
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
	seizo_ryo            TEXT    NOT NULL CHECK ((seizo_ryo GLOB '[0-9]*' AND seizo_ryo NOT GLOB '*[^0-9.]*' AND seizo_ryo NOT GLOB '*.' AND seizo_ryo NOT GLOB '*.*.*')),
	hatsu_jikoku         TEXT    NOT NULL CHECK ((hatsu_jikoku GLOB '[0-2][0-9]:[0-5][0-9]' AND hatsu_jikoku <= '23:59')),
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
	keiryo_jikoku   TEXT    CHECK (keiryo_jikoku IS NULL OR (keiryo_jikoku GLOB '[0-2][0-9]:[0-5][0-9]' AND keiryo_jikoku <= '23:59')),  -- NULL は旧データだけ（設計書 2.6 節）
	neri_ryo        TEXT    NOT NULL CHECK ((neri_ryo GLOB '[0-9]*' AND neri_ryo NOT GLOB '*[^0-9.]*' AND neri_ryo NOT GLOB '*.' AND neri_ryo NOT GLOB '*.*.*')),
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
	settei_chi      TEXT    NOT NULL CHECK ((settei_chi GLOB '[0-9]*' AND settei_chi NOT GLOB '*[^0-9.]*' AND settei_chi NOT GLOB '*.' AND settei_chi NOT GLOB '*.*.*')),
	keiryo_chi      TEXT    NOT NULL CHECK ((keiryo_chi GLOB '[0-9]*' AND keiryo_chi NOT GLOB '*[^0-9.]*' AND keiryo_chi NOT GLOB '*.' AND keiryo_chi NOT GLOB '*.*.*')),
	hyomensui_ritsu TEXT    CHECK (hyomensui_ritsu IS NULL OR (hyomensui_ritsu GLOB '[0-9]*' AND hyomensui_ritsu NOT GLOB '*[^0-9.]*' AND hyomensui_ritsu NOT GLOB '*.' AND hyomensui_ritsu NOT GLOB '*.*.*')),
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
