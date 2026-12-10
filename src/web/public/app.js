// 小さな補助だけ (設計書 1.1)。業務のルールは持たない。サーバーの検査が正。
// data-confirm のあるフォームは、送る前に確認を出す。
// data-guard のあるフォームは、入力を変えたまま別のページへ移ろうとしたときに、ブラウザーの警告を出す。
// data-guard のあるフォーム (入力欄のあるデータ入力フォーム) の中では、Enter で送信せず、次の欄へ移る (下の keydown)。
(() => {
  let dirty = false;
  document.addEventListener('input', (event) => {
    if (event.target instanceof Element && event.target.closest('form[data-guard]')) dirty = true;
  });
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const message = form.dataset['confirm'];
    if (message !== undefined && !window.confirm(message)) {
      event.preventDefault();
      return;
    }
    // 入力欄のあるフォームを送ったときだけ、警告を解く (別のフォーム、たとえば出荷日の「表示」を送っても、入力中の値は消えるので警告を残す)
    if (form.hasAttribute('data-guard')) dirty = false;
  });
  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault();
  });

  // Enter / Shift+Enter でフォームの欄を DOM の順に移る (表も、行の右端から下の行の左へ。欠けたセルは DOM にないので飛ぶ)。
  // 移る先は、見えていて、無効でも読み取り専用でもない欄。ボタンは移る先にしない (最後の欄の Enter は何もしない)。
  const NAV_FIELDS = 'input:not([type=hidden], [type=submit], [type=button], [type=reset], [type=image]), select, textarea';
  const BUTTONS = 'button, input[type=submit], input[type=button], input[type=reset], input[type=image]';
  const isNavigable = (el) =>
    !el.disabled && !el.readOnly && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.ctrlKey || event.altKey || event.metaKey) return;
    // IME の変換確定の Enter (isComposing、Safari は keyCode 229) は、IME に任せる
    if (event.isComposing || event.keyCode === 229) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const form = target.closest('form[data-guard]');
    if (form === null) return;
    if (target.matches('textarea')) return; // 改行
    if (target.matches(BUTTONS)) {
      event.preventDefault(); // ボタンは Space で決める。Enter では押せない
      return;
    }
    if (!target.matches(NAV_FIELDS)) return;
    event.preventDefault(); // 送信しない
    const fields = [...form.querySelectorAll(NAV_FIELDS)].filter(isNavigable);
    const next = fields[fields.indexOf(target) + (event.shiftKey ? -1 : 1)];
    if (next === undefined) return;
    next.focus();
    if (typeof next.select === 'function') next.select();
  });
})();
