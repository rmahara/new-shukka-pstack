import type Database from 'better-sqlite3';
import type { SessionUser } from '../usecase/auth.ts';

export type AppDeps = {
  readonly db: Database.Database;
  /** セッションのクッキーに署名する秘密の値。環境変数から渡す (ソースに書かない) */
  readonly sessionSecret: string;
  readonly now: () => Date;
  /** HTTPS で配るなら true。クッキーに Secure を付ける */
  readonly secureCookie: boolean;
};

export type Env = { Variables: { user: SessionUser; token: string } };
