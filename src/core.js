// ── core: modules, settings, settings panel, toast ─────────────────────────
// every tweak is a module (src/modules/*.js) that registers itself with defineModule().
// the core loads each module's settings, starts the switched-on ones (each on its own, so one
// broken module can't take the others down) and builds one settings panel for all of them.

// a second copy (installed twice, or in two managers) would run every tweak twice
// (a flag on the page's window: at document-start there is no <html> element yet)
if (unsafeWindow.xtweaksLoaded) return;
unsafeWindow.xtweaksLoaded = true;

const LOG = '[xtweaks]';
const IMAGE_PAGE = location.hostname === 'pbs.twimg.com';

/**
 * @typedef {object} Module
 * @property {string} id         storage key and css prefix (`xt-<id>-…`), never renamed
 * @property {string} name       switch label in the panel
 * @property {string} [hint]     one line under the switch
 * @property {object} defaults   the module's settings
 * @property {Array} fields      [[section, [[key, label, control, hint?]]]]; control: 'switch' | 'text' | 'text:<placeholder>' | [[value, text]]
 * @property {(settings: object) => void} [load]   fixes stored values after loading (e.g. a removed preset)
 * @property {(key: string, value: any) => any} [clean]  cleans a form value before it is saved
 * @property {(inputs: object) => void} [sync]     enables / disables fields that depend on others
 * @property {(key: string, input: HTMLElement) => HTMLElement | void} [helper]  extra controls under a field's row
 * @property {(settings: object) => ({ refresh?: () => void } | void)} start  runs once, if switched on; without
 *   refresh, changed settings apply after reloading x
 * @property {boolean} [imagePages]  also runs on photo pages (pbs.twimg.com/media/…)
 */
/** @type {Module[]} */
const MODULES = [];
const defineModule = (mod) => MODULES.push(mod);

const enabled = GM_getValue('modules', {});
const isOn = (mod) => enabled[mod.id] !== false;
const store = {};
const running = {};

function h(tag, props, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter(Boolean));
  return el;
}

function isDark() {
  const theme = document.documentElement.dataset.theme;
  if (theme) return theme !== 'light';
  const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255]).map(Number);
  return r + g + b < 384;
}

let toastTimer;
function toast(text) {
  let el = document.querySelector('.xt-toast');
  if (!el) document.body.append((el = h('div', { className: 'xt-toast', role: 'status' })));
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2500);
}

function startModules() {
  for (const mod of MODULES) {
    store[mod.id] = { ...mod.defaults, ...GM_getValue(mod.id, {}) };
    if (IMAGE_PAGE && !mod.imagePages) continue;
    try {
      mod.load?.(store[mod.id]);
      if (isOn(mod)) running[mod.id] = mod.start(store[mod.id]) || {};
    } catch (err) {
      console.error(LOG, `${mod.id} failed to start`, err);
    }
  }
}

// ── settings panel ───────────────────────────────────────────────────────
// shared with the author's standalone userscripts (xembed, xsave, twOpenOriginalImage): opening one settings
// panel closes the others. the name is a contract between all of them.
const PANEL_EVENT = '13c37:settings-open';
let announcing = false;

