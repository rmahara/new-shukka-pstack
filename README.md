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
