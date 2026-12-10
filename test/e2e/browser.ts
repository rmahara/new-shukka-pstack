// 通しの確認 (E2E) の道具。ブラウザーの代わりに、クッキーを覚えて HTTP を送る。
// 送り先は差し替えられる。app.request() (ネットワークなし) でも、実サーバーへの fetch でも、同じシナリオが走る。
export type Fetcher = (path: string, init: RequestInit) => Promise<Response>;

export class Browser {
  private readonly jar = new Map<string, string>();

  private readonly fetcher: Fetcher;
  private readonly origin: string;

  constructor(fetcher: Fetcher, origin: string) {
    this.fetcher = fetcher;
    this.origin = origin;
  }

  /** 持っているクッキー (名前=値)。テストが「古いクッキーを使い回す」ときに取り出す */
  cookieHeader(): string {
    return [...this.jar.values()].join('; ');
  }

  withCookie(header: string): Browser {
    const other = new Browser(this.fetcher, this.origin);
    for (const pair of header.split('; ').filter((p) => p !== '')) other.jar.set(pair.slice(0, pair.indexOf('=')), pair);
    return other;
  }

  private remember(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0] ?? '';
      const name = pair.slice(0, pair.indexOf('='));
      if (/max-age=0/i.test(line) || pair.endsWith('=')) this.jar.delete(name);
      else this.jar.set(name, pair);
    }
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return this.jar.size === 0 ? extra : { ...extra, Cookie: this.cookieHeader() };
  }

  async get(path: string): Promise<Response> {
    const res = await this.fetcher(path, { method: 'GET', headers: this.headers(), redirect: 'manual' });
    this.remember(res);
    return res;
  }

  /** フォームの POST。origin が null なら Origin を付けない (CSRF の確認用) */
  async post(path: string, values: Record<string, string>, origin: string | null = this.origin): Promise<Response> {
    const headers = this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', ...(origin === null ? {} : { Origin: origin }) });
    const res = await this.fetcher(path, { method: 'POST', headers, body: new URLSearchParams(values).toString(), redirect: 'manual' });
    this.remember(res);
    return res;
  }
}

/** HTML の input の値 (name を先に書いたもの)。エスケープは元に戻さない */
export function inputValue(html: string, name: string): string | null {
  const m = new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`).exec(html);
  return m?.[1] ?? null;
}

/** 名前が prefix + 数字の input を、数字 → 値で集める (配合の単位量の欄など) */
export function inputsByPrefix(html: string, prefix: string): ReadonlyMap<number, string> {
  const found = new Map<number, string>();
  for (const m of html.matchAll(new RegExp(`<input[^>]*name="${prefix}(\\d+)"[^>]*value="([^"]*)"`, 'g'))) found.set(Number(m[1]), m[2] ?? '');
  return found;
}
