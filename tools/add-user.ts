// 利用者を足す (最初の版は、利用者の登録・パスワード変更の画面を作らない。設計書 7.1)。
//   node tools/add-user.ts <DB のファイル> <ログイン ID> <kanri|ippan> <氏名>
// パスワードは、環境変数 SHUKKA_USER_PASSWORD があればその値 (12 文字以上)、なければ乱数で作って標準出力に 1 度だけ出す。
// パスワードをソースやリポジトリに書かない。同じログイン ID があれば上書きせず止まる。
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseRole } from '../src/domain/auth-policy.ts';
import { openExistingDb } from '../src/db/connection.ts';
import { createUser } from '../src/usecase/auth.ts';

const GENERATED_BYTES = 15; // base64url で 20 文字

async function main(args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  const [file, loginId, roleText, shimei] = args;
  const role = parseRole(roleText ?? '');
  if (args.length !== 4 || file === undefined || loginId === undefined || role === null || shimei === undefined) {
    process.stderr.write('使い方: node tools/add-user.ts <DB のファイル> <ログイン ID> <kanri|ippan> <氏名>\n');
    return 2;
  }
  const given = env['SHUKKA_USER_PASSWORD'];
  const password = given !== undefined && given !== '' ? given : randomBytes(GENERATED_BYTES).toString('base64url');
  const generated = password !== given;
  const db = openExistingDb(file);
  try {
    const result = await createUser(db, { loginId, shimei, role, password });
    if (!result.ok) {
      const messages = result.error.kind === 'nyuryoku' ? result.error.errors.map((e) => e.message).join('\n') : '登録できませんでした';
      process.stderr.write(`${messages}\n`);
      return 1;
    }
  } finally {
    db.close();
  }
  process.stdout.write(`利用者を作りました: ${loginId.trim()}（${role === 'kanri' ? '管理者' : '一般'}）\n`);
  if (generated) {
    const bar = '='.repeat(44);
    process.stdout.write(`${bar}\n ログイン ID: ${loginId.trim()}\n パスワード: ${password}\n （この 1 回だけ表示します。控えてください）\n${bar}\n`);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
