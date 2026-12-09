// パスワードの塩つきハッシュ (設計書 7.1)。node:crypto の scrypt。web/usecase 層に置く (domain/ に node 組み込みを入れない)。
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const PARAMS = { N: 16384, r: 8, p: 1 } as const;
/** 保存した文字から読んだ係数の上限。壊れた値や細工した値でメモリを食わないため */
const MAX_N = 2 ** 17;
const MAX_R = 16;
const MAX_P = 4;
/** これより長いパスワードはハッシュにかけず、誤りにする (長い入力で CPU を使わせないため) */
export const PASSWORD_MAX_LENGTH = 256;
export const PASSWORD_MIN_LENGTH = 12;

const derive = (password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { ...options, maxmem: 256 * (options.N ?? 0) * (options.r ?? 0) }, (error, key) => (error ? reject(error) : resolve(key)));
  });

/** `scrypt$N$r$p$塩$ハッシュ` (塩とハッシュは base64)。係数も入れるので、後で係数を上げても古いハッシュを確かめられる */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
}

function parseHash(stored: string): { options: { N: number; r: number; p: number }; salt: Buffer; key: Buffer } | null {
  const [kind, n, r, p, salt, key, ...rest] = stored.split('$');
  if (kind !== 'scrypt' || rest.length > 0 || salt === undefined || key === undefined) return null;
  const options = { N: Number(n), r: Number(r), p: Number(p) };
  const isPowerOfTwo = Number.isInteger(options.N) && options.N >= 2 && (options.N & (options.N - 1)) === 0;
  const valid = isPowerOfTwo && options.N <= MAX_N && Number.isInteger(options.r) && options.r >= 1 && options.r <= MAX_R && Number.isInteger(options.p) && options.p >= 1 && options.p <= MAX_P;
  return valid ? { options, salt: Buffer.from(salt, 'base64'), key: Buffer.from(key, 'base64') } : null;
}

/** 合っていれば true。形が壊れた保存値は false (例外にしない)。比べるときは時間を一定にする */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseHash(stored);
  if (parsed === null || password.length > PASSWORD_MAX_LENGTH) return false;
  const key = await derive(password, parsed.salt, parsed.options);
  return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
}
