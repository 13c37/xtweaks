// ── core: modules, settings, settings panel, toast ─────────────────────────
// APP (written by build.js) says which script this is: xtweaks with every module, or a single script with one.
// every tweak is a module (src/modules/*.js) that registers itself with defineModule().
// the core loads each module's settings, starts the switched-on ones (each on its own, so one
// broken module can't take the others down) and builds one settings panel for all of them.

// a second copy (installed twice, or in two managers) would run every tweak twice
// (a flag on the page's window: at document-start there is no <html> element yet)
if (unsafeWindow[`${APP.name}Loaded`]) return;
unsafeWindow[`${APP.name}Loaded`] = true;

const LOG = `[${APP.name}]`;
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
 * @property {(settings: object) => ({ refresh?: () => void, spots?: () => Spot[] } | void)} start  runs once, if
 *   switched on; without refresh, changed settings apply after reloading x. spots: see watchSpots()
 * @property {() => boolean} [startsOff]  asked once, before a switch is stored for it: true switches the tweak off (a
 *   setting that became a tweak of its own keeps the user's choice)
 * @property {boolean} [imagePages]  also runs on photo pages (pbs.twimg.com/media/…)
 */
/**
 * something a module must find on x's pages to work
 * @typedef {[message: string, place: string, found: () => boolean | null]} Spot  place: selector of what has the spot in it;
 *   found: null when this page can't tell
 */
/** @type {Module[]} */
const MODULES = [];
const defineModule = (mod) => MODULES.push(mod);

const enabled = GM_getValue('modules', {});
const isOn = (mod) => APP.single || enabled[mod.id] !== false; // a single script has no module switch
// single scripts keep the key they had before they were built from here: users' settings live under it
const storageKey = (mod) => (APP.single ? 'settings' : mod.id);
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
    store[mod.id] = { ...mod.defaults, ...GM_getValue(storageKey(mod), {}) };
    if (IMAGE_PAGE && !mod.imagePages) continue;
    try {
      if (!APP.single && enabled[mod.id] === undefined && mod.startsOff?.()) {
        enabled[mod.id] = false;
        GM_setValue('modules', { ...enabled });
      }
      mod.load?.(store[mod.id]);
      if (isOn(mod)) running[mod.id] = mod.start(store[mod.id]) || {};
    } catch (err) {
      console.error(LOG, `${mod.id} failed to start`, err);
    }
  }
}

