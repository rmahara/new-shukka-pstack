// 小さな補助だけ (設計書 1.1)。業務のルールは持たない。サーバーの検査が正。
// data-confirm のあるフォームは、送る前に確認を出す。
// data-guard のあるフォームは、入力を変えたまま別のページへ移ろうとしたときに、ブラウザーの警告を出す。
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
    dirty = false;
  });
  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault();
  });
})();