function openSettings() {
  if (document.querySelector('.xt-overlay')) return;
  announcing = true;
  document.dispatchEvent(new CustomEvent(PANEL_EVENT));
  announcing = false;

  /** inputs[module id] = { '': module switch, [key]: field } */
  const inputs = {};
  const control = (id, key, kind) => {
    const input = kind === 'switch' ? h('input', { type: 'checkbox', role: 'switch', className: 'xt-switch' })
      : typeof kind === 'string' ? h('input', { type: 'text', spellcheck: false, placeholder: kind.slice(5) })
      : h('select', {}, ...kind.map(([value, text]) => h('option', { value, textContent: text })));
    input.dataset.key = key ? `${id}.${key}` : id;
    (inputs[id] ||= {})[key] = input;
    return input;
  };
  const row = (input, label, hint, className = 'xt-row') =>
    h('label', { className }, h('span', { textContent: label }, hint && h('small', { textContent: hint })), input);
  const section = (mod) => h('section', { className: 'xt-module' },
    row(control(mod.id, '', 'switch'), mod.name, mod.hint, 'xt-row xt-head'),
    ...mod.fields.map(([title, rows]) => h('div', { className: 'xt-fields' },
      h('h3', { textContent: title }),
      ...rows.map(([key, label, kind, hint]) => {
        const input = control(mod.id, key, kind);
        const more = mod.helper?.(key, input);
        return more ? h('div', { className: 'xt-field' }, row(input, label, hint), more) : row(input, label, hint);
      }))));

  const value = (input) => (input.type === 'checkbox' ? input.checked : input.value);
  const sync = () => {
    for (const mod of MODULES) {
      const { '': on, ...fields } = inputs[mod.id];
      for (const input of Object.values(fields)) input.disabled = !on.checked;
      if (on.checked) mod.sync?.(fields);
    }
  };
  const fill = (values, modules) => {
    for (const mod of MODULES) {
      for (const [key, input] of Object.entries(inputs[mod.id])) {
        input[input.type === 'checkbox' ? 'checked' : 'value'] = key ? values(mod)[key] : modules(mod);
        if (input.type === 'text') input.dispatchEvent(new Event('input'));
      }
    }
    sync();
  };
  // changes save as they are made (switches act at once, see docs/settings-panel.md); a reload hint waits for close
  const onAtOpen = Object.fromEntries(MODULES.map((mod) => [mod.id, isOn(mod)]));
  let apply = false;
  const applied = (mod) => {
    if (running[mod.id]?.refresh) running[mod.id].refresh();
    else if (running[mod.id]) apply = true;
  };
  // another tab may have saved since this page loaded: take its values over first, or the next change here would undo them
  Object.assign(enabled, GM_getValue('modules', {}));
  for (const mod of MODULES) {
    const settings = store[mod.id];
    const before = JSON.stringify(settings);
    Object.assign(settings, mod.defaults, GM_getValue(mod.id, {}));
    mod.load?.(settings);
    if (JSON.stringify(settings) !== before) applied(mod);
  }
  let filling = true;
  const save = () => {
    if (filling) return;
    for (const mod of MODULES) {
      const { '': on, ...fields } = inputs[mod.id];
      const settings = store[mod.id];
      const before = JSON.stringify(settings);
      for (const [key, input] of Object.entries(fields)) settings[key] = mod.clean ? mod.clean(key, value(input)) : value(input);
      enabled[mod.id] = on.checked;
      if (JSON.stringify(settings) === before) continue;
      GM_setValue(mod.id, { ...settings });
      applied(mod);
    }
    GM_setValue('modules', { ...enabled });
  };
  const close = () => {
    overlay.remove();
    theme.disconnect();
    clearTimeout(resetTimer);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener(PANEL_EVENT, onOtherPanel);
    if (MODULES.some((mod) => isOn(mod) !== onAtOpen[mod.id])) toast('Reload x to switch tweaks on or off');
    else if (apply) toast('Reload x to apply the changes');
  };
  const onOtherPanel = () => announcing || close();
  // keep tab inside the dialog
  const trapTab = (e) => {
    const all = [...panel.querySelectorAll('a[href], button, input, select')].filter((el) => !el.disabled && el.offsetParent);
    const first = all[0];
    const last = all[all.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel)) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && at === last) (e.preventDefault(), first.focus());
  };
  const onKey = (e) => {
    if (e.key === 'Escape') (e.stopPropagation(), close());
    else if (e.key === 'Tab') trapTab(e);
  };
  // reset applies at once, so it asks twice
  let resetTimer;
  const resetLabel = 'reset to defaults';
  const reset = h('button', { type: 'button', textContent: resetLabel, className: 'xt-link xt-reset', onclick: () => {
    if (reset.textContent === resetLabel) {
      reset.textContent = 'click again to reset';
      resetTimer = setTimeout(() => (reset.textContent = resetLabel), 3000);
      return;
    }
    clearTimeout(resetTimer);
    reset.textContent = resetLabel;
    filling = true;
    fill((mod) => mod.defaults, () => true);
    filling = false;
    save();
  } });
  const link = (href, textContent, title) => h('a', { href, textContent, title, target: '_blank', rel: 'noopener' });

  const panel = h('div', { className: `xt-panel${isDark() ? ' xt-dark' : ''}`, role: 'dialog', ariaModal: 'true', tabIndex: -1 },
    h('header', {},
      h('h2', { id: 'xt-title' }, link('https://github.com/13c37/xtweaks', 'xtweaks', 'xtweaks on github'),
        h('span', { className: 'xt-version', textContent: `v${GM_info.script.version}` })),
      h('button', { type: 'button', className: 'xt-x', ariaLabel: 'close', title: 'close', onclick: close })),
    h('main', {}, ...MODULES.map(section)),
    h('footer', {},
      reset,
      h('span', { className: 'xt-by' }, 'maintained by ', link('https://github.com/13c37', '13c37', '13c37 on github'))));
  panel.setAttribute('aria-labelledby', 'xt-title');
  const overlay = h('div', { className: 'xt-overlay', onclick: (e) => { if (e.target === overlay) close(); } }, panel);
  // follow x's theme while the panel is open: new x sets <html data-theme>, old x the body background
  const theme = new MutationObserver(() => panel.classList.toggle('xt-dark', isDark()));
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  theme.observe(document.body, { attributes: true, attributeFilter: ['style'] });
  overlay.addEventListener('change', () => (sync(), save()));
  overlay.addEventListener('input', save);
  fill((mod) => store[mod.id], isOn);
  filling = false;
  document.addEventListener('keydown', onKey, true);
  document.addEventListener(PANEL_EVENT, onOtherPanel);
  document.body.append(overlay);
  panel.focus();
}

