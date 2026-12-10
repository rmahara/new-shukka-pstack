// 表示テーマ (システム / ライト / ダーク) の保存と適用。業務のルールは持たない。
// <head> で同期に読み込み、最初の描画の前に <html data-theme> を決める (ちらつき防止)。defer にしない。
// システム (既定) のときは属性を付けず、CSS の color-scheme (prefers-color-scheme) に任せる。OS の設定の変更には CSS が追従する。
// 保存先は localStorage だけ (サーバーにも Cookie にも送らない)。壊れた値や、使えない環境 (例外) はシステムとして扱う。
(() => {
  const KEY = 'shukka-theme';
  const MODES = ['system', 'light', 'dark'];
  const root = document.documentElement;

  const read = () => {
    try {
      const value = localStorage.getItem(KEY);
      return MODES.includes(value) ? value : 'system';
    } catch {
      return 'system';
    }
  };
  const apply = (mode) => {
    if (mode === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', mode);
  };
  const mark = (mode) => {
    for (const button of document.querySelectorAll('[data-theme-choice]')) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-theme-choice') === mode));
    }
  };

  apply(read());

  document.addEventListener('DOMContentLoaded', () => mark(read()));
  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-theme-choice]') : null;
    const mode = button?.getAttribute('data-theme-choice');
    if (!MODES.includes(mode)) return;
    try {
      if (mode === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch {
      // 保存できなくても、この画面では切り替える
    }
    apply(mode);
    mark(mode);
  });
  // ほかのタブで切り替えたときも揃える
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    const mode = read();
    apply(mode);
    mark(mode);
  });
})();