// ── self-check ──────────────────────────────────────────────────────────
// x changes its pages without notice, and a module that no longer finds its spot just does nothing. so every few seconds
// the core looks for each module's spots and writes one line to the console when one is missing although its places are
// there. only on the home feed and on post pages: other pages have posts without photos, buttons or rows of their own.
// it only reads the page: nothing is sent, and the line holds nothing about the posts.
function watchSpots() {
  const PAGES = /^\/(?:home|\w{1,20}\/status\/\d+)\/?$/;
  const EVERY = 5000; // ms
  const PLACES = 3; // so many places without the spot on the page …
  const TIMES = 3; // … on so many looks in a row: a page still loading is not a changed page
  const misses = new Map();
  const settled = new Set(); // found or reported: done until the next page load
  setInterval(() => {
    if (document.hidden) return;
    for (const mod of MODULES) {
      for (const [message, place, found] of running[mod.id]?.spots?.() || []) {
        const key = `${mod.id}: ${message}`;
        if (settled.has(key)) continue;
        const there = PAGES.test(location.pathname) && document.querySelectorAll(place).length >= PLACES ? found() : null;
        if (there === null) misses.delete(key);
        else if (there) settled.add(key);
        else {
          misses.set(key, (misses.get(key) || 0) + 1);
          if (misses.get(key) < TIMES) continue;
          settled.add(key);
          const layout = document.getElementById('react-root') ? 'old' : 'new';
          console.warn(LOG, `${GM_info.script.version}: ${key} (${layout} layout). x may have changed its page`);
        }
      }
    }
  }, EVERY);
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
    !APP.single && row(control(mod.id, '', 'switch'), mod.name, mod.hint, 'xt-row xt-head'),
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
      const { '': on = { checked: true }, ...fields } = inputs[mod.id];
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
    Object.assign(settings, mod.defaults, GM_getValue(storageKey(mod), {}));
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
      if (on) enabled[mod.id] = on.checked;
      if (JSON.stringify(settings) === before) continue;
      GM_setValue(storageKey(mod), { ...settings });
      applied(mod);
    }
    if (!APP.single) GM_setValue('modules', { ...enabled });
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
    e.stopPropagation(); // x's shortcuts must not run behind the dialog
    if (e.key === 'Escape') close();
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
      h('h2', { id: 'xt-title' }, link(`https://github.com/13c37/${APP.name}`, APP.name, `${APP.name} on github`),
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

// ── settings entry in x's More menu ──────────────────────────────────────
// one "Scripts" row above "Settings and privacy" for all of the author's x scripts (docs/x-ui-rules.md, rule 10): a
// copy of x's settings row, so it looks like x's own. a click closes x's menu and asks every script for its row
// (13c37:settings-menu); each one that runs adds a button that opens its panel. one script: its panel opens at once.
// the attribute names and the event are a contract between all of them; whichever script comes first adds the entry.
// the same block is in every script.
function navSettings(name, icon, open) {
  const EVENT = '13c37:settings-menu', ENTRY = 'data-13c37-settings', MENU = 'data-13c37-menu';
  // x's own icon-code
  const CODE = 'm10.85 10.5-3.11 3.42-1.48-1.34 1.89-2.08-1.89-2.08 1.48-1.34zM14.1 2.5q1.65-.02 2.7.06c.74.06 1.38.18 1.97.48a5 5 0 0 1 2.19 2.19c.3.6.42 1.23.48 1.96q.08 1.06.06 2.71v4.2q.02 1.65-.06 2.7a5 5 0 0 1-.48 1.97 5 5 0 0 1-2.19 2.19c-.6.3-1.23.42-1.96.48q-1.06.08-2.71.06H9.9q-1.65.02-2.7-.06a5 5 0 0 1-1.97-.48 5 5 0 0 1-2.19-2.19c-.3-.6-.42-1.23-.48-1.96q-.07-1.06-.06-2.71V9.9q-.02-1.65.06-2.7c.06-.74.18-1.38.48-1.97a5 5 0 0 1 2.19-2.19c.6-.3 1.23-.42 1.96-.48q1.06-.07 2.71-.06zm-4.2 2c-1.14 0-1.93 0-2.55.05-.6.05-.95.14-1.21.28a3 3 0 0 0-1.31 1.3 3 3 0 0 0-.28 1.22c-.05.62-.05 1.41-.05 2.55v4.2c0 1.14 0 1.93.05 2.55.05.6.14.95.28 1.21a3 3 0 0 0 1.3 1.31c.27.14.62.23 1.22.28.62.05 1.41.05 2.55.05h4.2c1.14 0 1.93 0 2.55-.05.6-.05.95-.14 1.21-.28a3 3 0 0 0 1.31-1.3c.14-.27.23-.62.28-1.22.05-.62.05-1.41.05-2.55V9.9c0-1.14 0-1.93-.05-2.55a3 3 0 0 0-.28-1.21 3 3 0 0 0-1.3-1.31 3 3 0 0 0-1.22-.28c-.62-.05-1.41-.05-2.55-.05z';
  // x-web's own menu values; the fallbacks are the old layout's look.
  // the nav rule hides the entry older versions of the scripts still add there
  const CSS = `
    nav [${ENTRY}] { display: none !important; }
    [${ENTRY}] { cursor: pointer; }
    [${ENTRY}]:hover, [${ENTRY}]:focus-visible { outline: 0; background-color: var(--x-hover-subtle, rgba(127, 127, 127, .15)); }
    .x13-list { --bg: #fff; --fg: #0f1419; --glow: rgba(101, 119, 134, .2) 0 0 15px, rgba(101, 119, 134, .15) 0 0 3px 1px;
      position: fixed; z-index: 2147483646; box-sizing: border-box; min-width: 180px; padding: 4px; border: .5px solid var(--x-border-normal, transparent);
      border-radius: calc(16px * var(--x-radius-m, 1)); background: var(--x-bg-modal, var(--bg)); color: var(--x-fg-primary, var(--fg)); box-shadow: var(--x-shadow-lg, var(--glow));
      font: 500 calc(15px * var(--x-font-scale, 1))/calc(20px * var(--x-font-scale, 1)) var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif); }
    .x13-list.x13-dark { --bg: #000; --fg: #e7e9ea; --glow: rgba(255, 255, 255, .2) 0 0 15px, rgba(255, 255, 255, .15) 0 0 3px 1px; }
    .x13-list button { display: flex; align-items: center; gap: 12px; width: 100%; margin: 0; padding: 10px 12px; border: 0; border-radius: calc(16px * var(--x-radius-m, 1));
      background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .x13-list button:hover, .x13-list button:focus-visible { outline: 0; background: var(--x-hover-subtle, rgba(127, 127, 127, .15)); }
    .x13-list svg, .x13-list button:not(:has(svg))::before { content: ""; flex: none; width: 20px; height: 20px; }`;

  const dark = () => {
    const theme = document.documentElement.dataset.theme;
    if (theme) return theme !== 'light';
    const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255]).map(Number);
    return r + g + b < 384;
  };
  const stop = (e) => (e.preventDefault(), e.stopPropagation());
  const draw = (svg, d) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill-rule', 'evenodd');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    svg.replaceChildren(path);
    return svg;
  };

  // x's menu fades out and hands the focus back to More: once it's gone, return it to what we opened
  const keepFocus = (menu) => {
    const ours = document.activeElement;
    if (ours === document.body || menu.contains(ours)) return;
    const gone = new MutationObserver(() => {
      if (menu.isConnected) return;
      gone.disconnect();
      requestAnimationFrame(() => ours.isConnected && !ours.closest('body > *').contains(document.activeElement) && ours.focus());
    });
    gone.observe(document.body, { childList: true, subtree: true });
  };

  const openList = (box) => {
    document.querySelector(`[${MENU}]`)?.remove();
    const list = document.createElement('div');
    list.className = `x13-list${dark() ? ' x13-dark' : ''}`;
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', 'Scripts');
    list.setAttribute(MENU, '');
    document.body.append(list);
    // every script of the set adds its row now
    document.dispatchEvent(new CustomEvent(EVENT));
    const rows = [...list.children].sort((a, b) => a.textContent.localeCompare(b.textContent));
    if (rows.length < 2) {
      list.remove();
      return rows[0]?.click();
    }
    list.append(...rows);
    // where x's menu was, growing up from the same corner
    list.style.left = `${box.left}px`;
    list.style.bottom = `${innerHeight - box.bottom}px`;
    const close = (e) => {
      if (e.type === 'pointerdown' && list.contains(e.target)) return;
      if (e.type === 'keydown') {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) return stop(e), rows.at((rows.indexOf(document.activeElement) + step) % rows.length).focus();
        if (e.key !== 'Escape') return;
      }
      list.remove();
    };
    const off = new MutationObserver(() => {
      if (list.isConnected) return;
      off.disconnect();
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', close, true);
      window.removeEventListener('resize', close);
    });
    off.observe(document.body, { childList: true });
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close, true);
    window.addEventListener('resize', close);
    rows[0].focus();
  };

  const addEntry = () => {
    const settings = document.querySelector('[role="menu"] a[role="menuitem"][href="/settings"]');
    const menu = settings?.closest('[role="menu"]');
    if (!menu || menu.querySelector(`[${ENTRY}]`)) return;
    // x-web wraps every row in a div of its own, the old layout doesn't
    const wrapped = settings.parentElement.children.length === 1;
    const row = wrapped ? settings.parentElement : settings;
    const copy = row.cloneNode(true);
    const entry = wrapped ? copy.firstElementChild : copy;
    for (const el of [copy, ...copy.querySelectorAll('*')]) for (const attr of ['id', 'data-testid', 'href']) el.removeAttribute(attr);
    entry.setAttribute(ENTRY, '');
    // x's hover style wants it; x sets it itself on its own rows
    entry.setAttribute('data-highlighted', '');
    entry.tabIndex = -1;
    entry.title = 'settings of the 13c37 scripts';
    // x's own svg element with another path inside, so its size and colour stay x's
    const svg = entry.querySelector('svg');
    if (svg) (svg.removeAttribute('data-icon'), draw(svg, CODE));
    // the label: the last element with text and no children ("Settings and privacy", in any language)
    const label = [...entry.querySelectorAll('*')].filter((el) => !el.children.length && el.textContent.trim()).pop();
    if (label) label.textContent = 'Scripts';

    const go = (e) => {
      stop(e);
      const box = menu.getBoundingClientRect();
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
      openList(box);
      keepFocus(menu);
    };
    entry.addEventListener('click', go);
    // x's arrow keys only know x's rows: step onto and off ours here, leave the rest to x
    menu.addEventListener('keydown', (e) => {
      if (!entry.isConnected) return;
      const at = document.activeElement;
      if (at === entry && (e.key === 'Enter' || e.key === ' ')) return go(e);
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      const rows = [...menu.querySelectorAll('[role="menuitem"]')].filter((el) => el.offsetHeight);
      const next = step && rows.includes(at) && rows[rows.indexOf(at) + step];
      if (next && (at === entry || next === entry)) (stop(e), next.focus());
    }, true);
    row.before(copy);
  };

  // this script's row in the list
  document.addEventListener(EVENT, () => {
    const list = document.querySelector(`[${MENU}]`);
    if (!list) return;
    const row = document.createElement('button');
    row.type = 'button';
    row.setAttribute('role', 'menuitem');
    row.append(draw(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), icon), name);
    row.onclick = () => (list.remove(), open());
    list.append(row);
  });
  // x builds its menu on every open: add the entry whenever it's missing
  let queued = false;
  const check = () => {
    queued = false;
    addEntry();
  };
  // the script starts before the page has a body
  const watch = () => {
    if (!document.querySelector('style[data-x13-list]')) {
      const style = document.createElement('style');
      style.setAttribute('data-x13-list', '');
      style.textContent = CSS;
      document.head.append(style);
    }
    new MutationObserver(() => queued || ((queued = true), requestAnimationFrame(check))).observe(document.body, { childList: true, subtree: true });
    check();
  };
  if (document.body) watch();
  else document.addEventListener('DOMContentLoaded', watch, { once: true });
}

const CORE_CSS = `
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
  /* a single script's sections have no module name above them */
  .xt-module:not(:has(> .xt-head)) h3 { margin: 14px 0 4px; color: inherit; font-size: 17px; font-weight: 800; }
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