// ── settings entry in x's nav ────────────────────────────────────────────
// one "Scripts" entry above x's own "More" for all of the author's x scripts (docs/x-ui-rules.md, rule 10): a copy of
// x's More button, so it looks and collapses like x's own entries. a click asks every script for its row
// (NAV_EVENT); each one that runs adds a button to the menu that opens its panel. one script: its panel opens at once.
// the attribute names and the event are a contract between all of them; whichever script comes first adds the entry.
const NAV_EVENT = '13c37:settings-menu';
const NAV_ENTRY = 'data-13c37-settings';
const NAV_MENU = 'data-13c37-menu';
const GEAR = 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm-1.5 3.5a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0zM13.33 3h-2.66l-.5 2.4a7 7 0 0 0-1.6.93l-2.33-.78-1.33 2.3 1.83 1.63a7.1 7.1 0 0 0 0 1.84l-1.83 1.63 1.33 2.3 2.33-.78c.48.38 1.02.7 1.6.93l.5 2.4h2.66l.5-2.4a7 7 0 0 0 1.6-.93l2.33.78 1.33-2.3-1.83-1.63a7.1 7.1 0 0 0 0-1.84l1.83-1.63-1.33-2.3-2.33.78a7 7 0 0 0-1.6-.93zm-1.54 2h.42l.42 2.03.53.18c.62.21 1.18.54 1.66.96l.42.37 1.97-.66.21.36-1.55 1.38.11.55a5 5 0 0 1 0 1.92l-.11.55 1.55 1.38-.21.36-1.97-.66-.42.37c-.48.42-1.04.75-1.66.96l-.53.18-.42 2.03h-.42l-.42-2.03-.53-.18a5 5 0 0 1-1.66-.96l-.42-.37-1.97.66-.21-.36 1.55-1.38-.11-.55a5 5 0 0 1 0-1.92l.11-.55-1.55-1.38.21-.36 1.97.66.42-.37c.48-.42 1.04-.75 1.66-.96l.53-.18z';

// x's More button: the old layout's by test id, x-web's as the menu button of the nav that holds the home link
function moreButton() {
  const old = document.querySelector('[data-testid="AppTabBar_More_Menu"]');
  if (old) return old;
  const nav = document.querySelector('nav a[href="/home"]')?.closest('nav');
  return nav ? [...nav.querySelectorAll(':scope > button[aria-haspopup="menu"]')].pop() || null : null;
}

