(() => {
  const root = document.documentElement;
  const button = document.querySelector('.mode-toggle');
  if (!button) return;
  const isDark = () =>
    (root.dataset.mode ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  const sync = () => button.setAttribute('aria-pressed', String(isDark()));
  button.hidden = false;
  sync();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync);
  button.addEventListener('click', () => {
    root.dataset.mode = isDark() ? 'light' : 'dark';
    try {
      localStorage.setItem('mode', root.dataset.mode);
    } catch {}
    sync();
  });
})();
