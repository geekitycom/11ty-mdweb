import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const headScript = read('_site/index.html').match(/<script>(try\{var m=.*?)<\/script>/)[1];
const modeScript = read('assets/mode.js');

/** A reader whose system setting and saved choice outlive a page load. */
function reader(system, saved) {
  const storage = new Map(saved ? [['mode', saved]] : []);
  let page;
  const load = () => {
    const button = { listeners: {}, addEventListener: (type, run) => (button.listeners[type] = run), setAttribute: (name, value) => (button[name] = value) };
    const query = { get matches() { return system === 'dark'; }, addEventListener: (_, run) => (query.changed = run) };
    const context = {
      document: { documentElement: { dataset: {} }, querySelector: () => button },
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: (key) => storage.delete(key),
      },
      matchMedia: () => query,
    };
    runInNewContext(headScript, context);
    runInNewContext(modeScript, context);
    page = { button, query, root: context.document.documentElement };
  };
  load();
  return {
    load,
    click: () => page.button.listeners.click(),
    setSystem(mode, { open = true } = {}) {
      system = mode;
      if (open) page.query.changed();
    },
    state: () => ({ shown: page.root.dataset.mode ?? system, saved: storage.get('mode'), label: page.button['aria-label'] }),
  };
}

const LIGHT = { shown: 'light', saved: undefined, label: 'Switch to dark mode' };
const DARK = { shown: 'dark', saved: undefined, label: 'Switch to light mode' };

test('the page shows the system mode and saves nothing', () => {
  assert.deepEqual(reader('light').state(), LIGHT);
  assert.deepEqual(reader('dark').state(), DARK);
});

test('a click saves the other mode, and a second click goes back to the system', () => {
  for (const [system, first, second] of [['light', { ...DARK, saved: 'dark' }, LIGHT], ['dark', { ...LIGHT, saved: 'light' }, DARK]]) {
    const visit = reader(system);
    visit.click();
    assert.deepEqual(visit.state(), first);
    visit.load();
    assert.deepEqual(visit.state(), first);
    visit.click();
    assert.deepEqual(visit.state(), second);
  }
});

test('a saved mode is dropped when the system changes to it, with the page open or closed', () => {
  for (const open of [true, false]) {
    const visit = reader('light');
    visit.click();
    visit.setSystem('dark', { open });
    if (!open) visit.load();
    assert.deepEqual(visit.state(), DARK);
    visit.setSystem('light');
    assert.deepEqual(visit.state(), LIGHT);
  }
});

test('a saved mode that is unknown is ignored', () => {
  assert.equal(reader('light', 'system').state().shown, 'light');
});
