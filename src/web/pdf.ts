// PDF を返す HTTP の応答。保存させるか、画面の中 (iframe) に出すかを Content-Disposition で決める (設計書 6.4)。
import type { Context } from 'hono';

/** 日本語のファイル名は filename* (RFC 5987) で渡す。filename は読めない相手のための ASCII の代わりの名前 */
function contentDisposition(type: 'inline' | 'attachment', fileName: string): string {
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="report.pdf"; filename*=UTF-8''${encoded}`;
}

export function pdfResponse(c: Context, bytes: Uint8Array, fileName: string, attachment: boolean): Response {
  return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': contentDisposition(attachment ? 'attachment' : 'inline', fileName),
    'X-Content-Type-Options': 'nosniff',
  });
}
