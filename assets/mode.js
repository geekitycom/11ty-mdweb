(() => {
  const root = document.documentElement;
  const button = document.querySelector('.mode-toggle');
  if (!button) return;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const system = () => (dark.matches ? 'dark' : 'light');
  const shown = () => root.dataset.mode ?? system();
  const label = () => {
    const text = `Switch to ${shown() === 'dark' ? 'light' : 'dark'} mode`;
    button.title = text;
    button.setAttribute('aria-label', text);
  };
  // A choice is kept only while it differs from the system setting.
  const show = (mode) => {
    const matches = mode === system();
    if (matches) delete root.dataset.mode;
    else root.dataset.mode = mode;
    try {
      if (matches) localStorage.removeItem('mode');
      else localStorage.setItem('mode', mode);
    } catch {}
    label();
  };
  button.hidden = false;
  label();
  dark.addEventListener('change', () => show(shown()));
  button.addEventListener('click', () => show(shown() === 'dark' ? 'light' : 'dark'));
})();
