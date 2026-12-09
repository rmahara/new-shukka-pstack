# new-shukka-pstack

生コン出荷管理システム(旧 `legacy-shukka`、C# WinForms + SQLite)を Web システムに刷新するための作業リポジトリ。
pstack(`michael-denyer/pstack-claude`)を使って進める。

## 開発環境

- Claude Code 2.1.292 以上
- このフォルダを開くと、`.claude/settings.json` の設定により pstack プラグインの導入が促される

## 旧 DB の移行

旧 DB(`legacy-shukka/publish/shukka.db`)を読み取り専用で開き、新 DB のファイルを作る(設計書 2.6)。新 DB のファイルがすでにあれば書かずに止まる。

```
npm run migrate -- <旧 DB のファイル> <作る新 DB のファイル>
```

事前検査で問題が見つかると、新 DB を作らずに一覧を出して終了コード 1 で止まる。実サンプル DB に対する突き合わせ(件数、全行の全列、外部キー、integrity_check、P2 の照合)は、パスを環境変数で渡したときだけ走る。

```
LEGACY_SHUKKA_DB=../legacy-shukka/publish/shukka.db npm run test:real-sample
```

## 起動の手順(認証とマスタの画面)

最初の 1 回は、DB を作り、利用者を足してから起動する。DB のファイル(`*.db`)、パスワード、署名の秘密の値は、リポジトリに入れない。

1. DB を作る。次のどちらか。
   - 旧 DB から移す: `npm run migrate -- <旧 DB のファイル> <新 DB のファイル>`
   - 空の DB から始める: `npm run init-db -- <新 DB のファイル>`
2. 利用者を足す。権限は `kanri`(管理者)か `ippan`(一般)。
   ```
   npm run add-user -- <新 DB のファイル> <ログイン ID> <kanri|ippan> <氏名>
   ```
   パスワードは、環境変数 `SHUKKA_USER_PASSWORD`(12 文字以上)があればその値にする。なければ乱数で作り、標準出力に 1 度だけ出す。同じログイン ID があれば止まる。
3. 起動する。
   ```
   npm start -- <新 DB のファイル>
   ```
   `http://127.0.0.1:3000/` を開く。環境変数(すべて任意)。

   | 名前 | 内容 |
   |---|---|
   | `PORT` | 待ち受けるポート。既定 3000 |
   | `SHUKKA_HOST` | 待ち受けるアドレス。既定 `127.0.0.1`。社内 LAN に出すときは `0.0.0.0` |
   | `SHUKKA_SESSION_SECRET` | クッキーの署名の秘密の値(32 文字以上)。なければ起動ごとに作る(再起動で全員ログインし直し) |
   | `SHUKKA_COOKIE_SECURE` | `1` でクッキーに Secure を付ける。HTTPS で配るときに付ける |

ログインに 5 回失敗すると、その ID は 15 分入れない。セッションは 12 時間。パスワードを忘れたときの再設定の画面はない(`add-user` は同じ ID を上書きしない)。
