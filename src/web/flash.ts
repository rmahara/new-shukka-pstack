// 完了のメッセージを 1 回だけ出す (設計書 6.3)。POST のあとのリダイレクト先で読み、読んだら消す。
// メッセージはサーバーが作った文で、画面ではエスケープして出す。
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

const FLASH_COOKIE = 'shukka_flash';

export const setFlash = (c: Context, message: string): void => {
  setCookie(c, FLASH_COOKIE, message, { path: '/', httpOnly: true, sameSite: 'Lax', maxAge: 60 });
};

export function takeFlash(c: Context): string | null {
  const message = getCookie(c, FLASH_COOKIE);
  if (message === undefined) return null;
  deleteCookie(c, FLASH_COOKIE, { path: '/' });
  return message;
}
