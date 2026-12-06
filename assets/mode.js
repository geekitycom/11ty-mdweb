(() => {
  const root = document.documentElement;
  const button = document.querySelector('.mode-toggle');
  if (!button) return;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const names = { system: 'System', light: 'Light', dark: 'Dark' };
  const current = () => root.dataset.mode ?? 'system';
  // System, then the mode the system is not in, then the one it is in, so
  // every click but the last changes the page.
  const after = (mode) => {
    const same = system.matches ? 'dark' : 'light';
    const opposite = system.matches ? 'light' : 'dark';
    return { system: opposite, [opposite]: same, [same]: 'system' }[mode];
  };
  const sync = () => {
    button.textContent = `Mode: ${names[current()]}`;
    button.title = `Switch to ${names[after(current())].toLowerCase()} mode`;
  };
  button.hidden = false;
  sync();
  system.addEventListener('change', sync);
  button.addEventListener('click', () => {
    const mode = after(current());
    if (mode === 'system') delete root.dataset.mode;
    else root.dataset.mode = mode;
    try {
      if (mode === 'system') localStorage.removeItem('mode');
      else localStorage.setItem('mode', mode);
    } catch {}
    sync();
  });
})();
