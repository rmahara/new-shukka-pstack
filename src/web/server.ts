// サーバーの起動。使い方: node src/web/server.ts <DB のファイル>
//   環境変数 (すべて任意)
//     PORT                    待ち受けるポート。既定 3000
//     SHUKKA_HOST             待ち受けるアドレス。既定 127.0.0.1 (社内 LAN に出すなら 0.0.0.0)
//     SHUKKA_SESSION_SECRET   セッションのクッキーの署名に使う秘密の値 (32 文字以上)。なければ起動のたびに作る (再起動で全員ログインし直し)
//     SHUKKA_COOKIE_SECURE    1 なら、クッキーに Secure を付ける (HTTPS で配るとき)
import { serve } from '@hono/node-server';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { openExistingDb } from '../db/connection.ts';
import { createApp } from './app.ts';

const MIN_SECRET_LENGTH = 32;
const DEFAULT_PORT = 3000;

function sessionSecret(env: NodeJS.ProcessEnv): string {
  const given = env['SHUKKA_SESSION_SECRET'];
  if (given === undefined || given === '') {
    process.stderr.write('SHUKKA_SESSION_SECRET がないので、この起動だけの値を作ります。再起動すると全員ログインし直しになります。\n');
    return randomBytes(32).toString('hex');
  }
  if (given.length < MIN_SECRET_LENGTH) throw new Error(`SHUKKA_SESSION_SECRET は ${MIN_SECRET_LENGTH} 文字以上にしてください`);
  return given;
}

function main(args: readonly string[], env: NodeJS.ProcessEnv): void {
  const [dbFile] = args;
  if (args.length !== 1 || dbFile === undefined) throw new Error('使い方: node src/web/server.ts <DB のファイル>');
  const port = Number(env['PORT'] ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT が正しくありません: ${String(env['PORT'])}`);
  const hostname = env['SHUKKA_HOST'] ?? '127.0.0.1';
  const app = createApp({ db: openExistingDb(dbFile), sessionSecret: sessionSecret(env), secureCookie: env['SHUKKA_COOKIE_SECURE'] === '1' });
  serve({ fetch: app.fetch, port, hostname }, (info) => {
    process.stdout.write(`起動しました: http://${info.address}:${info.port}/\n`);
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2), process.env);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
