// 空の新 DB を作る (旧 DB から移さずに、新しく始めるとき)。スキーマと、旧の既定値の設定だけを入れる。
//   node tools/init-db.ts <作る DB のファイル>
// ファイルがすでにあれば何もせず止まる (実データを消さないため)。
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { applySchema } from '../src/db/apply-schema.ts';
import { openDb } from '../src/db/connection.ts';
import { ensureSettei } from '../src/usecase/settei.ts';

function main(args: readonly string[]): number {
  const [file] = args;
  if (args.length !== 1 || file === undefined) {
    process.stderr.write('使い方: node tools/init-db.ts <作る DB のファイル>\n');
    return 2;
  }
  if (existsSync(file)) {
    process.stderr.write(`すでにあります。何もしません: ${file}\n`);
    return 1;
  }
  const db = openDb(file);
  try {
    applySchema(db);
    ensureSettei(db);
  } finally {
    db.close();
  }
  process.stdout.write(`作りました: ${file}\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
