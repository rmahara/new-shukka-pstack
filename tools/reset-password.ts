// 利用者のパスワードを再設定する (忘れたとき用。画面はない)。
//   node tools/reset-password.ts <DB のファイル> <ログイン ID>
// 新しいパスワードは、環境変数 SHUKKA_USER_PASSWORD があればその値 (12 文字以上)、なければ乱数で作って標準出力に 1 度だけ出す。
// 失敗の回数とロックも戻し、その利用者のログイン中の状態は消える。サーバーは止めなくてよい。
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { openExistingDb } from '../src/db/connection.ts';
import { resetPassword } from '../src/usecase/auth.ts';

const GENERATED_BYTES = 15; // base64url で 20 文字

async function main(args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  const [file, loginId] = args;
  if (args.length !== 2 || file === undefined || loginId === undefined) {
    process.stderr.write('使い方: node tools/reset-password.ts <DB のファイル> <ログイン ID>\n');
    return 2;
  }
  const given = env['SHUKKA_USER_PASSWORD'];
  const password = given !== undefined && given !== '' ? given : randomBytes(GENERATED_BYTES).toString('base64url');
  const generated = password !== given;
  const db = openExistingDb(file);
  try {
    const result = await resetPassword(db, loginId, password);
    if (!result.ok) {
      const messages = result.error.kind === 'nyuryoku' ? result.error.errors.map((e) => e.message).join('\n') : '再設定できませんでした';
      process.stderr.write(`${messages}\n`);
      return 1;
    }
  } finally {
    db.close();
  }
  process.stdout.write(`パスワードを再設定しました: ${loginId.trim()}\n`);
  if (generated) {
    const bar = '='.repeat(44);
    process.stdout.write(`${bar}\n ログイン ID: ${loginId.trim()}\n パスワード: ${password}\n （この 1 回だけ表示します。控えてください）\n${bar}\n`);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