function navEntry() {
  if (document.querySelector(`[${NAV_ENTRY}]`)) return;
  const more = moreButton();
  if (!more) return;
  const entry = more.cloneNode(true);
  for (const name of ['id', 'aria-haspopup', 'aria-expanded', 'aria-controls', 'data-testid', 'data-slot', 'data-state', 'data-popup-open'])
    entry.removeAttribute(name);
  for (const el of entry.querySelectorAll('[id], [data-testid]')) (el.removeAttribute('id'), el.removeAttribute('data-testid'));
  entry.setAttribute(NAV_ENTRY, '');
  entry.setAttribute('aria-label', 'Scripts');
  entry.title = 'settings of the 13c37 scripts';
  // the icon: x's own svg element with a gear inside, so its size and colour stay x's
  const svg = entry.querySelector('svg');
  if (svg) {
    svg.removeAttribute('data-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.innerHTML = `<path d="${GEAR}"></path>`;
  }
  // the label: the last element with text and no children ("More", in any language)
  const label = [...entry.querySelectorAll('*')].filter((el) => !el.children.length && el.textContent.trim()).pop();
  if (label) (label.textContent = 'Scripts', label.removeAttribute('data-label'));
  entry.addEventListener('click', toggleMenu);
  more.before(entry);
}

function toggleMenu(e) {
  e.preventDefault();
  e.stopPropagation();
  const open = document.querySelector(`[${NAV_MENU}]`);
  if (open) return open.remove();
  const entry = e.currentTarget;
  const menu = h('div', { className: `xt-menu${isDark() ? ' xt-dark' : ''}`, role: 'menu' });
  menu.setAttribute(NAV_MENU, '');
  document.body.append(menu);
  // every script of the set adds its row now
  document.dispatchEvent(new CustomEvent(NAV_EVENT));
  const rows = [...menu.children];
  if (rows.length < 2) {
    menu.remove();
    return rows[0]?.click();
  }
  rows.sort((a, b) => a.textContent.localeCompare(b.textContent)).forEach((row) => menu.append(row));
  const box = entry.getBoundingClientRect();
  menu.style.left = `${Math.round(box.left)}px`;
  menu.style.bottom = `${Math.round(innerHeight - box.top + 4)}px`;
  const close = (ev) => {
    if (ev.type === 'keydown' ? ev.key !== 'Escape' : ev.type === 'pointerdown' && (menu.contains(ev.target) || entry.contains(ev.target))) return;
    menu.remove();
  };
  const off = new MutationObserver(() => {
    if (menu.isConnected) return;
    off.disconnect();
    document.removeEventListener('pointerdown', close, true);
    document.removeEventListener('keydown', close, true);
    window.removeEventListener('resize', close);
  });
  off.observe(document.body, { childList: true });
  document.addEventListener('pointerdown', close, true);
  document.addEventListener('keydown', close, true);
  window.addEventListener('resize', close);
  menu.querySelector('button')?.focus();
}

function navSettings() {
  // this script's row in the menu
  document.addEventListener(NAV_EVENT, () => {
    const menu = document.querySelector(`[${NAV_MENU}]`);
    menu?.append(h('button', { type: 'button', role: 'menuitem', textContent: 'xtweaks', onclick: () => (menu.remove(), openSettings()) }));
  });
  // x renders its nav late and again on some pages: add the entry whenever it's missing
  let queued = false;
  const check = () => {
    queued = false;
    navEntry();
  };
  // the script starts before the page has a body
  const watch = () => {
    new MutationObserver(() => queued || ((queued = true), requestAnimationFrame(check))).observe(document.body, { childList: true, subtree: true });
    check();
  };
  if (document.body) watch();
  else document.addEventListener('DOMContentLoaded', watch, { once: true });
}

const CORE_CSS = `
  .xt-menu { position: fixed; z-index: 2147483646; min-width: 180px; padding: 4px 0; border-radius: 16px; background: #fff; color: #0f1419;
    box-shadow: rgba(101, 119, 134, .2) 0 0 15px, rgba(101, 119, 134, .15) 0 0 3px 1px;
    font: 700 15px/20px var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif); }
  .xt-menu.xt-dark { background: #000; color: #e7e9ea; box-shadow: rgba(255, 255, 255, .2) 0 0 15px, rgba(255, 255, 255, .15) 0 0 3px 1px; }
  .xt-menu button { display: block; width: 100%; padding: 12px 16px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .xt-menu button:hover, .xt-menu button:focus-visible { outline: 0; background: rgba(15, 20, 25, .1); }
  .xt-menu.xt-dark button:hover, .xt-menu.xt-dark button:focus-visible { background: rgba(231, 233, 234, .1); }
  .xt-toast { position: fixed; left: 50%; bottom: 32px; transform: translateX(-50%); z-index: 2147483647; pointer-events: none;
    padding: 12px 16px; border-radius: 4px; background: var(--x-fg-brand, rgb(29, 155, 240)); color: #fff;
    font: 15px/20px var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif);
    box-shadow: rgba(101, 119, 134, .2) 0 0 15px, rgba(101, 119, 134, .15) 0 0 3px 1px; animation: xt-in .15s ease-out; }
  @keyframes xt-in { from { opacity: 0; transform: translate(-50%, 8px); } }
  .xt-overlay { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center; background: rgba(91, 112, 131, .4);
    font: 15px/1.35 var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif); }
  .xt-panel { color-scheme: light; --bg: #fff; --fg: #0f1419; --muted: #536471; --line: #cfd9de; --accent: var(--x-fg-brand, #1d9bf0);
    position: relative; inset: auto; display: block; margin: 0; padding: 0; border: 0;
    box-sizing: border-box; width: min(600px, calc(100vw - 32px)); max-height: calc(100vh - 32px); max-height: calc(100dvh - 32px);
    overflow: auto; overscroll-behavior: contain; outline: none;
    background: var(--bg); color: var(--fg); border-radius: 16px; box-shadow: 0 8px 28px rgba(0, 0, 0, .25); }
  .xt-panel.xt-dark { color-scheme: dark; --bg: #000; --fg: #e7e9ea; --muted: #71767b; --line: #333639; box-shadow: 0 0 0 1px #333639, 0 8px 28px rgba(0, 0, 0, .5); }
  .xt-panel * { box-sizing: border-box; font: inherit; color: inherit; }
  /* solid bars: nothing see-through (docs/settings-panel.md) */
  .xt-panel header, .xt-panel footer { position: sticky; z-index: 1; display: flex; align-items: center; gap: 12px; background: var(--bg); }
  .xt-panel header { top: 0; height: 53px; padding: 0 12px 0 20px; border-bottom: 1px solid var(--line); }
  .xt-panel footer { bottom: 0; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; padding: 12px 20px;
    border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
  .xt-panel h2 { display: flex; align-items: baseline; gap: 8px; min-width: 0; margin: 0 auto 0 0; }
  .xt-panel h2 a { font-size: 17px; font-weight: 700; text-decoration: none; white-space: nowrap; }
  .xt-panel h2 a:hover, .xt-by a:hover { text-decoration: underline; }
  .xt-version { color: var(--muted); font-size: 13px; }
  .xt-panel .xt-by a { color: inherit; text-decoration: none; }
  .xt-panel main { padding: 0 20px; }
  .xt-module { padding: 8px 0 12px; }
  .xt-module + .xt-module { border-top: 1px solid var(--line); }
  .xt-head > span { font-size: 17px; font-weight: 800; }
  .xt-head small { font-weight: 400; }
  .xt-panel h3 { margin: 10px 0 2px; color: var(--muted); font-size: 13px; font-weight: 700; }
  .xt-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 44px; padding: 8px 0; cursor: pointer; }
  .xt-row:has(:disabled) { opacity: .5; cursor: default; }
  .xt-fields:not(:has(:enabled)) h3 { opacity: .5; }
  .xt-row small { display: block; color: var(--muted); font-size: 13px; }
  .xt-row input[type="text"], .xt-row select { flex: none; width: 230px; padding: 8px 10px; border: 1px solid var(--line);
    border-radius: 6px; background: var(--bg); outline: none; }
  .xt-row input[type="text"]:focus, .xt-row select:focus { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .xt-switch { appearance: none; flex: none; position: relative; width: 44px; height: 24px; margin: 0; border-radius: 12px;
    background: var(--line); cursor: pointer; transition: background-color .2s; }
  .xt-switch::before { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%;
    background: #fff; transition: transform .2s; }
  .xt-switch:checked { background: var(--accent); }
  .xt-switch:checked::before { transform: translateX(20px); }
  .xt-panel button, .xt-link { border: 0; background: none; cursor: pointer; text-decoration: none; }
  .xt-link { color: var(--muted) !important; font-size: 14px; }
  .xt-link:hover { text-decoration: underline; }
  .xt-help { padding: 0 0 8px; }
  .xt-field:has(:disabled) .xt-help { opacity: .5; pointer-events: none; }
  .xt-example { margin-bottom: 8px; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
  .xt-tokens { display: flex; flex-wrap: wrap; gap: 6px; }
  .xt-panel .xt-token { padding: 3px 10px; border: 1px solid var(--line); border-radius: 9999px; color: var(--fg); font-size: 13px; }
  .xt-panel .xt-token:hover { border-color: var(--accent); color: var(--accent); }
  .xt-panel footer .xt-reset { padding: 0; color: #f4212e !important; font-size: 13px; }
  .xt-panel :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  /* round icon button, the cross drawn in css: no svg markup for x's trusted types */
  .xt-panel .xt-x { position: relative; flex: none; width: 36px; height: 36px; border-radius: 50%; transition: background-color .2s; }
  .xt-panel .xt-x:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .xt-x::before, .xt-x::after { content: ""; position: absolute; top: 17px; left: 9px; width: 18px; height: 2px; border-radius: 1px;
    background: var(--fg); transform: rotate(45deg); }
  .xt-x::after { transform: rotate(-45deg); }
  /* small screens: fill the screen, stack text fields and selects under their label */
  @media (max-width: 600px) {
    .xt-overlay { place-items: stretch; }
    .xt-panel { width: 100vw; max-height: none; height: 100vh; height: 100dvh; border-radius: 0; }
    .xt-row:has(input[type="text"], select) { flex-direction: column; align-items: stretch; gap: 8px; }
    .xt-row input[type="text"], .xt-row select { width: 100%; }
  }
  @media (prefers-reduced-motion: reduce) { .xt-panel *, .xt-panel *::before { transition: none !important; } }
`;
