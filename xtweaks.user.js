// ==UserScript==
// @name         xtweaks
// @namespace    https://github.com/13c37/xtweaks
// @version      0.8.0
// @description  x (twitter) tweaks in one script · embeds, downloads, photo viewer, carousel drag, wheel volume, filter · old and new layout
// @author       13c37
// @license      MIT
// @homepageURL  https://github.com/13c37/xtweaks
// @supportURL   https://github.com/13c37/xtweaks/issues
// @downloadURL  https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @updateURL    https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://pbs.twimg.com/media/*
// @exclude      https://x.com/i/flow/*
// @grant        GM_setClipboard
// @grant        GM_download
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.9.1/jszip.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js
// @connect      twitter.com
// @connect      x.com
// @connect      twimg.com
// @sandbox      JavaScript
// @inject-into  page
// @run-at       document-start
// @noframes
// ==/UserScript==

// built from src/ by build.js, edit the sources there

(() => {
  'use strict';

  const APP = { name: 'xtweaks', single: false,
    icon: 'M15 9.5A5.5 5.5 0 0 0 9.25 4l1.46 1.3a3.83 3.83 0 1 1-5.42 5.4L4 9.26q0-.05 0 0C4 12.29 6.46 15 9.5 15q1.14 0 2.12-.42l.61-.26 5.23 5.22a1.48 1.48 0 0 0 2.08-2.08l-5.22-5.23.26-.61q.41-.99.42-2.12m2 0a8 8 0 0 1-.34 2.24l4.3 4.3a3.47 3.47 0 1 1-4.92 4.92l-4.3-4.3A7.5 7.5 0 0 1 2 9.5C2 8.1 2.5 7 3 6l3.7 3.3a1.83 1.83 0 0 0 2.6-2.6L6 3c1-.5 2.1-1 3.5-1A7.5 7.5 0 0 1 17 9.5' };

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
   * @property {string} [hint]     one short line under the name
   * @property {(settings: object) => string} [summary]  what it does right now, shown instead of the hint while it is on; '' = the hint
   * @property {object} defaults   the module's settings
   * @property {Array} fields      [[section, [[key, label, control, hint?]]]]; control: 'switch' | 'text' | 'text:<placeholder>' | [[value, text]]
   * @property {(settings: object) => void} [load]   fixes stored values after loading (e.g. a removed preset)
   * @property {(key: string, value: any) => any} [clean]  cleans a form value before it is saved
   * @property {(inputs: object) => void} [sync]     disables fields that do nothing with the others as they are; the panel hides them
   * @property {(key: string, input: HTMLElement) => HTMLElement | void} [helper]  extra controls under a field's row
   * @property {(settings: object) => ({ refresh?: () => void, spots?: () => Spot[] } | void)} start  runs once, if
   *   switched on; without refresh, changed settings apply after reloading x. spots: see watchSpots()
   * @property {() => boolean} [startsOff]  asked once, before a switch is stored for it: true switches the tweak off (a
   *   setting that became a tweak of its own keeps the user's choice)
   * @property {() => string | false} [standalone]  name of the single script that does this tweak's work on this page instead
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
  // what the page runs with until its next load: the panel offers a reload while the settings say something else
  const atStart = {};
  /** the settings a running module has read once and for all */
  const readOnce = (mod) => (running[mod.id] && !running[mod.id].refresh ? JSON.stringify(store[mod.id]) : '');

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
      atStart[mod.id] = { on: isOn(mod), read: readOnce(mod) };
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
  // the tweaks as people meet them: the feed, then what is in it, then taking something out of x. only the panel's order:
  // the modules start in the order of build.js
  const PANEL_ORDER = ['filter', 'viewer', 'drag', 'volume', 'save', 'embed'];
  // the search finds a setting by any word of its line here, whichever one its label uses
  const SAME_WORDS = [
    ['post', 'posts', 'tweet', 'tweets'],
    ['repost', 'reposts', 'retweet', 'retweets'],
    ['photo', 'photos', 'image', 'images', 'picture', 'pictures'],
    ['download', 'downloads', 'save'],
    ['volume', 'sound', 'loudness', 'audio', 'mute'],
    ['hide', 'hides', 'filter', 'block', 'remove'],
    ['ads', 'promoted', 'sponsored'],
    ['blue check', 'verified'],
    ['ai generated', 'ai labels'],
    ['words', 'keywords', 'muted words'],
    ['file name', 'file names', 'filename'],
    ['direct messages', 'dm', 'chat'],
    ['timeline', 'feed'],
    ['message after copying', 'toast', 'notification'],
    ['ctrl', 'shortcut', 'hotkey', 'keyboard'],
  ];
  /** lowercase words with one space before each, so that ' ad' finds "ads" but not "download" */
  const searchable = (text) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;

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
    /** what the search goes through, per module: { mod, section, head, body, text, rows: [{ el, input, text }] } */
    const index = [];
    const indexed = (...parts) => {
      const text = searchable(parts.flat().join(' '));
      const same = SAME_WORDS.filter((words) => words.some((word) => `${text} `.includes(` ${word} `)));
      return text + searchable(same.flat().join(' '));
    };
    const section = (mod) => {
      const entry = { mod, text: indexed(mod.name, mod.hint || ''), rows: [] };
      const fields = mod.fields.map(([title, rows]) => h('div', { className: 'xt-fields' },
        h('h3', { textContent: title }),
        ...rows.map(([key, label, kind, hint]) => {
          const input = control(mod.id, key, kind);
          const more = mod.helper?.(key, input);
          const el = more ? h('div', { className: 'xt-field' }, row(input, label, hint), more) : row(input, label, hint);
          entry.rows.push({ el, input, text: indexed(mod.name, title, label, hint || '', Array.isArray(kind) ? kind.map(([, text]) => text) : '') });
          return el;
        })));
      if (!APP.single) {
        const on = control(mod.id, '', 'switch');
        const other = mod.standalone?.();
        if (other) {
          // nothing here would have an effect: no switch and no settings to open, only who does the work
          entry.text += entry.rows.map(({ text }) => text).join('');
          entry.rows = [];
          entry.head = h('div', { className: 'xt-head' }, h('div', { className: 'xt-open' },
            h('span', { textContent: mod.name }, h('small', { textContent: `${other} is installed and does this, with its own settings` }))));
          entry.body = h('div', { className: 'xt-body', hidden: true });
          entry.section = h('section', { className: 'xt-module' }, entry.head);
          index.push(entry);
          return entry.section;
        }
        const name = h('span', { textContent: mod.name }, (entry.hint = h('small', {})));
        on.ariaLabel = mod.name;
        on.id = `xt-on-${mod.id}`;
        // without settings of its own there is nothing to open: the row switches the tweak
        entry.head = fields.length ? h('button', { type: 'button', className: 'xt-open', ariaExpanded: 'false', onclick: () => open(entry, entry.body.hidden) }, name)
          : h('label', { className: 'xt-open', htmlFor: on.id }, name);
        entry.head = h('div', { className: 'xt-head' }, entry.head, on);
      }
      entry.body = h('div', { className: 'xt-body', hidden: !APP.single }, ...fields);
      entry.section = h('section', { className: 'xt-module' }, entry.head, entry.body);
      index.push(entry);
      return entry.section;
    };
    const open = ({ head, body }, opened) => {
      body.hidden = !opened;
      const button = head?.querySelector('button');
      if (button) button.ariaExpanded = String(opened);
    };

    // while there is text in the search, only what it finds shows, under its tweak's name; afterwards all tweaks are closed
    const search = !APP.single && h('input', { type: 'search', className: 'xt-search', placeholder: 'search settings', ariaLabel: 'search settings', spellcheck: false, autocomplete: 'off' });
    const none = h('p', { className: 'xt-none', role: 'status', hidden: true });
    const find = () => {
      const words = searchable(search.value).split(' ').filter(Boolean).map((word) => ` ${word}`);
      const fits = (text) => words.every((word) => text.includes(word));
      let found = false;
      for (const entry of index) {
        for (const { el, text } of entry.rows) el.hidden = !fits(text);
        for (const group of entry.body.children) group.hidden = [...group.children].every((el) => el.tagName === 'H3' || el.hidden);
        const rows = entry.rows.some(({ el }) => !el.hidden);
        entry.section.hidden = !rows && !fits(entry.text);
        open(entry, words.length > 0 && rows);
        found ||= !entry.section.hidden;
      }
      panel.classList.toggle('xt-searching', words.length > 0);
      none.hidden = found;
      none.textContent = found ? '' : `no setting for “${search.value.trim()}”`;
      panel.scrollTop = 0;
    };

    const value = (input) => (input.type === 'checkbox' ? input.checked : input.value);
    const sync = () => {
      for (const mod of MODULES) {
        const { '': on = { checked: true }, ...fields } = inputs[mod.id];
        for (const input of Object.values(fields)) input.disabled = false;
        mod.sync?.(fields);
        // off because of another setting of the tweak: out of the way. off with the whole tweak: greyed out
        for (const { el, input } of index.find((entry) => entry.mod === mod).rows) {
          el.classList.toggle('xt-idle', input.disabled);
        }
        if (!on.checked) for (const input of Object.values(fields)) input.disabled = true;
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
    const switched = (mod) => isOn(mod) !== atStart[mod.id].on;
    const due = (mod) => !mod.standalone?.() && (switched(mod) || readOnce(mod) !== atStart[mod.id].read);
    const state = (mod) => isOn(mod) + readOnce(mod);
    const atOpen = Object.fromEntries(MODULES.map((mod) => [mod.id, state(mod)]));
    /** what the panel says about the settings as they are saved */
    const showState = () => {
      for (const { mod, hint } of index) if (hint) hint.textContent = (isOn(mod) && mod.summary?.(store[mod.id])) || mod.hint;
      if (reload) reload.hidden = !(by.hidden = MODULES.some(due));
    };
    // another tab may have saved since this page loaded: take its values over first, or the next change here would undo them
    Object.assign(enabled, GM_getValue('modules', {}));
    for (const mod of MODULES) {
      const settings = store[mod.id];
      const before = JSON.stringify(settings);
      Object.assign(settings, mod.defaults, GM_getValue(storageKey(mod), {}));
      mod.load?.(settings);
      if (JSON.stringify(settings) !== before) running[mod.id]?.refresh?.();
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
        running[mod.id]?.refresh?.();
      }
      if (!APP.single) GM_setValue('modules', { ...enabled });
      showState();
    };
    const close = () => {
      overlay.remove();
      theme.disconnect();
      clearTimeout(resetTimer);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener(PANEL_EVENT, onOtherPanel);
      // only what changed since the panel opened: closing it again doesn't ask again
      const changed = MODULES.filter((mod) => due(mod) && state(mod) !== atOpen[mod.id]);
      if (changed.some(switched)) toast('Reload x to switch tweaks on or off');
      else if (changed.length) toast('Reload x to apply the changes');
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
      const at = document.activeElement;
      if (e.key === 'Escape') {
        if (!search?.value) return close();
        e.preventDefault(); // the first esc only clears the search
        search.value = '';
        find();
        search.focus();
      } else if (e.key === 'Tab') trapTab(e);
      else if (!search || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      else if (at === search && (e.key === 'Enter' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const usable = [...panel.querySelectorAll('main input, main button, main select')].filter((el) => !el.disabled && el.offsetParent);
        // a search goes straight to the first setting it found
        (usable.find((el) => search.value.trim() && el.closest('.xt-body')) || usable[0])?.focus();
      } else if (/^\S$/u.test(e.key) && !at.matches?.('input:not([type="checkbox"]), select')) search.focus(); // typing anywhere searches
    };
    // reset applies at once, so it asks twice
    let resetTimer;
    const resetLabel = 'reset to defaults';
    const calm = () => {
      reset.textContent = resetLabel;
      reset.classList.remove('xt-sure');
    };
    const reset = h('button', { type: 'button', textContent: resetLabel, className: 'xt-link xt-reset', onclick: () => {
      if (reset.textContent === resetLabel) {
        reset.textContent = 'click again to reset';
        reset.classList.add('xt-sure');
        resetTimer = setTimeout(calm, 3000);
        return;
      }
      clearTimeout(resetTimer);
      calm();
      filling = true;
      fill((mod) => mod.defaults, () => true);
      filling = false;
      save();
    } });
    const link = (href, textContent, title) => h('a', { href, textContent, title, target: '_blank', rel: 'noopener' });
    const by = h('span', { className: 'xt-by' }, 'maintained by ', link('https://github.com/13c37', '13c37', '13c37 on github'));
    // a single script applies everything at once
    const reload = !APP.single && h('button', { type: 'button', className: 'xt-reload', hidden: true, textContent: 'reload x to apply', onclick: () => location.reload() });
    const sorted = [...MODULES].sort((a, b) => PANEL_ORDER.indexOf(a.id) - PANEL_ORDER.indexOf(b.id));

    const panel = h('div', { className: `xt-panel${isDark() ? ' xt-dark' : ''}`, role: 'dialog', ariaModal: 'true', tabIndex: -1 },
      h('header', {},
        h('h2', { id: 'xt-title' }, link(`https://github.com/13c37/${APP.name}`, APP.name, `${APP.name} on github`),
          h('span', { className: 'xt-version', textContent: `v${GM_info.script.version}` })),
        search,
        h('button', { type: 'button', className: 'xt-x', ariaLabel: 'close', title: 'close', onclick: close })),
      h('main', {}, ...sorted.map(section), none),
      h('footer', {}, reset, by, reload));
    panel.setAttribute('aria-labelledby', 'xt-title');
    const overlay = h('div', { className: 'xt-overlay', onclick: (e) => { if (e.target === overlay) close(); } }, panel);
    // follow x's theme while the panel is open: new x sets <html data-theme>, old x the body background
    const theme = new MutationObserver(() => panel.classList.toggle('xt-dark', isDark()));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    theme.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    // the search is not a setting: it never reaches the listeners that save
    if (search) {
      search.addEventListener('input', (e) => (e.stopPropagation(), find()));
      search.addEventListener('change', (e) => e.stopPropagation());
    }
    overlay.addEventListener('change', () => (sync(), save()));
    overlay.addEventListener('input', save);
    fill((mod) => store[mod.id], isOn);
    filling = false;
    showState();
    document.addEventListener('keydown', onKey, true);
    document.addEventListener(PANEL_EVENT, onOtherPanel);
    document.body.append(overlay);
    // ready to type; on a touch screen that would only bring up the keyboard
    (search && matchMedia('(hover: hover) and (pointer: fine)').matches ? search : panel).focus();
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
    .xt-overlay { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: start center; padding-top: 10vh; background: rgba(0, 0, 0, .55);
      font: 15px/1.35 var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif); }
    /* its own quiet look, one colour (docs/settings-panel.md) */
    .xt-panel { color-scheme: light; --bg: #fff; --fg: #16181a; --muted: #62676c; --line: #e6e8ea; --off: #c3c8cc; --hover: #f1f2f4; --raised: #f7f8f9;
      position: relative; inset: auto; display: block; margin: 0; padding: 0; border: 0;
      box-sizing: border-box; width: min(560px, calc(100vw - 32px)); max-height: calc(90vh - 16px); max-height: calc(90dvh - 16px);
      overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; outline: none;
      background: var(--bg); color: var(--fg); border-radius: 16px; box-shadow: 0 16px 48px rgba(0, 0, 0, .25); }
    .xt-panel.xt-dark { color-scheme: dark; --bg: #0b0a09; --fg: #ecebea; --muted: #8f8c89; --line: #242220; --off: #3b3836; --hover: #1c1a18; --raised: #141211;
      box-shadow: 0 0 0 1px #242220, 0 16px 48px rgba(0, 0, 0, .6); }
    .xt-panel * { box-sizing: border-box; font: inherit; color: inherit; }
    .xt-panel [hidden] { display: none !important; }
    /* solid bars: nothing see-through (docs/settings-panel.md) */
    .xt-panel header, .xt-panel footer { position: sticky; z-index: 1; display: flex; align-items: center; gap: 12px; background: var(--bg); }
    .xt-panel header { top: 0; height: 56px; padding: 0 12px 0 20px; border-bottom: 1px solid var(--line); }
    .xt-panel footer { bottom: 0; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; min-height: 48px; padding: 8px 20px;
      border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
    .xt-panel h2 { display: flex; align-items: baseline; gap: 8px; margin: 0 auto 0 0; }
    .xt-panel h2 a { font-weight: 700; text-decoration: none; white-space: nowrap; }
    .xt-panel h2 a:hover, .xt-by a:hover { text-decoration: underline; }
    .xt-version { color: var(--muted); font-size: 13px; }
    .xt-panel .xt-by a { color: inherit; text-decoration: none; }
    .xt-panel .xt-search { flex: 0 1 240px; min-width: 0; height: 36px; padding: 0 12px; border: 0; border-radius: 10px; background: var(--hover); outline: none; }
    .xt-panel .xt-search::placeholder { color: var(--muted); opacity: 1; }
    .xt-panel main { padding: 8px; }
    /* no lines between the tweaks: an open one is a raised block, its name stays in sight while its settings scroll */
    .xt-module { padding: 0 12px; border-radius: 12px; }
    .xt-module:has(> .xt-head) { scroll-margin: 64px; }
    .xt-module:has(> .xt-head button[aria-expanded="true"]) { --bg: var(--raised); background: var(--raised); }
    .xt-module:has(> .xt-head button[aria-expanded="true"]) + .xt-module:has(> .xt-head button[aria-expanded="true"]) { margin-top: 8px; }
    .xt-module:has(> .xt-head button[aria-expanded="true"]) > .xt-head { position: sticky; top: 56px; z-index: 1; margin: 0 -12px; padding: 0 12px; border-radius: 12px; background: var(--raised); }
    /* a tweak: the row opens its settings, the switch beside it turns it on or off */
    .xt-head { display: flex; align-items: center; gap: 16px; }
    .xt-panel .xt-open { flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 64px;
      padding: 10px 0; text-align: left; cursor: pointer; }
    .xt-panel div.xt-open { cursor: default; }
    .xt-open > span { font-weight: 600; transition: opacity .15s; }
    .xt-head:has(.xt-switch:not(:checked)) .xt-open > span { opacity: .55; }
    .xt-open small { font-weight: 400; }
    .xt-panel button.xt-open::after { content: ""; flex: none; width: 7px; height: 7px; margin: -4px 4px 0 0; border: solid var(--muted); border-width: 0 1.5px 1.5px 0;
      transform: rotate(45deg); transition: transform .15s; }
    .xt-panel button.xt-open:hover::after { border-color: var(--fg); }
    .xt-panel button.xt-open[aria-expanded="true"]::after { margin-top: 4px; transform: rotate(-135deg); }
    .xt-body { padding-bottom: 16px; animation: xt-body .15s ease-out; }
    @keyframes xt-body { from { opacity: 0; transform: translateY(-4px); } }
    .xt-panel h3 { margin: 12px 0 2px; color: var(--muted); font-size: 13px; font-weight: 400; }
    .xt-body > .xt-fields:first-child h3 { margin-top: 0; }
    /* a single script's sections have no module name above them */
    .xt-module:not(:has(> .xt-head)) .xt-fields h3 { margin: 16px 0 2px; }
    .xt-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 44px; padding: 8px 0; cursor: pointer; }
    .xt-row:has(:disabled) { opacity: .45; cursor: default; }
    .xt-fields:not(:has(:enabled)) h3 { opacity: .45; }
    .xt-panel small { display: block; color: var(--muted); font-size: 13px; }
    /* a setting that does nothing with the choice above it: only a search still shows it */
    .xt-panel:not(.xt-searching) .xt-idle { display: none; }
    .xt-none { margin: 0; padding: 32px 0; color: var(--muted); text-align: center; overflow-wrap: anywhere; }
    .xt-row input[type="text"], .xt-row select { flex: none; width: 230px; height: 36px; padding: 0 10px; border: 1px solid var(--line);
      border-radius: 10px; background: var(--bg); outline: none; }
    .xt-row input[type="text"]:focus { border-color: var(--fg); }
    /* a select reads as its value, the arrow drawn in css */
    .xt-row select { appearance: none; width: auto; max-width: 250px; margin: -4px -10px -4px 0; padding-right: 28px; border-color: transparent; text-align-last: right; text-overflow: ellipsis; cursor: pointer;
      background: linear-gradient(45deg, transparent 50%, var(--muted) 50%) right 15px center / 5px 5px no-repeat,
        linear-gradient(-45deg, transparent 50%, var(--muted) 50%) right 10px center / 5px 5px no-repeat, var(--bg); }
    .xt-row select:enabled:hover { background-color: var(--hover); }
    .xt-row select option { background: var(--bg); color: var(--fg); }
    .xt-switch { appearance: none; flex: none; position: relative; width: 40px; height: 24px; margin: 0; border-radius: 12px;
      background: var(--off); cursor: pointer; transition: background-color .15s; }
    .xt-switch::before { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%;
      background: #fff; transition: transform .15s, background-color .15s; }
    /* a setting weighs less than the tweak it belongs to */
    .xt-row .xt-switch { width: 34px; height: 20px; }
    .xt-row .xt-switch::before { width: 14px; height: 14px; }
    .xt-row .xt-switch:checked::before { transform: translateX(14px); }
    .xt-switch:checked { background: var(--fg); }
    .xt-switch:checked::before { background: var(--bg); }
    .xt-head .xt-switch:checked::before { transform: translateX(16px); }
    .xt-panel button, .xt-link { border: 0; background: none; cursor: pointer; text-decoration: none; }
    .xt-link:hover { text-decoration: underline; }
    .xt-help { padding: 0 0 8px; }
    .xt-field:has(:disabled) .xt-help { opacity: .45; pointer-events: none; }
    .xt-example { margin-bottom: 8px; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
    .xt-tokens { display: flex; flex-wrap: wrap; gap: 6px; }
    .xt-panel .xt-token { padding: 3px 10px; border: 1px solid var(--line); border-radius: 9999px; color: var(--fg); font-size: 13px; }
    .xt-panel .xt-token:hover { border-color: var(--fg); }
    .xt-panel footer .xt-reset { min-height: 24px; padding: 0; color: var(--muted); font-size: 13px; }
    .xt-panel footer .xt-reset.xt-sure { color: #f4212e; }
    .xt-panel footer .xt-reload { min-height: 32px; padding: 0 14px; border-radius: 9999px; background: var(--fg); color: var(--bg); font-size: 13px; font-weight: 600; }
    .xt-panel :focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
    .xt-panel .xt-search:focus-visible { outline: 1px solid var(--off); outline-offset: 0; }
    /* round icon button, the cross drawn in css: no svg markup for x's trusted types */
    .xt-panel .xt-x { position: relative; flex: none; width: 36px; height: 36px; border-radius: 50%; transition: background-color .15s; }
    .xt-panel .xt-x:hover { background: var(--hover); }
    .xt-x::before, .xt-x::after { content: ""; position: absolute; top: 17px; left: 10px; width: 16px; height: 1.5px; border-radius: 1px;
      background: var(--fg); transform: rotate(45deg); }
    .xt-x::after { transform: rotate(-45deg); }
    /* small screens: fill the screen, stack text fields under their label */
    @media (max-width: 600px) {
      .xt-overlay { place-items: stretch; padding: 0; }
      .xt-panel { display: flex; flex-flow: column; align-items: stretch; justify-content: flex-start; gap: 0; width: 100vw; max-height: none; height: 100vh; height: 100dvh; border-radius: 0; }
      .xt-panel main { flex: 1 0 auto; }
      .xt-panel header, .xt-panel footer { flex: none; }
      .xt-row:has(input[type="text"]) { flex-direction: column; align-items: stretch; gap: 8px; }
      .xt-row input[type="text"] { width: 100%; }
      .xt-row select { max-width: 50vw; }
    }
    @media (prefers-reduced-motion: reduce) { .xt-panel *, .xt-panel *::before, .xt-panel *::after { transition: none !important; animation: none !important; } }
  `;

  // ── embed: copy link copies an embed link (vxtwitter, fixupx, …) ─
  // also built into the single script xembed (github.com/13c37/xembed), whose docs/how-it-works.md explains it.
  // in sync with xembed 1.0.20
  defineModule((() => {
    const DOMAINS = [
      ['vxtwitter.com', 'vxtwitter.com'],
      ['fixupx.com', 'fixupx.com (fxembed)'],
      ['o.fixupx.com', 'o.fixupx.com (fxembed, old embed)'],
      ['custom', 'custom…'],
    ];
    let ours = false; // this module does the work, not the standalone script
    const DEFAULTS = { domain: 'vxtwitter.com', custom: '', shareMenu: true, button: false, gif: true, ctrlC: true, toast: true, photo: true };

    /** "fixupx.com" from "https://FixupX.com/foo"; '' if it doesn't look like a host name */
    function cleanDomain(value) {
      const host = String(value || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0];
      return /^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host) ? host : '';
    }

    return {
      id: 'embed',
      name: 'embed links',
      hint: 'copied links show the post in discord and telegram',
      defaults: DEFAULTS,
      fields: [
        ['link', [
          ['domain', 'embed domain', DOMAINS],
          ['custom', 'custom domain', 'text:d.fixupx.com', 'e.g. g.fixupx.com (gallery) or d.fixupx.com (media only)'],
          ['photo', 'keep the photo number', 'switch', 'from the photo viewer, link /photo/2 instead of the whole post'],
        ]],
        ['copy with', [
          ['shareMenu', 'share menu: copy link', 'switch', 'turns x\'s copy link into copy embed link'],
          ['button', 'copy button next to share', 'switch'],
          ['gif', 'star on gifs', 'switch', 'copies the bare gif for discord, ready for its gif favourites'],
          ['ctrlC', 'ctrl + c on a focused post', 'switch', 'select a post with j / k or a click, nothing selected'],
          ['toast', 'show a message after copying', 'switch'],
        ]],
      ],
      // a preset taken out of DOMAINS (service shut down) falls back to the default, also for users who picked it
      load(settings) {
        if (!DOMAINS.some(([value]) => value === settings.domain)) settings.domain = DEFAULTS.domain;
      },
      clean: (key, value) => (key === 'custom' ? cleanDomain(value) : value),
      // the custom domain only counts when "custom…" is picked
      sync(inputs) {
        inputs.custom.disabled = inputs.domain.value !== 'custom';
      },
      standalone: () => !ours && unsafeWindow.xembedLoaded && 'xembed',
      start,
    };

    function start(settings) {
      // the standalone xembed in the same browser: the first one to run does the work, the other stays inactive
      if (!APP.single && unsafeWindow.xembedLoaded) return console.info(LOG, 'embed: the standalone xembed is running, embed links stay off here');
      unsafeWindow.xembedLoaded = ours = true;

      const domain = () => (settings.domain === 'custom' ? cleanDomain(settings.custom) : settings.domain) || DEFAULTS.domain;
      const notify = (text) => settings.toast && toast(text);

      // ── which post ─────────────────────────────────────────────────────────
      const STATUS = /^\/(\w{1,20})\/status\/(\d+)(?:\/(photo|video)\/(\d+))?/;
      // quoted posts: x-web frames them as their own article, the old layout as a [role=link] box without a status link
      // (x-web's post wrapper is a [role=link] too, but it has data-href)
      const QUOTE = '[data-slot="embedded-tweet-frame"], article div[role="link"]:not([data-href])';

      function parse(path) {
        const m = STATUS.exec(path || '');
        return m && { user: m[1], id: m[2], photo: m[3] === 'photo' ? Number(m[4]) : 0 };
      }

      /** the post an article shows: x-web's [data-href] wrapper, else its own status link, else the page url */
      function postOf(article) {
        const wrapper = article?.closest('[data-href]');
        if (wrapper && !wrapper.closest(QUOTE)) {
          const post = parse(wrapper.getAttribute('data-href'));
          if (post) return { ...post, photo: 0 };
        }
        if (article) {
          const own = [...article.querySelectorAll('a[href*="/status/"]')]
            .filter((a) => a.closest('article') === article && !a.parentElement.closest(QUOTE));
          const link = own.find((a) => a.querySelector('time')) || own[0];
          const post = link && parse(new URL(link.href, location.href).pathname);
          if (post) return { ...post, photo: 0 };
        }
        return parse(location.pathname);
      }

      /** the post behind a control: its article or x-web wrapper, else the page url (x's photo / video viewer) */
      const postAt = (el) => postOf(el.closest('article, [data-href]'));

      function embedLink(post) {
        const photo = settings.photo && post.photo ? `/photo/${post.photo}` : '';
        return `https://${domain()}/${post.user}/status/${post.id}${photo}`;
      }

      // ── copy ───────────────────────────────────────────────────────────────
      const copy = async (post) => !!post && copyLink(embedLink(post), domain());

      async function copyLink(link, name) {
        try {
          if (typeof GM_setClipboard === 'function') GM_setClipboard(link, 'text');
          else await navigator.clipboard.writeText(link);
          notify(`Copied ${name} link`);
          return true;
        } catch (err) {
          console.error(LOG, 'embed: copy failed', err);
          notify('Copy failed');
          return false;
        }
      }

      // ── share menu ─────────────────────────────────────────────────────────
      // x-web: [data-engagement-action=share], the menu's aria-labelledby points at it, "copy link" has icon-link.
      // old layout: the share button is the bar's menu button that isn't the repost one; its menu isn't linked to it.
      function isShare(el) {
        if (!el) return false;
        if (el.matches('[data-engagement-action="share"], [data-testid="share"]')) return true;
        return el.matches('[role="group"] button[aria-haspopup="menu"]') && !el.closest('[data-engagement-action]')
          && !/retweet|caret/i.test(el.dataset.testid || '');
      }

      let lastShare = null;
      document.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest?.('button, [role="button"]');
        if (isShare(btn)) lastShare = { el: btn, at: Date.now() };
      }, true);
      document.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && isShare(e.target.closest?.('button'))) lastShare = { el: e.target.closest('button'), at: Date.now() };
      }, true);

      const COPY_LINK = /^(copy link|link kopieren|copier le lien|copiar enlace|copiar link|copia link|link kopiëren|kopiuj link|リンクをコピー|링크 복사|复制链接|複製連結)/i;

      function copyItem(menu) {
        const items = [...menu.querySelectorAll('[role="menuitem"]')];
        return items.find((i) => 'xtEmbed' in i.dataset) || items.find((i) => i.querySelector('[data-icon="icon-link"]')) || items.find((i) => COPY_LINK.test(i.textContent.trim()));
      }

      function menuOwner(menu) {
        const trigger = document.getElementById(menu.getAttribute('aria-labelledby') || '');
        if (isShare(trigger)) return trigger;
        if (!trigger && lastShare && Date.now() - lastShare.at < 3000 && lastShare.el.isConnected) return lastShare.el;
      }

      function processMenu(menu) {
        const item = copyItem(menu);
        const share = item && menuOwner(menu);
        if (!share) return;
        // no post behind this share (a profile's share): leave x's item alone
        const post = postAt(share);
        if (!post) return;
        item.dataset.xtEmbed = '';
        item.xtEmbedPost = post;
        // relabel x's own text node, so react keeps owning it; done again if x re-renders it
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.trim() ? 1 : 3) });
        const text = walker.nextNode();
        if (text && text.nodeValue !== 'Copy embed link') text.nodeValue = 'Copy embed link';
      }

      function closeMenu(item) {
        const menu = item.closest('[role="menu"]');
        const esc = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
        (menu || document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', esc));
      }

      // x's own handler must not run: it would copy the x.com link and show its own message
      function onItem(e) {
        if (!settings.shareMenu) return;
        const item = e.target.closest?.('[role="menuitem"][data-xt-embed]');
        if (!item) return;
        if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type === 'click' || e.type === 'keydown') {
          copy(item.xtEmbedPost);
          closeMenu(item);
        }
      }
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown']) window.addEventListener(type, onItem, true);

      // fallback for menus the item lookup above doesn't know (other languages on the old layout, future markup):
      // when x itself puts a bare post link on the clipboard, rewrite it on the way
      const X_LINK = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com(\/\w{1,20}\/status\/\d+(?:\/(?:photo|video)\/\d+)?)\/?(?:\?[^\s#]*)?$/;
      function rewrite(text) {
        const m = settings.shareMenu && typeof text === 'string' && X_LINK.exec(text.trim());
        const post = m && parse(m[1]);
        if (!post) return text;
        notify(`Copied ${domain()} link`);
        return embedLink(post);
      }
      try {
        const clipboard = unsafeWindow.navigator.clipboard;
        const writeText = clipboard?.writeText;
        if (writeText) {
          const wrapped = function (text) { return writeText.call(clipboard, rewrite(text)); };
          // firefox + a manager that runs scripts in an isolated world needs exportFunction
          if (typeof exportFunction === 'function') exportFunction(wrapped, clipboard, { defineAs: 'writeText' });
          else clipboard.writeText = wrapped;
        }
      } catch (err) {
        console.warn(LOG, 'embed: clipboard fallback unavailable', err);
      }

      // ── copy button ────────────────────────────────────────────────────────
      // old layout: data-testid; x-web: data-engagement-action (see insin/control-panel-for-twitter "xweb:" commits)
      const LIKE_SELECTOR = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action="like"]';
      const ICONS = {
        embed: ['Copy embed link', 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2'],
        gif: ['Copy GIF link', 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z'],
        done: ['Copied', 'M5 12.5l4.5 4.5L19 7'],
        fail: ['Copy failed', 'M7 7l10 10M17 7 7 17'],
      };

      function setState(btn, state) {
        const [label, d] = ICONS[state === 'idle' ? btn.xtIdle : state];
        btn.dataset.state = state;
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.querySelector('path').setAttribute('d', d);
      }

      function createButton(className, idle, copyFrom) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.append(document.createElementNS(ns, 'path'));
        const btn = Object.assign(document.createElement('button'), { type: 'button', className, xtIdle: idle, xtCopy: copyFrom });
        btn.append(svg);
        btn.addEventListener('click', onButton);
        setState(btn, 'idle');
        return btn;
      }

      async function onButton(e) {
        e.preventDefault();
        e.stopPropagation();
        const btn = e.currentTarget;
        const ok = await btn.xtCopy(btn);
        setState(btn, ok ? 'done' : 'fail');
        clearTimeout(btn.xtTimer);
        btn.xtTimer = setTimeout(() => setState(btn, 'idle'), 2000);
      }

      // buttons waiting for the native look. scan() measures them all first, then styles them: reading layout between
      // dom writes would force a fresh layout for every post
      let unstyled = [];

      /** copy icon size, hit area and colour from x's share icon */
      function matchNative() {
        const looks = unstyled.map(([, share]) => {
          const icon = share.querySelector('svg');
          const size = icon?.getBoundingClientRect().width;
          if (!size) return null;
          const box = share.getBoundingClientRect();
          return { size, box: box.height > size ? box.height : 0, color: getComputedStyle(icon).color };
        });
        unstyled.forEach(([btn], i) => {
          const look = looks[i];
          if (!look) return;
          btn.style.setProperty('--xt-size', `${look.size}px`);
          if (look.box) btn.style.setProperty('--xt-box', `${look.box}px`);
          btn.style.setProperty('--xt-color', look.color);
          btn.dataset.styled = '';
        });
        unstyled = [];
      }

      // a narrow row on x-web (the post beside an open photo): x gives every cell the same share of the width, so an added
      // button pushes the counts into the next icon. there the cells are as wide as their content and the icons sit closer.
      // 470 px: where x's icons, five-character counts and two added buttons stop fitting at x's own spacing
      const TIGHT = 470;
      const rows = new ResizeObserver((entries) => {
        for (const { target, contentRect } of entries) target.toggleAttribute('data-xt-embed-tight', contentRect.width < TIGHT);
      });

      function fitRow(bar, on) {
        if (on && bar.querySelector(':scope > [data-engagement-action]')) return rows.observe(bar);
        rows.unobserve(bar);
        bar.removeAttribute('data-xt-embed-tight');
      }

      function processBar(bar) {
        let btn = bar.querySelector(':scope > .xt-embed-btn');
        const share = settings.button && [...bar.querySelectorAll('button, [role="button"]')].find(isShare);
        if (!share || !postAt(share)) {
          if (btn) fitRow(bar, false);
          return btn?.remove();
        }
        if (!btn) {
          btn = createButton('xt-embed-btn', 'embed', (el) => copy(postAt(el)));
          // shared order after share: download (save), copy embed (embed), open image (viewer)
          let slot = [...bar.children].find((c) => c.contains(share));
          while (slot?.nextElementSibling?.matches('.xt-save-btn, .xsave-btn')) slot = slot.nextElementSibling;
          slot ? slot.after(btn) : bar.append(btn);
          fitRow(bar, true);
        }
        if (!('styled' in btn.dataset)) unstyled.push([btn, share]);
      }

      // ── gif star ───────────────────────────────────────────────────────────
      // copies the picture link of vxtwitter's gif embed, the one discord's own star saves: pasted, it shows the bare gif
      // with a star. it doesn't follow the embed domain: only vxtwitter turns x's mp4 into an avif under a fixed address
      const GIF_MEDIA = 'video[src*="/tweet_video/"], video[poster*="/tweet_video_thumb/"], [data-testid="videoPlayer"] img[src*="/tweet_video_thumb/"]';

      /** x's id of the gif a player shows, undefined when it shows something else */
      function gifIn(player) {
        const media = player.querySelector(GIF_MEDIA);
        return media && /\/tweet_video(?:_thumb)?\/([\w-]+)/.exec(`${media.getAttribute('src')} ${media.poster}`)?.[1];
      }

      async function copyGif(btn) {
        const id = gifIn(btn.xtPlayer);
        return !!id && copyLink(`https://gifconvert.vxtwitter.com/tweet_video/${id}.avif?name=orig`, 'GIF');
      }

      const isGifBadge = (el) => el?.textContent.trim() === 'GIF';

      /** the box of x's "GIF" badge: the text itself on x-web, a box around it on the old layout */
      function gifBadge(player) {
        // most scans have nothing to do here: don't walk a player that shows no badge (yet)
        if (!player.textContent.includes('GIF')) return;
        const text = [...player.querySelectorAll('div, span')].find((el) => !el.firstElementChild && isGifBadge(el));
        for (let el = text; el && el !== player; el = el.parentElement) {
          const look = getComputedStyle(el);
          if (look.backgroundColor !== 'rgba(0, 0, 0, 0)') return { el, size: el.offsetHeight, background: look.backgroundColor, radius: look.borderRadius, corners: look.cornerShape };
        }
      }

      function processGifs() {
        // x reuses players and redraws badges: a star without its gif or badge goes, and comes back below when there is one
        for (const btn of document.querySelectorAll('.xt-embed-gif')) {
          if (!settings.gif || !gifIn(btn.xtPlayer) || !isGifBadge(btn.previousElementSibling)) btn.remove();
        }
        if (!settings.gif) return;
        // x-web: the player is the video's parent
        const players = new Set([...document.querySelectorAll(GIF_MEDIA)].map((el) => el.closest('[data-testid="videoPlayer"]') || el.parentElement));
        // all measured first, then added, like the copy buttons
        const badges = [...players].filter((player) => !player.querySelector('.xt-embed-gif')).map((player) => [player, gifBadge(player)]);
        for (const [player, badge] of badges) {
          if (!badge) continue;
          const btn = createButton('xt-embed-gif', 'gif', copyGif);
          btn.xtPlayer = player;
          if (badge.size) btn.style.setProperty('--xt-embed-box', `${badge.size}px`);
          btn.style.setProperty('--xt-embed-radius', badge.radius);
          if (badge.corners) btn.style.setProperty('--xt-embed-corners', badge.corners);
          btn.style.setProperty('--xt-embed-bg', badge.background);
          badge.el.after(btn);
        }
      }

      // ── ctrl + c on a focused post ─────────────────────────────────────────
      // x's own layers on top (menus, dialogs, listboxes) keep their keys: a post under one doesn't take ctrl + c
      const LAYER = '[role="menu"], [role="dialog"], [role="listbox"]';
      const underLayer = (el) => [...document.querySelectorAll(LAYER)].some((l) => !l.contains(el) && l.getClientRects().length);
      // a dialog stands for a post only when it shows the post's action row (x's media viewers), not likes, report, …
      const isViewer = (dialog) => !!dialog?.querySelector('[data-engagement-action="like"], [data-testid="like"], [data-testid="unlike"]');

      document.addEventListener('keydown', (e) => {
        if (!settings.ctrlC || e.code !== 'KeyC' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
        const el = document.activeElement;
        if (!el || el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)) return;
        if (String(getSelection()) !== '') return;
        if (underLayer(el)) return;
        // old layout focuses the article, x-web its [data-href] wrapper; x's media viewers have neither, so any status url.
        // a focused quoted post copies the post that quotes it, like the share menu does
        const base = el.closest(QUOTE)?.parentElement || el;
        const article = base.querySelector(':scope > article') || base.closest('article');
        const post = article ? postOf(article) : isViewer(el.closest('[role="dialog"]')) && parse(location.pathname);
        if (!post) return;
        e.preventDefault();
        copy(post);
      }, true);

      // ── scan ───────────────────────────────────────────────────────────────
      let queued = false;
      function queueScan() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(scan);
      }

      function scan() {
        queued = false;
        if (settings.shareMenu) for (const menu of document.querySelectorAll('[role="menu"]')) processMenu(menu);
        const bars = new Set();
        for (const like of document.querySelectorAll(LIKE_SELECTOR)) {
          if (like.closest(QUOTE)) continue;
          // x-web's bar is a role=group only once the post has a reply, repost or like, before that a plain div around the
          // buttons. in the photo viewer each button has a wrapper of its own, so the group comes first
          const post = like.closest('article, [data-href], [role="dialog"]');
          const group = like.closest('[role="group"]');
          if (group && (!post || post.contains(group))) bars.add(group);
          else if (like.dataset.engagementAction) bars.add(like.parentElement);
        }
        for (const bar of bars) processBar(bar);
        matchNative();
        processGifs();
      }

      new MutationObserver(queueScan).observe(document, { childList: true, subtree: true, characterData: true });

      GM_addStyle(`
        .xt-embed-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; align-self: center;
          width: var(--xt-box, 34.75px); height: var(--xt-box, 34.75px); border-radius: 9999px;
          color: var(--xt-color, rgb(113, 118, 123)); cursor: pointer; flex: none;
          transition: color .2s, background-color .2s; }
        .xt-embed-btn:hover, .xt-embed-btn:focus-visible { color: rgb(29, 155, 240); background-color: rgba(29, 155, 240, .1); }
        [data-xt-embed-tight] > [data-engagement-action] { flex: 0 1 auto; }
        [data-xt-embed-tight] [data-engagement-action] > button > :first-child { padding-inline: 3px; }
        [data-xt-embed-tight] button[data-engagement-action="share"], [data-xt-embed-tight] button[data-engagement-action="share"] > :first-child { width: 30px; min-width: 0; padding-inline: 0; }
        [data-xt-embed-tight] > .xt-embed-btn { width: 26px; }
        .xt-embed-btn svg { width: var(--xt-size, 18.75px); height: var(--xt-size, 18.75px); fill: none; stroke: currentColor;
          stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
        .xt-embed-gif { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; flex: none;
          width: var(--xt-embed-box, 24px); height: var(--xt-embed-box, 24px); border-radius: var(--xt-embed-radius, 4px); corner-shape: var(--xt-embed-corners, round);
          background: var(--xt-embed-bg, rgba(0, 0, 0, .8)); color: #fff; cursor: pointer; pointer-events: auto; transition: color .2s; }
        .xt-embed-gif:hover, .xt-embed-gif:focus-visible { color: rgb(255, 212, 0); }
        .xt-embed-gif:focus-visible { outline: 2px solid currentColor; }
        .xt-embed-gif svg { width: 62%; height: 62%; fill: none; stroke: currentColor; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; }
        .xt-embed-btn[data-state="done"], .xt-embed-gif[data-state="done"] { color: rgb(0, 186, 124); }
        .xt-embed-btn[data-state="fail"], .xt-embed-gif[data-state="fail"] { color: rgb(244, 33, 46); }
      `);

      return {
        refresh: queueScan,
        spots: () => (settings.shareMenu || settings.button ? [['share button not found', 'article:has(a[href*="/status/"])',
          () => [...document.querySelectorAll('article button, article [role="button"]')].some(isShare)]] : []),
      };
    }
  })());

  // ── save: a download button on every post with media ───────────────────────
  // also built into the single script xsave (github.com/13c37/xsave), whose docs/how-it-works.md explains it.
  // in sync with xsave 1.8.14
  defineModule((() => {
    let ours = false; // this module does the work, not the standalone script
    const DEFAULTS = { filename: '{user}-{id}-{n}', quoted: true, gifFormat: 'gif', gifFps: 'auto' };
    /** the file name parts, as buttons under the file name field */
    const TOKENS = [
      ['user', 'user', "the poster's handle"],
      ['id', 'id', "the post's number"],
      ['n', 'n', 'number of the media in the post: 1, 2, 3 …'],
      ['date', 'date', 'post date, yyyy-mm-dd'],
      ['type', 'type', 'photo, video or gif'],
      ['filename', 'filename', "x's own name of the media file"],
      ['/', '/ folder', 'everything before it becomes a subfolder'],
    ];
    /** a real post, for the example under the file name field */
    const SAMPLE = ['1866169380556706099', 'nasa', 1, 'photo', 'https://pbs.twimg.com/media/GeUH7xXWsAAx3Qz?format=jpg&name=orig', 'jpg'];

    return {
      id: 'save',
      name: 'download button',
      hint: 'photos, videos and gifs of a post in the best quality',
      defaults: DEFAULTS,
      fields: [
        ['files', [
          ['filename', 'file name', 'text:{user}-{id}-{n}', 'click a part below to insert it'],
          ['quoted', 'include media of quoted posts', 'switch'],
        ]],
        ['gifs', [
          ['gifFormat', 'save gifs as', [['gif', '.gif (converted)'], ['mp4', '.mp4 (original file)']]],
          ['gifFps', 'gif frame rate', [['auto', 'auto (fits the clip)'], [10, '10 fps (smaller)'], [15, '15 fps'], [25, '25 fps (smoother)']]],
        ]],
      ],
      // empty text falls back to the default, frame rates are stored as numbers
      clean(key, value) {
        if (typeof value !== 'string') return value;
        value = value.trim();
        return value === '' ? DEFAULTS[key] : key === 'gifFps' && /^\d+$/.test(value) ? Number(value) : value;
      },
      // live example of the file name, and one button per part that adds it where the cursor is
      helper(key, input) {
        if (key !== 'filename') return;
        const example = h('div', { className: 'xt-example' });
        input.addEventListener('input', () => {
          const [id, user, n, type, url, ext] = SAMPLE;
          example.textContent = `→ ${fileName(input.value.trim() || DEFAULTS.filename, id, user, n, type, url)}.${ext}`;
        });
        const add = (token) => {
          input.focus();
          input.setRangeText(token, input.selectionStart, input.selectionEnd, 'end');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const parts = TOKENS.map(([token, textContent, title]) => h('button', {
          type: 'button', className: 'xt-token', textContent, title, onclick: () => add(token === '/' ? '/' : `{${token}}`),
        }));
        return h('div', { className: 'xt-help' }, example, h('div', { className: 'xt-tokens' }, ...parts));
      },
      standalone: () => !ours && unsafeWindow.xsaveLoaded && 'xsave',
      start,
    };

    /** file name (may contain folders) from a template */
    function fileName(template, id, user, n, type, url) {
      const date = new Date(Number(BigInt(id) >> 22n) + 1288834974657).toISOString().slice(0, 10);
      const filename = url ? new URL(url).pathname.split('/').pop().replace(/\.\w+$/, '') : '';
      const tokens = { user, id, n, date, type, filename };
      return String(template) // older versions stored a name of digits as a number
        .replace(/\{(\w+)\}/g, (m, key) => tokens[key] ?? m)
        .split(/[/\\]/)
        .map((part) => part.replace(/[:*?"<>|\x00-\x1f]/g, '_').trim())
        .filter((part) => part && part !== '.' && part !== '..')
        .join('/') || `${user}-${id}-${n}`;
    }

    function start(settings) {
      // the standalone xsave in the same browser: the first one to run adds the buttons, the other stays inactive
      const page = unsafeWindow;
      if (!APP.single && page.xsaveLoaded) return console.info(LOG, 'save: the standalone xsave is running, download buttons stay off here');
      page.xsaveLoaded = ours = true;

      // ── media store ──────────────────────────────────────────────────────────
      /** tweet id → { user, items: [{ type, url, ext }] } */
      const media = new Map();
      /** tweet id → quoted tweet id */
      const quotes = new Map();

      function toItem(m) {
        if (m?.type === 'photo' && m.media_url_https) {
          const u = new URL(m.media_url_https);
          const ext = u.searchParams.get('format') || u.pathname.split('.').pop();
          return { type: 'photo', ext, url: `${u.origin}${u.pathname.replace(/\.\w+$/, '')}?format=${ext}&name=orig` };
        }
        const best = (m?.video_info?.variants || [])
          .filter((v) => v.content_type === 'video/mp4' || /\.mp4(\?|$)/.test(v.url))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
        if (!best) return null;
        return { type: m.type === 'animated_gif' ? 'gif' : 'video', ext: 'mp4', url: best.url };
      }

      function quotedId(t) {
        if (t.legacy?.quoted_status_id_str) return t.legacy.quoted_status_id_str;
        for (const key in t) {
          if (!key.startsWith('quoted')) continue;
          const q = t[key]?.result ?? t[key];
          const id = (q?.tweet ?? q)?.rest_id;
          if (id) return id;
        }
      }

      /** media key in a thumbnail / photo url (video poster, img src, media_url_https) */
      const mediaKey = (url) => /\/(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb|media)\/([\w-]+)/.exec(url || '')?.[1];

      /** media key → post id, so a share row outside any article (immersive feed) finds its post from the media it shows */
      const keys = new Map();
      function addKeys(id, list) {
        for (const m of list) {
          const key = mediaKey(m?.media_url_https);
          if (key) keys.set(key, id);
        }
      }

      function addTweet(t) {
        const user = t.core?.user_results?.result;
        const raw = t.media_entities2 ?? t.legacy?.extended_entities?.media ?? [];
        addKeys(t.rest_id, raw);
        const items = raw.map(toItem).filter(Boolean);
        if (items.length) media.set(t.rest_id, { user: user?.core?.screen_name ?? user?.legacy?.screen_name, items });
        const q = quotedId(t);
        if (q) quotes.set(t.rest_id, q);
      }

      function walk(o) {
        if (!o || typeof o !== 'object') return;
        if (o.__typename === 'Tweet' && o.rest_id) addTweet(o);
        for (const key in o) walk(o[key]);
      }

      function ingest(body) {
        try {
          walk(typeof body === 'string' ? JSON.parse(body) : body);
        } catch {}
        // data can arrive after the posts are drawn: relabel every post without waiting for the next dom change
        queueScan(true);
      }

      // ── network capture: graphql over fetch + xhr, plus x-web's ssr payloads ──
      const expose = (fn) => (typeof exportFunction === 'function' ? exportFunction(fn, page) : fn);
      const isGraphql = (url) => /\/graphql\/[^/]+\/\w+/.test(url);

      const pageFetch = page.fetch;
      page.fetch = expose(function (input) {
        const res = pageFetch.apply(this, arguments);
        if (isGraphql(typeof input === 'string' ? input : String(input?.url ?? input))) {
          res.then((r) => r.clone().text()).then(ingest, () => {});
        }
        return res;
      });

      const xhrOpen = page.XMLHttpRequest.prototype.open;
      page.XMLHttpRequest.prototype.open = expose(function (method, url) {
        if (isGraphql(String(url))) {
          this.addEventListener('load', () => ingest(this.responseType === 'json' ? this.response : this.responseText));
        }
        return xhrOpen.apply(this, arguments);
      });

      // x-web streams graphql results into inline scripts as kind:"Result.Ok",value:"<json string>" and removes them
      function ingestSsr(script) {
        if (script.src || !script.textContent.includes('Result.Ok')) return;
        for (const [, literal] of script.textContent.matchAll(/kind:"Result\.Ok",value:"((?:[^"\\]|\\.)*)"/g)) {
          try {
            ingest(JSON.parse(`"${literal.replace(/\\x([\da-f]{2})/gi, '\\u00$1').replace(/\\'/g, "'")}"`));
          } catch {}
        }
      }

      const fileNameOf = (...args) => fileName(settings.filename, ...args);

      // ── gif encoder (median-cut quantizer + lzw), built on the first gif download ──
      let gifEncoder;
      function createGifEncoder() {
        const codes = new Int32Array(1 << 20);
        const stamps = new Int32Array(1 << 20);
        let generation = 0;

        function quantize(rgba) {
          const n = rgba.length >> 2;
          const bins = new Uint16Array(n);
          const hist = new Uint32Array(32768);
          for (let i = 0, j = 0; i < n; i++, j += 4) {
            bins[i] = ((rgba[j] >> 3) << 10) | ((rgba[j + 1] >> 3) << 5) | (rgba[j + 2] >> 3);
            hist[bins[i]]++;
          }
          const channel = (c, ch) => (c >> (10 - ch * 5)) & 31;
          const box = (colors) => {
            let count = 0, widest = 0, axis = 0;
            for (let ch = 0; ch < 3; ch++) {
              let lo = 31, hi = 0;
              for (const c of colors) {
                const v = channel(c, ch);
                if (v < lo) lo = v;
                if (v > hi) hi = v;
              }
              if (hi - lo > widest) [widest, axis] = [hi - lo, ch];
            }
            for (const c of colors) count += hist[c];
            return { colors, axis, score: colors.length > 1 ? count * (widest + 1) : 0 };
          };
          const used = [];
          for (let c = 0; c < 32768; c++) if (hist[c]) used.push(c);
          const boxes = [box(used)];
          while (boxes.length < 256) {
            const i = boxes.reduce((best, b, k) => (b.score > boxes[best].score ? k : best), 0);
            const { colors, axis, score } = boxes[i];
            if (!score) break;
            colors.sort((a, b) => channel(a, axis) - channel(b, axis));
            let half = 0, total = 0, cut = 1;
            for (const c of colors) total += hist[c];
            while (cut < colors.length - 1 && (half += hist[colors[cut - 1]]) < total / 2) cut++;
            boxes.splice(i, 1, box(colors.slice(0, cut)), box(colors.slice(cut)));
          }
          const palette = new Uint8Array(768);
          const lut = new Uint8Array(32768);
          boxes.forEach(({ colors }, k) => {
            let r = 0, g = 0, b = 0, w = 0;
            for (const c of colors) {
              const h = hist[c];
              r += channel(c, 0) * h;
              g += channel(c, 1) * h;
              b += channel(c, 2) * h;
              w += h;
              lut[c] = k;
            }
            palette.set([r, g, b].map((v) => Math.round((v / w) * 255 / 31)), k * 3);
          });
          return { palette, indices: bins.map((c) => lut[c]) };
        }

        function lzw(px) {
          const raw = new Uint8Array(px.length * 2 + 16);
          let pos = 0, acc = 0, bits = 0, size = 9, next = 258;
          const emit = (code) => {
            acc |= code << bits;
            for (bits += size; bits >= 8; bits -= 8, acc >>>= 8) raw[pos++] = acc & 255;
            if (size < 12 && next > (1 << size) - 1) size++;
          };
          emit(256);
          generation++;
          let prefix = px[0];
          for (let i = 1; i < px.length; i++) {
            const key = (prefix << 8) | px[i];
            if (stamps[key] === generation) {
              prefix = codes[key];
              continue;
            }
            emit(prefix);
            if (next < 4096) {
              codes[key] = next++;
              stamps[key] = generation;
            } else {
              emit(256);
              generation++;
              size = 9;
              next = 258;
            }
            prefix = px[i];
          }
          emit(prefix);
          emit(257);
          if (bits) raw[pos++] = acc & 255;
          const out = new Uint8Array(1 + pos + Math.ceil(pos / 255) + 1);
          let o = 0;
          out[o++] = 8;
          for (let i = 0; i < pos; i += 255) {
            const chunk = raw.subarray(i, Math.min(i + 255, pos));
            out[o++] = chunk.length;
            out.set(chunk, o);
            o += chunk.length;
          }
          out[o++] = 0;
          return out.subarray(0, o);
        }

        return function encode(width, height) {
          const u16 = (v) => [v & 255, (v >> 8) & 255];
          const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
          const parts = [
            Uint8Array.from([...ascii('GIF89a'), ...u16(width), ...u16(height), 0, 0, 0]),
            Uint8Array.from([0x21, 0xff, 11, ...ascii('NETSCAPE2.0'), 3, 1, 0, 0, 0]),
          ];
          return {
            frame(rgba, delayCs) {
              const { palette, indices } = quantize(rgba);
              parts.push(
                Uint8Array.from([0x21, 0xf9, 4, 0, ...u16(delayCs), 0, 0, 0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0x87]),
                palette,
                lzw(indices),
              );
            },
            finish: () => new Blob([...parts, Uint8Array.of(0x3b)], { type: 'image/gif' }),
          };
        };
      }

      const once = (el, event) =>
        new Promise((resolve, reject) => {
          el.addEventListener(event, resolve, { once: true });
          el.addEventListener('error', () => reject(el.error || new Error(`${event} failed`)), { once: true });
        });

      /** native frame rate from the mp4's mdhd timescale and stts sample durations, if readable */
      function mp4Fps(buf) {
        const bytes = new Uint8Array(buf);
        const view = new DataView(buf);
        const find = (type, from = 0) => {
          for (let i = from; i < bytes.length - 4; i++) {
            if (bytes[i] === type.charCodeAt(0) && String.fromCharCode(...bytes.subarray(i, i + 4)) === type) return i + 4;
          }
          return -1;
        };
        const mdhd = find('mdhd');
        const stts = mdhd < 0 ? -1 : find('stts', mdhd);
        if (stts < 0) return 0;
        const timescale = view.getUint32(mdhd + (bytes[mdhd] === 1 ? 20 : 12));
        let samples = 0, ticks = 0;
        for (let i = 0, n = view.getUint32(stts + 4); i < n; i++) {
          const count = view.getUint32(stts + 8 + i * 8);
          samples += count;
          ticks += count * view.getUint32(stts + 12 + i * 8);
        }
        const fps = ticks ? (timescale * samples) / ticks : 0;
        return fps > 0 && fps <= 120 ? fps : 0;
      }

      /** gif frame delay in 1/100 s: the clip's own rate up to 25 fps, lowered for long or large clips to keep files sane */
      function autoDelay(fps, width, height, duration) {
        const PIXEL_BUDGET = 40e6; // decoded pixels over all frames, roughly 10–25 mb of gif
        let delay = Math.max(4, Math.round(100 / (fps || 15)));
        while (delay < 10 && (duration * 100 / delay) * width * height > PIXEL_BUDGET) delay++;
        return delay;
      }

      async function mp4ToGif(url) {
        gifEncoder ??= createGifEncoder();
        const buf = await (await fetch(url)).arrayBuffer();
        const src = URL.createObjectURL(new Blob([buf], { type: 'video/mp4' }));
        try {
          const video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src });
          await once(video, 'loadeddata');
          const { videoWidth: w, videoHeight: h, duration } = video;
          const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
          const gif = gifEncoder(w, h);
          const delayCs = settings.gifFps === 'auto' ? autoDelay(mp4Fps(buf), w, h, duration) : Math.round(100 / settings.gifFps);
          for (let t = 0; t < duration; t += delayCs / 100) {
            video.currentTime = t;
            await once(video, 'seeked');
            ctx.drawImage(video, 0, 0, w, h);
            gif.frame(ctx.getImageData(0, 0, w, h).data, delayCs);
          }
          return gif.finish();
        } finally {
          URL.revokeObjectURL(src);
        }
      }

      // ── downloads ────────────────────────────────────────────────────────────
      function saveBlob(blob, name) {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name.split('/').pop() });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
      }

      async function saveUrl(url, name) {
        try {
          await new Promise((onload, onerror) => GM_download({ url, name, onload, onerror, ontimeout: onerror }));
        } catch (err) {
          console.warn(LOG, 'save: GM_download failed, using fetch fallback', err);
          const res = await fetch(url);
          if (!res.ok) throw new Error(`${res.status} ${url}`);
          saveBlob(await res.blob(), name);
        }
      }

      async function save({ type, url, ext, name }) {
        if (type === 'gif' && settings.gifFormat === 'gif') {
          try {
            return saveBlob(await mp4ToGif(url), `${name}.gif`);
          } catch (err) {
            console.warn(LOG, 'save: gif conversion failed, saving the mp4 instead', err);
          }
        }
        await saveUrl(url, `${name}.${ext}`);
      }

      // ── dom ──────────────────────────────────────────────────────────────────
      const STATUS = /\/(\w{1,20})\/status\/(\d+)/;
      const MEDIA_SELECTOR = 'img[src*="//pbs.twimg.com/media/"], img[src*="video_thumb/"], video';
      // old layout: data-testid; x-web: data-engagement-action (see insin/control-panel-for-twitter "xweb:" commits)
      const LIKE_SELECTOR = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action="like"]';

      // every share button of a post gets the download button next to it; outside articles (media viewer, immersive feed)
      // the share row is found from share itself, not from the route
      const SHARE_SELECTOR = '[data-engagement-action="share"], [aria-label="Share post"]';

      /** the media a share row outside any article belongs to: the nearest ancestor that shows media and holds no other post's share */
      function mediaScope(el) {
        for (let n = el.parentElement, i = 0; n && i < 12; n = n.parentElement, i++) {
          if (n.querySelectorAll(SHARE_SELECTOR).length > 1) return null;
          if (n.querySelector(MEDIA_SELECTOR)) return n;
        }
        return null;
      }

      /**
       * status ids in an article (own, links, quotes) → author handle seen in the dom; without an article, the post whose
       * media the share row's scope shows, else the post in the url
       */
      function tweetIds(article, scope) {
        const ids = new Map();
        const add = (href) => {
          const m = STATUS.exec(href || '');
          if (m && !ids.has(m[2])) ids.set(m[2], m[1]);
        };
        if (article) {
          add(article.closest('[data-href]')?.getAttribute('data-href'));
          for (const a of article.querySelectorAll('a[href*="/status/"]')) add(a.getAttribute('href'));
        } else if (scope) {
          for (const el of scope.querySelectorAll(MEDIA_SELECTOR)) {
            const id = keys.get(mediaKey(el.poster || el.src));
            if (id && !ids.has(id)) ids.set(id, '');
          }
        }
        if (!ids.size) add(location.pathname);
        for (const id of ids.keys()) {
          const q = quotes.get(id);
          if (q && !ids.has(q)) ids.set(q, '');
        }
        return ids;
      }

      function actionBar(article) {
        for (const like of article.querySelectorAll(LIKE_SELECTOR)) {
          if (like.closest('article') !== article) continue;
          return like.dataset.engagementAction ? like.parentElement : like.closest('[role="group"]');
        }
      }

      const ICONS = {
        idle: [null, 'M12 3v11.5M6.5 9l5.5 5.5L17.5 9M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15'],
        loading: ['Downloading…', 'M12 3a9 9 0 1 0 9 9'],
        done: ['Downloaded', 'M5 12.5l4.5 4.5L19 7'],
        fail: ['Download failed', 'M7 7l10 10M17 7 7 17'],
      };

      function setState(btn, state) {
        const [fixed, d] = ICONS[state];
        const label = fixed ?? (btn.dataset.label || 'Download media');
        btn.dataset.state = state;
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.querySelector('path').setAttribute('d', d);
      }

      function createButton() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.append(document.createElementNS(ns, 'path'));
        const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'xt-save-btn' });
        btn.append(svg);
        btn.addEventListener('click', onClick);
        setState(btn, 'idle');
        return btn;
      }

      function collectJobs(article, ids = tweetIds(article)) {
        const jobs = [];
        const seen = new Set();
        for (const [id, domUser] of settings.quoted ? ids : [...ids].slice(0, 1)) {
          const entry = media.get(id);
          entry?.items.forEach((item, i) => {
            if (seen.has(item.url)) return;
            seen.add(item.url);
            jobs.push({ ...item, name: fileNameOf(id, entry.user || domUser || 'x', i + 1, item.type, item.url) });
          });
        }
        return jobs;
      }

      /** "Download image", "Download 4 images + 1 video", "Download GIF as mp4", … */
      function describe(jobs) {
        if (!jobs.length) return 'Download media';
        const nouns = {
          photo: ['image', 'images'],
          video: ['video', 'videos'],
          gif: settings.gifFormat === 'gif' ? ['GIF', 'GIFs'] : ['GIF as mp4', 'GIFs as mp4'],
        };
        const counts = {};
        for (const { type } of jobs) counts[type] = (counts[type] || 0) + 1;
        if (jobs.length === 1) return `Download ${nouns[jobs[0].type][0]}`;
        return `Download ${Object.entries(counts).map(([type, n]) => `${n} ${nouns[type][n === 1 ? 0 : 1]}`).join(' + ')}`;
      }

      // buttons waiting for the native look. scan() measures them all first, then styles them: reading layout between
      // dom writes would force a fresh layout for every post
      let unstyled = [];

      /** copy icon size, hit area and colour from x's own share / bookmark icon in the same bar */
      function matchNative() {
        const looks = unstyled.map(([btn, bar]) => {
          // share's icon first: other scripts' buttons may sit in the same bar
          const icon = bar.querySelector(`:is(${SHARE_SELECTOR}) svg`) || [...bar.querySelectorAll('svg')].reverse().find((svg) => !btn.contains(svg));
          const size = icon?.getBoundingClientRect().width;
          if (!size) return null;
          const box = icon.closest('button, a, [role="button"]')?.getBoundingClientRect();
          return { size, box: box?.height > size ? box.height : 0, color: getComputedStyle(icon).color };
        });
        unstyled.forEach(([btn], i) => {
          const look = looks[i];
          if (!look) return;
          btn.style.setProperty('--xt-save-size', `${look.size}px`);
          if (look.box) btn.style.setProperty('--xt-save-box', `${look.box}px`);
          btn.style.setProperty('--xt-save-color', look.color);
          btn.dataset.styled = '';
        });
        unstyled = [];
      }

      /** a post's media from x's own relay store on the page: the store hangs on a react provider far above the post, a post is
       * the record btoa('Tweet:' + id) and its media are linked records ({ __ref } / { __refs }) under media_entities2 */
      function fromRelay(el, id) {
        try {
          const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
          for (let fiber = key && el[key], depth = 0; fiber && depth < 800; fiber = fiber.return, depth++) {
            const p = fiber.memoizedProps;
            const env = p && [p, p.value, p.environment, p.value?.environment].find((c) => typeof c?.getStore === 'function');
            if (!env) continue;
            const source = env.getStore().getSource();
            const link = (v, n = 0) => {
              if (!v || typeof v !== 'object' || n > 8) return v;
              if (v.__ref) return link(source.get(v.__ref), n + 1);
              if (v.__refs) return v.__refs.map((r) => link(source.get(r), n + 1));
              if (Array.isArray(v)) return v.map((x) => link(x, n + 1));
              return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, link(x, n + 1)]));
            };
            const list = link(source.get(btoa(`Tweet:${id}`))?.media_entities2);
            return Array.isArray(list) ? list : [];
          }
        } catch (err) {
          console.warn(LOG, 'save: relay store lookup failed', err);
        }
        return [];
      }

      /** fills in a post the graphql capture missed (rendered before the hook, other endpoints) from x's relay store on the page.
       * x's public embed api is no option: since 2026-12-18 it answers x's own embed widget only (xsave's docs/how-it-works.md) */
      function resolve(id, user, el) {
        const list = fromRelay(el, id);
        const found = list.map(toItem).filter(Boolean);
        if (!found.length) return;
        addKeys(id, list);
        media.set(id, { user, items: found });
      }

      /** last resort: original-size versions of the photos shown in the post */
      function domPhotos(article) {
        if (!article) return [];
        const [id, user] = tweetIds(article).entries().next().value || [];
        const urls = [...new Set([...article.querySelectorAll('img[src*="//pbs.twimg.com/media/"]')].map((img) => img.src))];
        return urls.map((src, i) => {
          const item = toItem({ type: 'photo', media_url_https: src });
          return { ...item, name: fileNameOf(id || '0', user || 'x', i + 1, 'photo', item.url) };
        });
      }

      async function onClick(e) {
        e.preventDefault();
        e.stopPropagation();
        const btn = e.currentTarget;
        if (btn.dataset.state === 'loading') return;
        const article = btn.closest('article');
        const scope = article ? null : mediaScope(btn);
        setState(btn, 'loading');
        try {
          // first, not only when nothing is there: a captured quote must not hide that the post's own media is missing
          for (const [id, user] of tweetIds(article, scope)) if (!media.has(id)) resolve(id, user, article || scope);
          let jobs = collectJobs(article, tweetIds(article, scope));
          if (!jobs.length) jobs = domPhotos(article);
          if (!jobs.length) throw new Error('no downloadable media found for this post');
          for (const job of jobs) await save(job);
          setState(btn, 'done');
        } catch (err) {
          console.error(LOG, 'save:', err);
          setState(btn, 'fail');
          setTimeout(() => btn.dataset.state === 'fail' && setState(btn, 'idle'), 3000);
        }
      }

      // a narrow row on x-web (the post beside an open photo): x gives every cell the same share of the width, so an added
      // button pushes the counts into the next icon. there the cells are as wide as their content and the icons sit closer.
      // 470 px: where x's icons, five-character counts and two added buttons stop fitting at x's own spacing
      const TIGHT = 470;
      const rows = new ResizeObserver((entries) => {
        for (const { target, contentRect } of entries) target.toggleAttribute('data-xt-save-tight', contentRect.width < TIGHT);
      });

      function fitRow(bar, on) {
        if (on && bar.querySelector(':scope > [data-engagement-action]')) return rows.observe(bar);
        rows.unobserve(bar);
        bar.removeAttribute('data-xt-save-tight');
      }

      /**
       * article: the post, null for a share row outside any article (media viewer, immersive feed), where the button shows
       * when the row has media and a post. the button goes right after share, before other scripts' buttons
       * (shared order: xtweaks docs/x-ui-rules.md), or at the end of the bar when it has no share
       */
      function process(article, bar = actionBar(article), share = null) {
        if (!bar) return;
        const scope = article ? null : mediaScope(bar);
        const ids = tweetIds(article, scope);
        const show = article
          ? !!article.querySelector(MEDIA_SELECTOR) || [...ids.keys()].some((id) => media.has(id))
          : !!scope && ids.size > 0;
        let btn = bar.querySelector(':scope > .xt-save-btn');
        const shown = !!btn && !btn.hidden;
        if (!btn) {
          if (!show) return;
          btn = createButton();
          bar.dataset.xtSave = '';
          share ||= bar.querySelector(SHARE_SELECTOR);
          const slot = share && [...bar.children].find((c) => c.contains(share));
          if (slot) slot.after(btn);
          else bar.append(btn);
        }
        if (!('styled' in btn.dataset)) unstyled.push([btn, bar]);
        // x recycles article nodes: reset the button when it now belongs to another post
        const main = ids.keys().next().value || '';
        // the label follows the captured media, which can arrive after the button
        const label = describe(collectJobs(article, ids));
        if (btn.dataset.tweet !== main || btn.dataset.label !== label) {
          if (btn.dataset.tweet !== main) btn.dataset.state = 'idle';
          btn.dataset.tweet = main;
          btn.dataset.label = label;
          if (btn.dataset.state === 'idle') setState(btn, 'idle');
        }
        btn.hidden = !show;
        if (show !== shown) fitRow(bar, show);
      }

      // x changes the page many times per second, mostly inside one post (counts, media loading): a scan visits only the
      // posts the dom changed in since the last one. new post data, another url or changed settings revisit every post
      let queued = false;
      let full = true;
      let path = '';
      const changed = new Set();
      function queueScan(all = false) {
        if (all) full = true;
        if (queued) return;
        queued = true;
        requestAnimationFrame(scan);
      }

      function changedArticles() {
        const out = new Set();
        const up = (el) => {
          for (let a = el?.closest('article'); a; a = a.parentElement?.closest('article')) out.add(a);
        };
        for (const node of changed) {
          if (!node.isConnected) continue;
          up(node);
          if (node.nodeType === 1) for (const a of node.querySelectorAll('article')) out.add(a);
        }
        changed.clear();
        return out;
      }

      function scan() {
        queued = false;
        if (location.pathname !== path) {
          path = location.pathname;
          full = true;
        }
        const articles = full ? document.querySelectorAll('article') : changedArticles();
        if (full) changed.clear();
        full = false;
        // every post with its own action bar, x-web nests posts in an outer article; quoted posts never get one
        for (const article of articles) {
          if (article.isConnected && !article.closest('[data-slot="embedded-tweet-frame"]')) process(article);
        }
        for (const share of document.querySelectorAll(SHARE_SELECTOR)) {
          if (!share.closest('article, .xt-save-btn')) process(null, share.closest('[role="group"]') || share.parentElement, share);
        }
        matchNative();
      }

      new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.target.nodeName === 'SCRIPT') ingestSsr(m.target);
          for (const node of m.addedNodes) {
            if (node.nodeName === 'SCRIPT') ingestSsr(node);
            // an added element may hold whole posts; added text or a removed child changes the post it sits in
            else changed.add(node.nodeType === 1 ? node : m.target);
          }
          if (m.removedNodes.length) changed.add(m.target);
        }
        queueScan();
      }).observe(document, { childList: true, subtree: true });

      GM_addStyle(`
        .xt-save-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; align-self: center;
          width: var(--xt-save-box, 34.75px); height: var(--xt-save-box, 34.75px); border-radius: 9999px;
          color: var(--xt-save-color, rgb(113, 118, 123)); cursor: pointer; flex: none; pointer-events: auto;
          transition: color .2s, background-color .2s; }
        [data-xt-save-tight] > [data-engagement-action] { flex: 0 1 auto; }
        [data-xt-save-tight] [data-engagement-action] > button > :first-child { padding-inline: 3px; }
        [data-xt-save-tight] button[data-engagement-action="share"], [data-xt-save-tight] button[data-engagement-action="share"] > :first-child { width: 30px; min-width: 0; padding-inline: 0; }
        [data-xt-save-tight] > .xt-save-btn { width: 26px; }
        .xt-save-btn[hidden] { display: none; }
        .xt-save-btn:hover, .xt-save-btn:focus-visible { color: rgb(29, 155, 240); background-color: rgba(29, 155, 240, .1); }
        .xt-save-btn svg { width: var(--xt-save-size, 18.75px); height: var(--xt-save-size, 18.75px); fill: none; stroke: currentColor;
          stroke-width: 2; stroke-linecap: butt; stroke-linejoin: miter; }
        .xt-save-btn[data-state="loading"] svg { stroke-linecap: round; }
        .xt-save-btn[data-state="loading"] svg { animation: xt-save-spin .8s linear infinite; }
        .xt-save-btn[data-state="done"] { color: rgb(0, 186, 124); }
        .xt-save-btn[data-state="fail"] { color: rgb(244, 33, 46); }
        @keyframes xt-save-spin { to { transform: rotate(360deg); } }
      `);

      return {
        refresh: () => queueScan(true),
        spots: () => [['no download button on posts with photos', 'article img[src*="//pbs.twimg.com/media/"]',
          () => !!document.querySelector('.xt-save-btn')]],
      };
    }
  })());

  // ── viewer: original-size photo viewer ──────────────────────────────────
  // same feature as the standalone twOpenOriginalImage (github.com/13c37/twOpenOriginalImage), a fork of
  // furyu's original (github.com/furyutei/twOpenOriginalImage); its docs/ explain x's layouts and the viewer.
  // viewer() below is that script's code, unchanged except for its guard message and without start_carousel_drag(),
  // which is a tweak of its own here (drag.js). the settings differ too: they live in the shared panel instead of
  // gm_config, and a change applies after reloading x.
  // in sync with twOpenOriginalImage 0.1.71
  //
  // The MIT License (MIT)
  // 
  // Copyright (c) 2016 furyu <furyutei@gmail.com>
  // Copyright (c) 2026 13c37
  // mit licence, as xtweaks: see LICENSE.

  defineModule((() => {
    const ACTIONS = [
      ['display_all', 'display all in one page'],
      ['display_one', 'display one image per page'],
      ['download_one', 'download selected image'],
      ['download_all', 'download all images'],
      ['download_zip', 'download as zip'],
    ];
    const ACTIONS_OR_NOTHING = [...ACTIONS, ['do_nothing', 'do nothing']];
    // same keys and defaults as the standalone script's settings
    const DEFAULTS = {
      OVERRIDE_CLICK_EVENT: true,
      DEFAULT_ACTION_ON_CLICK_EVENT: 'display_all',
      DEFAULT_ACTION_ON_ALT_CLICK_EVENT: 'display_one',
      DEFAULT_ACTION_ON_SHIFT_CLICK_EVENT: 'download_one',
      DISPLAY_OVERLAY: true,
      SWAP_IMAGE_URL: false,
      VIEWER_CAROUSEL: false,
      DISPLAY_ORIGINAL_BUTTONS: false,
      BUTTON_TEXT: '',
      DOWNLOAD_HELPER_SCRIPT_IS_VALID: true,
      HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY: true,
      SAME_FILENAME_AS_IN_ZIP: true,
      SUPPRESS_FILENAME_SUFFIX: false,
      PLACE_TIMELINE: true,
      PLACE_POST: true,
      PLACE_MEDIA: true,
      PLACE_DM: true,
    };

    return {
      id: 'viewer',
      name: 'photo viewer',
      hint: 'click a photo to see the post\'s photos in original size',
      imagePages: true,
      defaults: DEFAULTS,
      fields: [
        ['click actions', [
          ['OVERRIDE_CLICK_EVENT', 'open photos with a click', 'switch', 'off: a click goes to x'],
          ['DEFAULT_ACTION_ON_CLICK_EVENT', 'click', ACTIONS],
          ['DEFAULT_ACTION_ON_ALT_CLICK_EVENT', 'alt + click', ACTIONS_OR_NOTHING],
          ['DEFAULT_ACTION_ON_SHIFT_CLICK_EVENT', 'shift + click', ACTIONS_OR_NOTHING],
        ]],
        ['where clicks open it', [
          ['PLACE_TIMELINE', 'timeline (home, lists, search, profiles)', 'switch'],
          ['PLACE_POST', 'post pages', 'switch'],
          ['PLACE_MEDIA', 'media tab and photo grids', 'switch'],
          ['PLACE_DM', 'direct messages', 'switch', 'a place you switch off is left to x'],
        ]],
        ['viewer', [
          ['DISPLAY_OVERLAY', 'open in the same tab', 'switch', 'off: a new tab'],
          ['VIEWER_CAROUSEL', 'one photo at a time', 'switch', 'slide sideways instead of scrolling (carousel)'],
        ]],
        ['on posts', [
          ['DISPLAY_ORIGINAL_BUTTONS', 'button that opens the viewer', 'switch'],
          ['BUTTON_TEXT', 'button label', 'text:e.g. original', 'empty: icon only'],
          ['SWAP_IMAGE_URL', 'timeline photos in original size', 'switch', 'uses more data'],
        ]],
        ['downloads', [
          ['DOWNLOAD_HELPER_SCRIPT_IS_VALID', 'download buttons', 'switch', 'in the viewer and on photo pages'],
          ['HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY', 'only show them under the mouse', 'switch'],
          ['SAME_FILENAME_AS_IN_ZIP', 'name single photos like those in a zip', 'switch'],
          ['SUPPRESS_FILENAME_SUFFIX', 'drop “-orig” from file names', 'switch'],
        ]],
      ],
      // a value the select doesn't offer (older versions stored text) falls back to the default
      load(settings) {
        for (const [key, options] of [['DEFAULT_ACTION_ON_CLICK_EVENT', ACTIONS], ['DEFAULT_ACTION_ON_ALT_CLICK_EVENT', ACTIONS_OR_NOTHING], ['DEFAULT_ACTION_ON_SHIFT_CLICK_EVENT', ACTIONS_OR_NOTHING]]) {
          if (!options.some(([value]) => value === settings[key])) settings[key] = DEFAULTS[key];
        }
      },
      clean: (key, value) => (typeof value === 'string' && key === 'BUTTON_TEXT' ? value.trim() : value),
      sync(inputs) {
        // the label only matters when buttons are shown; firefox can't open the overlay (as in the standalone script)
        const button = inputs.DISPLAY_ORIGINAL_BUTTONS.checked, click = inputs.OVERRIDE_CLICK_EVENT.checked;
        inputs.BUTTON_TEXT.disabled = !button;
        // a click on the post button does the same as one on a photo; the places are only for photos
        for (const key of ['CLICK', 'ALT_CLICK', 'SHIFT_CLICK']) inputs[`DEFAULT_ACTION_ON_${key}_EVENT`].disabled = !click && !button;
        for (const key of ['TIMELINE', 'POST', 'MEDIA', 'DM']) inputs[`PLACE_${key}`].disabled = !click;
        inputs.VIEWER_CAROUSEL.disabled = !inputs.DISPLAY_OVERLAY.checked;
        inputs.HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY.disabled = !inputs.DOWNLOAD_HELPER_SCRIPT_IS_VALID.checked;
        if (/firefox/i.test(navigator.userAgent)) inputs.DISPLAY_OVERLAY.disabled = true;
      },
      standalone: () => !!document.querySelector('#twOpenOriginalImage_touched:not([data-xtweaks])') && 'twOpenOriginalImage',
      start(settings) {
        // the viewer reads the page (body, theme, layout) when it starts: wait for it, like the standalone script (document-end)
        let on = false;
        const run = () => {
          // set by whichever runs first, the standalone script or this one
          on = !document.getElementById('twOpenOriginalImage_touched');
          try {
            viewer(window, document, { ...settings });
          } finally {
            // tells the drag module that this element is ours and not the standalone script's
            if (on) document.getElementById('twOpenOriginalImage_touched')?.setAttribute('data-xtweaks', '');
          }
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
        else run();
        // the photo link: NEW_X_PHOTO_LINK_SELECTOR below. only photos in a link to x itself count: video covers, ad cards
        // and photos in quoted posts are the same kind of image without a photo link (checked live 2026-12-24)
        return {
          spots: () => (on ? [['photo links not found',
            'article a[href^="/"]:not([href*="/article/"], [href*="/video/"]) img[src*="//pbs.twimg.com/media/"]',
            () => !!document.querySelector('a[href*="/status/"][href*="/photo/"]')]] : []),
        };
      },
    };

    function viewer( w, d, user_options ) {

  var SCRIPT_NAME = 'twOpenOriginalImage',
      SCRIPT_NAME_JA = '原寸びゅー',
      
      IS_TOUCHED = ( function () {
          var touched_id = SCRIPT_NAME + '_touched',
              touched_element = d.querySelector( '#' + touched_id );
          
          if ( touched_element ) {
              return true;
          }
          
          touched_element = d.createElement( 'b' );
          touched_element.id = touched_id;
          touched_element.style.display = 'none';
          
          d.documentElement.appendChild( touched_element );
          
          return false;
      } )();

  if ( IS_TOUCHED ) {
      // the standalone twOpenOriginalImage got here first (or the other way round): it does the work
      console.info( LOG, 'viewer: the standalone twOpenOriginalImage is running, the viewer stays off here' );
      return;
  }
      

  if ( /^https:\/\/(twitter|x)\.com\/i\/cards/.test( w.location.href ) ) {
      // https://twitter.com/i/cards/～ では実行しない
      return;
  }

  // ■ パラメータ
  var OPTIONS = {
      SHOW_IN_DETAIL_PAGE : true // true: 詳細ページで動作
  ,   SHOW_IN_TIMELINE : true // true: タイムラインで動作
  ,   DISPLAY_OVERLAY : true // true: 全ての画像を同一ページで開く際に(別タブで開かず)タイムライン上にオーバーレイする
  ,   OVERRIDE_CLICK_EVENT : true // true: ツイート中の画像クリックで原寸画像を開く
  ,   PLACE_TIMELINE : true // true: clicks on home, lists, search and profiles
  ,   PLACE_POST : true // true: clicks on post pages
  ,   PLACE_MEDIA : true // true: clicks on photo grids (a profile's media tab, search → media)
  ,   PLACE_DM : true // true: clicks in direct messages
  ,   VIEWER_CAROUSEL : false // true: the viewer shows one photo at a time and slides sideways instead of scrolling
  ,   DISPLAY_ORIGINAL_BUTTONS : false // true: [原寸画像]ボタンを表示 (default off: click the photo instead)
  ,   DOWNLOAD_HELPER_SCRIPT_IS_VALID : true // true: ダウンロードヘルパー機能有効
  ,   DOWNLOAD_ZIP_IS_VALID : true // true: ZIPダウンロード有効
  ,   SWAP_IMAGE_URL : false // true: タイムラインの画像を orig 画像と差し替え
  ,   HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY : true // true: ダウンロードボタンを自動的に隠す(オーバーレイ表示時)
  ,   SUPPRESS_FILENAME_SUFFIX : false // true : ファイル名の接尾辞(-orig等)抑制
  ,   SHOW_IMAGES_OF_QUOTE_TWEET : true // true : 引用ツイート中の画像も対象とする
  ,   SAME_FILENAME_AS_IN_ZIP : true // true : 個別ダウンロード時のファイル名をZIPのものと揃える

  ,   OPERATION : true // true: 動作中、false: 停止中

  ,   WAIT_AFTER_OPENPAGE : 500 // Firefox でページを開いた後、画像を挿入するまでのタイムラグ(ms)
      // TODO: Firefox(Greasemonkey) で window.open() した後 document を書きかえるまでにウェイトをおかないとうまく行かない
  ,   KEYCODE_DISPLAY_IMAGES : 86 // 画像を開くときのキーコード(keydown用)(86=[v])
  ,   KEYCODE_CLOSE_OVERLAY : 27 // 画像を閉じるときのキー(keydown用)(27=[Esc])(※オーバーレイ時のみ)
  ,   HELP_KEYCHAR_DISPLAY_IMAGES : 'v'
  ,   SCROLL_STEP : 100 // オーバーレイ表示時の[↑][↓]によるスクロール単位(pixel)
  ,   SMOOTH_SCROLL_STEP : 100 // オーバーレイ表示時のスムーズスクロール単位(pixel)
  ,   SMOOTH_SCROLL_INTERVAL : 10 // オーバーレイ表示時のスムーズスクロールの間隔(ms)
  ,   DEFAULT_IMAGE_SIZE : 'fit-window' // オーバーレイ表示時の画像幅初期値 ( 'full' / 'fit-width' / 'fit-height' / 'fit-window' )
  ,   DEFAULT_IMAGE_BACKGROUND_COLOR : 'black' // オーバーレイ表示時の画像背景色初期値 ('black' または 'white')
  };


  // 共通変数
  var DEBUG = false,
      
      make_is_url_function = function ( reg_url ) {
          return function ( url ) {
              if ( ! url ) {
                  url = w.location.href;
              }
              return reg_url.test( url );
          };
      }, // end of make_is_url_function()
      
      is_twitter = make_is_url_function( /^https?:\/\/(?:mobile\.)?(twitter|x)\.com\// ),
      is_media_url = make_is_url_function( /^https?:\/\/pbs\.twimg\.com\/media\// ),
      // [2026-11] x's redesigned web client: no div#react-root / data-testid / <time>, the <html> element carries data-app-version.
      // the entry script tells the two clients apart most reliably: abs.twimg.com/x-web/x-web/entry-client*.js (new)
      // vs abs.twimg.com/responsive-web/client-web*/main.*.js (old). idea from control panel for twitter (mit), see docs/x-new-ui-notes.md
      is_new_x_client = ( () => {
          const
              script_urls = [ ... d.querySelectorAll( 'script[src*="abs.twimg.com/"]' ) ].map( ( script ) => script.getAttribute( 'src' ) ),
              has_new_entry = script_urls.some( ( url ) => /\/x-web\/[^?#]*entry-client[^\/?#]*\.js/.test( url ) ),
              has_old_entry = script_urls.some( ( url ) => /\/responsive-web\/client-web[^\/]*\/main\.[^\/?#]+\.js/.test( url ) ),
              is_new_x_client = is_twitter() && ( has_new_entry || ( ( ! has_old_entry ) && ( ! d.querySelector( 'div#react-root' ) ) && d.documentElement.hasAttribute( 'data-app-version' ) ) );
          return () => is_new_x_client;
      } )(),
      is_react_page = ( () => {
          const
              is_react_page = ( !! d.querySelector( 'div#react-root' ) ) || is_new_x_client();
          return () => is_react_page;
      } )(),
      is_react_twitter = ( () => {
          const
              is_react_twitter = is_react_page() && is_twitter();
          return () => is_react_twitter;
      } )(),
      
      LANGUAGE = ( function () {
          var lang = 'en';
          
          try {
              // デフォルトはブラウザの設定を使用
              lang = ( w.navigator.browserLanguage || w.navigator.language || w.navigator.userLanguage ).substr( 0, 2 );
          }
          catch ( error ) {
          }
          
          if ( is_twitter() ) {
              try {
                  // twitter.com の場合は、サイトの言語設定に従う
                  lang = d.querySelector( 'html' ).getAttribute( 'lang' );
              }
              catch ( error ) {
              }
          }
          
          return lang;
      } )(),
      
      // X's own font (Chirp) everywhere, same stack as the settings window and post button; system UI font where Chirp isn't loaded
      FONT_FAMILY = 'TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, "Hiragino Kaku Gothic ProN", Meiryo, sans-serif',
      
      LOADING_SVG = `
          <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
              <path d="M94,50 a44,44,0,1,1,-44,-44" stroke="currentColor" fill="none" stroke-width="12">
                  <animateTransform attributeName="transform" type="rotate" dur="1s" from="0,50,50" to="360,50,50" repeatCount="indefinite" />
              </path>
          </svg>
      `;


  switch ( LANGUAGE ) {
      case 'ja' :
          OPTIONS.TITLE_PREFIX = '画像: ';
          OPTIONS.TWEET_LINK_TEXT = '元ツイート⤴';
          OPTIONS.CLOSE_TEXT = '☒ 閉じる[Esc]';
          OPTIONS.BUTTON_TEXT = '原寸画像';
          OPTIONS.BUTTON_HELP_DISPLAY_ALL_IN_ONE_PAGE = '全ての画像を同一ページで開く';
          OPTIONS.BUTTON_HELP_DISPLAY_ONE_PER_PAGE = '画像を個別に開く';
          OPTIONS.BUTTON_HELP_DOWNLOAD_IMAGES = '全ての画像を保存';
          OPTIONS.BUTTON_HELP_DOWNLOAD_ONE_IMAGE = '選択した画像を保存';
          OPTIONS.BUTTON_HELP_DOWNLOAD_IMAGES_ZIP = 'ZIPで保存';
          OPTIONS.BUTTON_HELP_DO_NOTHING = '何もしない';
          OPTIONS.DOWNLOAD_HELPER_BUTTON_TEXT = 'ダウンロード';
          OPTIONS.HELP_KEYPRESS_DISPLAY_IMAGES = '原寸画像を開く 【' + SCRIPT_NAME_JA + '】';
          OPTIONS.HELP_OVERLAY_SHORTCUT_MOVE_NEXT = '[j]次の画像';
          OPTIONS.HELP_OVERLAY_SHORTCUT_MOVE_PREVIOUS = '[k]前の画像';
          OPTIONS.HELP_OVERLAY_SHORTCUT_DOWNLOAD = '[d]保存';
          OPTIONS.HELP_OVERLAY_SHORTCUT_DOWNLOAD_ZIP = '[z]ZIP';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY = '[c]コピー';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_BUSY = '[c]コピー中…';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_DONE = '[c]コピー済み';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_FAILED = '[c]コピー失敗';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE = '[s]サイズ:';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FULL = '原寸';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FIT_WIDTH = '幅調節';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FIT_HEIGHT = '高さ調節';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FIT_WINDOW = '全体表示';
          OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR = '[b]背景:';
          OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR_BLACK = '黒';
          OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR_WHITE = '白';
          break;
      default :
          OPTIONS.TITLE_PREFIX = 'IMG: ';
          OPTIONS.TWEET_LINK_TEXT = 'Tweet';
          OPTIONS.CLOSE_TEXT = 'Close [Esc]';
          OPTIONS.BUTTON_TEXT = 'Original';
          OPTIONS.BUTTON_HELP_DISPLAY_ALL_IN_ONE_PAGE = 'Display all in one page';
          OPTIONS.BUTTON_HELP_DISPLAY_ONE_PER_PAGE = 'Display one image per page';
          OPTIONS.BUTTON_HELP_DOWNLOAD_IMAGES = 'Download all images';
          OPTIONS.BUTTON_HELP_DOWNLOAD_ONE_IMAGE = 'Download selected image';
          OPTIONS.BUTTON_HELP_DOWNLOAD_IMAGES_ZIP = 'Download as ZIP';
          OPTIONS.BUTTON_HELP_DO_NOTHING = 'Do nothing';
          OPTIONS.DOWNLOAD_HELPER_BUTTON_TEXT = 'Download';
          OPTIONS.HELP_KEYPRESS_DISPLAY_IMAGES = 'Display original images (' + SCRIPT_NAME + ')';
          OPTIONS.HELP_OVERLAY_SHORTCUT_MOVE_NEXT = '[j]next';
          OPTIONS.HELP_OVERLAY_SHORTCUT_MOVE_PREVIOUS = '[k]previous';
          OPTIONS.HELP_OVERLAY_SHORTCUT_DOWNLOAD = '[d]download';
          OPTIONS.HELP_OVERLAY_SHORTCUT_DOWNLOAD_ZIP = '[z]zip';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY = '[c]copy';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_BUSY = '[c]copying…';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_DONE = '[c]copied';
          OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_FAILED = '[c]copy failed';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE = '[s]size:';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FULL = 'full';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FIT_WIDTH = 'fit-width';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FIT_HEIGHT = 'fit-height';
          OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE_FIT_WINDOW = 'fit-window';
          OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR = '[b]bgcolor:';
          OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR_BLACK = 'black';
          OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR_WHITE = 'white';
          break;
  }

  // all UI text in lower case (overlay bar, buttons, tooltips, download button)
  Object.keys( OPTIONS ).forEach( function ( key ) {
      if ( ( typeof OPTIONS[ key ] == 'string' ) && /^(HELP_|BUTTON_HELP_|CLOSE_TEXT$|BUTTON_TEXT$|DOWNLOAD_HELPER_BUTTON_TEXT$|TWEET_LINK_TEXT$)/.test( key ) ) {
          OPTIONS[ key ] = OPTIONS[ key ].toLowerCase();
      }
  } );

  function to_array( array_like_object ) {
      return Array.prototype.slice.call( array_like_object );
  } // end of to_array()




  function log_debug() {
      if ( ! DEBUG ) {
          return;
      }
      var arg_list = [ '[' + SCRIPT_NAME + ']', '(' + ( new Date().toISOString() ) + ')' ];
      
      console.log.apply( console, arg_list.concat( to_array( arguments ) ) );
  } // end of log_debug()


  function log_info() {
      var arg_list = [ '[' + SCRIPT_NAME + ']', '(' + ( new Date().toISOString() ) + ')' ];
      
      console.info.apply( console, arg_list.concat( to_array( arguments ) ) );
  } // end of log_info()




  function log_error() {
      var arg_list = [ '[' + SCRIPT_NAME + ']', '(' + ( new Date().toISOString() ) + ')' ];
      
      console.error.apply( console, arg_list.concat( to_array( arguments ) ) );
  } // end of log_error()


  var object_extender = ( function () {
      // 参考: [newを封印して、JavaScriptでオブジェクト指向する(1): Architect Note](http://blog.tojiru.net/article/199670885.html?seesaa_related=related_article)
      function object_extender( base_object ) {
          var template = object_extender.template,
              mixin_object_list = Array.prototype.slice.call( arguments, 1 ),
              expanded_object;
          
          template.prototype = base_object;
          
          expanded_object = new template();
          
          mixin_object_list.forEach( function ( object ) {
              Object.keys( object ).forEach( function ( name ) {
                  expanded_object[ name ] = object[ name ];
              } );
          } );
          
          return expanded_object;
      } // end of object_extender()
      
      
      object_extender.template = function () {};
      
      return object_extender;
  } )(); // end of object_extender()


  var is_firefox = ( function () {
      var flag = ( 0 <= w.navigator.userAgent.toLowerCase().indexOf( 'firefox' ) );
      
      return function () {
          return flag;
      };
  } )(); // end of is_firefox()




  var is_mac = ( function () {
      var flag = ( 0 <= w.navigator.platform.toLowerCase().indexOf( 'mac' ) );
      
      return function () {
          return flag;
      };
  } )(); // end of is_mac()









  var body_computed_style = getComputedStyle( d.body );

  function is_night_mode() {
      if ( is_new_x_client() ) {
          // new client: <html data-theme="dark|light"> (no dim any more); reading it is cheaper than a computed style
          const theme = d.documentElement.getAttribute( 'data-theme' );
          if ( ( theme == 'dark' ) || ( theme == 'light' ) ) {
              return ( theme == 'dark' );
          }
      }
      if ( is_react_page() ) {
          // 新 Twitter 用判定
          try {
              return ( body_computed_style.backgroundColor != 'rgb(255, 255, 255)' );
              // [2019.08.07] メニューがサイドバーの「ダークモード」から、「もっと見る」＞「表示」＞「背景画像」に変更、種類も3種になった
              // → document.body の background-color で判定（デフォルト: rgb(255, 255, 255)・ダークブルー: rgb(21, 32, 43)・ブラック: rgb(0, 0, 0)）
              
              // TODO: 下記のようなエラーが記録されることがあり、回避方法不明（try~catchにもかからない）→別の拡張機能がフォントを読み込もうとしているためか？（とりあえず保留）
              //  Refused to load the font 'https://fonts.gstatic.com/s/materialicons/v31/2fcrYFNaTjcS6g4U3t-Y5UEw0lE80llgEseQY3FEmqw.woff2' because it violates the following Content Security Policy directive: "font-src 'self' https://*.twimg.com".
          }
          catch ( error ) {
              return false;
          }
      }
      else {
          // 旧 Twitter 用判定
          var nightmode_icon = d.querySelector( '#user-dropdown .js-nightmode-icon' );
          if ( ! nightmode_icon ) {
              return false;
          }
          return ( nightmode_icon.classList.contains( 'Icon--lightBulbOff' ) || nightmode_icon.classList.contains( 'Icon--crescentFilled' ) );
      }
  } // end of is_night_mode()


  function has_some_classes( node, class_list ) {
      if ( ! Array.isArray( class_list ) ) {
          class_list = [ class_list ];
      }
      
      return class_list.some( function ( class_name, index, self ) {
          return node.classList.contains( class_name );
      } );
  } // end of has_some_classes()


  function search_ancestor( node, class_list, contains_self ) {
      var ancestor = null;
      
      if ( ! contains_self ) {
          node = node.parentNode;
      }
      
      while ( node && ( node.nodeType == 1 ) ) {
          if ( has_some_classes( node, class_list ) ) {
              ancestor = node;
              break;
          }
          node = node.parentNode;
      }
      return ancestor;
      
  } // end of search_ancestor()


  function search_ancestor_by_attribute( node, name, value, contains_self ) {
      var ancestor = null,
          value_list = Array.isArray( value ) ? value : [ value ];
      
      if ( ! contains_self ) {
          node = node.parentNode;
      }
      
      while ( node && ( node.nodeType == 1 ) ) {
          if ( ( value === undefined ) || ( value === null ) ) {
              if ( node.getAttribute( name ) !== null ) {
                  ancestor = node;
                  break;
              }
          }
          else if ( 0 <= value_list.indexOf( node.getAttribute( name ) ) ) {
              ancestor = node;
              break;
          }
          node = node.parentNode;
      }
      return ancestor;
      
  } // end of search_ancestor_by_attribute()


  function import_node( node, doc ) {
      if ( ! doc ) {
          doc = d;
      }
      if ( doc === d ) {
          return node.cloneNode( true );
      }
      try {
          return doc.importNode( node, true );
      }
      catch ( error ) {
          var source_container = d.createElement( 'div' ),
              target_container = doc.createElement( 'div' );
          
          source_container.appendChild( node );
          target_container.innerHTML = source_container.innerHTML;
          source_container.removeChild( node );
          
          var imported_node = target_container.removeChild( target_container.firstChild );
          
          return imported_node;
      }
  } // end of import_node()


  function set_help_label( element, text ) {
      // plain "[j]next" text, like the original overlay bar
      clear_node( element );
      element.appendChild( element.ownerDocument.createTextNode( text ) );
  } // end of set_help_label()


  function clear_node( node ) {
      while ( node.firstChild ) {
          node.removeChild( node.firstChild );
      }
  } // end of clear_node()


  var escape_html = ( function () {
      var escape_map = {
              '&' : '&amp;'
          ,   '"' : '&quot;'
          ,   '\'' : '&#39;'
          ,   '<' : '&lt;'
          ,   '>' : '&gt;'
          },
          re_escape = /[&"'<>]/g;
      
      function escape_char( char ) {
          if ( ! ( char in escape_map ) ) {
              return char;
          }
          return escape_map[ char ];
      }
      
      function escape_html( html ) {
          return String( html ).replace( re_escape, escape_char );
      }
      
      return escape_html;
  } )(); // end of escape_html()






  function get_element_position( element, win ) {
      if ( ! win ) {
          win = w;
      }
      var rect = element.getBoundingClientRect();
      
      return {
          x : rect.left + win.pageXOffset
      ,   y : rect.top + win.pageYOffset
      };
  } // end of get_element_position()


  function fire_event( target_element, event_kind, doc ) {
      if ( ! doc ) {
          doc = d;
      }
      var cutsom_event = doc.createEvent( 'HTMLEvents' );
      
      cutsom_event.initEvent( event_kind, true, false );
      target_element.dispatchEvent( cutsom_event );
  } // end of fire_event()


  function get_mouse_position( event ) {
      var mouse_position = {
              x : event.pageX
          ,   y : event.pageY
          };
      
      return mouse_position;
  } // end of get_mouse_position()


  var event_functions = object_extender( {
      event_dict : {},
      
      binded_object : null,
      
      
      add_event : function ( target, event_name, event_function, for_storage ) {
          var self = this,
              event_dict = self.event_dict,
              binded_object = self.binded_object;
          
          if ( ! for_storage ) {
              target.addEventListener( event_name, event_function, false );
              return self;
          }
          
          function _event_function() {
              event_function.apply( ( ( binded_object ) ? binded_object : w ), arguments );
          } // end of _event_function()
          
          target.addEventListener( event_name, _event_function, false );
          
          var event_items = event_dict[ event_name ];
          
          if ( ! event_items ) {
              event_items = event_dict[ event_name ] = [];
          }
          
          event_items.push( {
              target : target
          ,   event_function : event_function
          ,   _event_function : _event_function
          } );

          return self;
      }, // end of add_event()
      
      
      remove_event : function ( target, event_name, event_function ) {
          var self = this,
              event_dict = self.event_dict,
              event_items = event_dict[ event_name ],
              is_found = false;
          
          if ( event_items ) {
              event_dict[ event_name ] = event_items.filter( function ( event_item ) {
                  if ( ( event_item.target === target ) && ( ( ! event_function ) || ( event_item.event_function === event_function ) ) ) {
                      target.removeEventListener( event_name, event_item._event_function, false );
                      is_found = true;
                      return false;
                  }
                  return true;
              } );
          }
          
          if ( ! is_found && event_function ) {
              target.removeEventListener( event_name, event_function, false );
          }
          
          return self;
      }, // end of remove_event()
      
      
      bind_object : function ( target_object ) {
          var self = this;
          
          self.binded_object = target_object;
          
          return self;
      }, // end of bind_object()
  } );


  function add_event() {
      return event_functions.bind_object( this ).add_event.apply( event_functions, arguments );
  } // end of add_event()


  function remove_event() {
      return event_functions.bind_object( this ).remove_event.apply( event_functions, arguments );
  } // end of add_event()


  function get_url_info( url ) {
      // [注意] url は https?:// 以外（画像ファイル名など）の場合あり（※その場合はnew URL(url)とするとエラー発生）
      var url_parts = url.split( '?' ),
          query_map = {},
          url_info = { base_url : url_parts[ 0 ], query_map : query_map };
      
      if ( url_parts.length < 2 ) {
          return url_info;
      }
      
      url_parts[ 1 ].split( '&' ).forEach( function ( query_part ) {
          var parts = query_part.split( '=' );
          
          query_map[ parts[ 0 ] ] = ( parts.length < 2 ) ? '' : parts[ 1 ];
      } );
      
      return url_info;
  } // end of get_url_info()


  function normalize_img_url( source_url ) {
      var url_info = get_url_info( source_url ),
          base_url = url_info.base_url,
          format = url_info.query_map.format,
          name = url_info.query_map.name;
      
      if ( ! format ) {
          // Handle URLs like /media/example.jpg?name=orig
          if ( name && base_url.match( /^(.*)\.\w+$/ ) ) {
              if ( [ 'thumb', 'small', 'medium', 'large', 'orig', '900x900' ].indexOf( name ) >= 0 ) {
                  return base_url + ':' + name;
              }
          }
          return source_url;
      }
      
      if ( [ 'thumb', 'small', 'medium', 'large', 'orig', '900x900' ].indexOf( name ) < 0 ) {
          name = '';
      }
      
      if ( base_url.match( /^(.*)\.(\w+)$/ ) ) {
          base_url = RegExp.$1;
          format = RegExp.$2;
      }
      
      return base_url + '.' + format + ( ( name ) ? ':' + name : '' );
  } // end of normalize_img_url()


  function get_img_extension( img_url, extension_list ) {
      img_url = normalize_img_url( img_url );
      
      var extension = '';
      
      extension_list = ( extension_list ) ? extension_list : [ 'png', 'jpg', 'gif', 'webp' ];
      
      if ( img_url.match( new RegExp( '\\.(' + extension_list.join('|') + ')(?=$|[:?&#])' ) ) ) {
          extension = RegExp.$1;
      }
      return extension;
  } // end of get_img_extension()


  function get_img_kind( img_url ) {
      img_url = normalize_img_url( img_url );
      
      var kind = 'medium';
      
      if ( img_url.match( /:(\w*)$/ ) ) {
          kind = RegExp.$1;
      }
      return kind;
  } // end of get_img_kind()


  function get_img_url( img_url, kind, old_format ) {
      img_url = normalize_img_url( img_url );
      var orig_img_url = img_url;
      
      if ( old_format ) {
          if ( ! kind ) {
              kind = '';
          }
          else {
              if ( kind.search( ':' ) != 0 ) {
                  kind = ':' + kind;
              }
          }
          img_url = img_url.replace( /:\w*$/, '' ) + kind;
          //img_url = img_url.replace( /\.webp:orig$/, '.jpg:orig' ); // [2023-08-06] format=webpにはname=origが存在しないため、ひとまずformat=jpgに置換
      }
      else {
          if ( ! kind ) {
              kind = 'orig';
          }
          kind = kind.replace( /:/g, '' );
          if ( ! /:\w*$/.test( img_url ) ) {
              img_url += ':' + kind;
          }
          
          const url_parts = /^(.*)\.([^.\/:?]+):\w*$/.exec( img_url );
          if ( ! url_parts ) {
              return orig_img_url; // no format known (e.g. ".../media/ID?name=small"): leave it alone
          }
          img_url = url_parts[ 1 ] + '?format=' + url_parts[ 2 ] + '&name=' + kind;
          //img_url = img_url.replace( /format=webp&name=orig$/, 'format=jpg&name=orig' ); // [2023-08-06] format=webpにはname=origが存在しないため、ひとまずformat=jpgに置換
      }
      
      return img_url;
  } // end of get_img_url()


  function get_img_url_orig( img_url ) {
      if ( /^https?:\/\/ton\.(twitter|x)\.com\//.test( img_url ) ) {
          // DM の画像は :orig が付かないものが最大
          return get_img_url( img_url );
      }
      return get_img_url( img_url, 'orig' );
  } // end of get_img_url_orig()


  function get_img_filename( img_url ) {
      img_url = normalize_img_url( img_url );
      
      if ( ! img_url.match( /^.+\/([^\/.]+)\.(\w+):(\w+)$/ ) ) {
          return img_url;
      }
      
      var base = RegExp.$1,
          ext = RegExp.$2,
          suffix = RegExp.$3;
      
      if ( OPTIONS.SUPPRESS_FILENAME_SUFFIX ) {
          return base + '.' + ext;
      }
      else {
          return base + '-' + suffix + '.' + ext;
      }
  } // end of get_img_filename()


  function get_tweet_id_from_tweet_url( tweet_url ) {
      if ( tweet_url.match( /^(?:https?:\/\/(?:mobile\.)?(?:twitter|x)\.com)?\/[^\/]+\/status(?:es)?\/(\d+).*$/ ) ) {
          return RegExp.$1;
      }
      return null;
  } // end of get_tweet_id_from_tweet_url()


  // [2026-11] X allows up to 20 photos per post, but the photo grid only renders a few thumbnails ("+N").
  // The helpers below read the complete photo list from the post's data instead of the rendered <img> elements.
  function get_media_id( img_url ) {
      return ( /\/media\/([^.?:\/]+)/.exec( img_url || '' ) || [] )[ 1 ] || img_url;
  } // end of get_media_id()


  function merge_photo_urls( full_urls, dom_urls ) {
      const known_ids = new Set( full_urls.map( get_media_id ) );
      return full_urls.concat( dom_urls.filter( ( dom_url ) => ! known_ids.has( get_media_id( dom_url ) ) ) );
  } // end of merge_photo_urls()


  function extract_photo_urls_from_tweet_object( tweet_object, depth = 0 ) {
      const
          tweet_data = tweet_object && ( tweet_object.legacy || tweet_object ),
          media_list = ( tweet_data && ( ( tweet_data.extended_entities && tweet_data.extended_entities.media ) || ( tweet_data.entities && tweet_data.entities.media ) ) ) || [],
          photo_urls = media_list.filter( ( media ) => media && media.type == 'photo' && media.media_url_https ).map( ( media ) => get_img_url_orig( media.media_url_https ) );
      
      if ( ( photo_urls.length <= 0 ) && ( depth < 2 ) && tweet_data && tweet_data.retweeted_status_result ) {
          return extract_photo_urls_from_tweet_object( tweet_data.retweeted_status_result.result, depth + 1 );
      }
      return photo_urls;
  } // end of extract_photo_urls_from_tweet_object()


  function get_photo_urls_from_react( tweet_element ) {
      try {
          const
              element = tweet_element.wrappedJSObject || tweet_element, // Firefox: page-side properties are only visible through wrappedJSObject
              fiber_key = Object.keys( element ).find( ( key ) => key.startsWith( '__reactFiber$' ) || key.startsWith( '__reactInternalInstance$' ) );
          
          if ( ! fiber_key ) {
              return [];
          }
          for ( let fiber = element[ fiber_key ], depth = 0; fiber && ( depth < 50 ); fiber = fiber.return, depth ++ ) {
              const props = fiber.memoizedProps;
              if ( props && props.tweet && ( typeof props.tweet == 'object' ) ) {
                  return extract_photo_urls_from_tweet_object( props.tweet );
              }
          }
      }
      catch ( error ) {
          log_debug( 'get_photo_urls_from_react():', error );
      }
      return [];
  } // end of get_photo_urls_from_react()


  // [2026-11] x's redesigned web client (is_new_x_client()): a post is an <article> (a quoted post is an <article> inside it),
  // each photo is an inert <img> covered by (or wrapped in) a link to ".../status/ID/photo/N".
  // photo and link are paired through their closest common box that holds just one photo link, so extra wrappers
  // (e.g. the scroller of x's media carousel) don't matter.
  const NEW_X_PHOTO_LINK_SELECTOR = 'a[href*="/status/"][href*="/photo/"]';
  const NEW_X_PHOTO_IMG_SELECTOR = 'img[src*="//pbs.twimg.com/media/"]';


  function get_photo_link_on_new_x_client( img ) {
      const
          article = img.closest( 'article' ),
          wrapping_link = img.closest( NEW_X_PHOTO_LINK_SELECTOR );

      if ( wrapping_link ) {
          return wrapping_link;
      }
      for ( let node = img.parentElement; node && ( node !== article ); node = node.parentElement ) {
          const photo_links = node.querySelectorAll( NEW_X_PHOTO_LINK_SELECTOR );
          if ( 1 < photo_links.length ) {
              return null;
          }
          if ( photo_links.length == 1 ) {
              return photo_links[ 0 ];
          }
      }
      return null;
  } // end of get_photo_link_on_new_x_client()


  function get_img_of_photo_link_on_new_x_client( photo_link ) {
      const
          article = photo_link.closest( 'article' ),
          inner_img = photo_link.querySelector( NEW_X_PHOTO_IMG_SELECTOR );

      if ( inner_img ) {
          return inner_img;
      }
      for ( let node = photo_link.parentElement; node && ( node !== article ); node = node.parentElement ) {
          if ( 1 < node.querySelectorAll( NEW_X_PHOTO_LINK_SELECTOR ).length ) {
              return null;
          }
          const img = node.querySelector( NEW_X_PHOTO_IMG_SELECTOR );
          if ( img ) {
              return img;
          }
      }
      return null;
  } // end of get_img_of_photo_link_on_new_x_client()


  function get_photo_urls_from_new_x_client( img ) {
      // the complete media list of the post (or of the quoted post) is kept by a react component above the photo
      try {
          const
              element = img.wrappedJSObject || img, // Firefox: page-side properties are only visible through wrappedJSObject
              fiber_key = Object.keys( element ).find( ( key ) => key.startsWith( '__reactFiber$' ) );

          if ( ! fiber_key ) {
              return [];
          }
          for ( let fiber = element[ fiber_key ], depth = 0; fiber && ( depth < 60 ); fiber = fiber.return, depth ++ ) {
              const
                  props = fiber.memoizedProps,
                  media_list = props && ( props.mediaItems || ( props.tweet && props.tweet.media_entities2 ) );

              if ( Array.isArray( media_list ) && media_list.some( ( media ) => media && media.media_url_https ) ) {
                  return media_list.filter( ( media ) => media && media.type == 'photo' && media.media_url_https ).map( ( media ) => get_img_url_orig( media.media_url_https ) );
              }
          }
      }
      catch ( error ) {
          log_debug( 'get_photo_urls_from_new_x_client():', error );
      }
      return [];
  } // end of get_photo_urls_from_new_x_client()


  function get_photo_urls_from_relay_store( element, tweet_id ) {
      // [2026-12] x's media grid (a profile's media tab) gives each tile only the post's first photo.
      // the whole post is in x's relay store on the page: the store hangs on a react provider far above the tile,
      // a post is the record btoa( 'Tweet:' + id ), its photos are the records in media_entities2.
      try {
          const
              el = element.wrappedJSObject || element, // Firefox: page-side properties are only visible through wrappedJSObject
              fiber_key = Object.keys( el ).find( ( key ) => key.startsWith( '__reactFiber$' ) );

          if ( ( ! fiber_key ) || ( ! tweet_id ) ) {
              return [];
          }
          for ( let fiber = el[ fiber_key ], depth = 0; fiber && ( depth < 800 ); fiber = fiber.return, depth ++ ) {
              const
                  props = fiber.memoizedProps,
                  environment = props && [ props, props.value, props.environment, props.value && props.value.environment ].find( ( candidate ) => candidate && ( typeof candidate.getStore == 'function' ) );

              if ( environment ) {
                  const
                      source = environment.getStore().getSource(),
                      record = source.get( btoa( 'Tweet:' + tweet_id ) ),
                      refs = ( record && record.media_entities2 && record.media_entities2.__refs ) || [];

                  return refs.map( ( ref ) => source.get( ref ) ).filter( ( media ) => media && media.type == 'photo' && media.media_url_https ).map( ( media ) => get_img_url_orig( media.media_url_https ) );
              }
          }
      }
      catch ( error ) {
          log_debug( 'get_photo_urls_from_relay_store():', error );
      }
      return [];
  } // end of get_photo_urls_from_relay_store()


  function get_tweet_link_on_new_x_client( tweet ) {
      // returns { href } like the timestamp link of the old client
      const
          get_status_url = ( url ) => {
              // an edited post's timestamp links to its edit history (".../status/ID/history")
              const match = /^(\/[^\/]+\/status\/\d+)(?:\/history)?\/?$/.exec( url ? new URL( url, location.href ).pathname : '' );
              return match ? new URL( match[ 1 ], location.href ).href : null;
          },
          // timeline: the post sits in a link-like wrapper
          wrapper_url = get_status_url( tweet.parentElement && tweet.parentElement.getAttribute( 'data-href' ) );

      if ( wrapper_url ) {
          return { href : wrapper_url };
      }

      // timestamp (opened post: the date below the text)
      const own_link = [ ... tweet.querySelectorAll( 'a[href*="/status/"]' ) ].find( ( link ) => {
          return ( link.closest( 'article' ) === tweet ) && ( ! link.closest( 'div[lang]' ) ) && ( link.getAttribute( 'aria-hidden' ) != 'true' ) && get_status_url( link.href );
      } );

      if ( own_link ) {
          return { href : get_status_url( own_link.href ) };
      }

      const photo_link = [ ... tweet.querySelectorAll( NEW_X_PHOTO_LINK_SELECTOR ) ].find( ( link ) => link.closest( 'article' ) === tweet );

      if ( photo_link ) {
          return { href : photo_link.href.replace( /\/photo\/\d+\/?$/, '' ) };
      }
      return null;
  } // end of get_tweet_link_on_new_x_client()


  function get_author_on_new_x_client( tweet ) {
      const
          tweet_link = get_tweet_link_on_new_x_client( tweet ),
          username = tweet_link ? new URL( tweet_link.href ).pathname.split( '/' )[ 1 ] : '',
          fullname_container = [ ... tweet.querySelectorAll( 'a[href] div[dir="auto"]' ) ].find( ( element ) => {
              return ( element.closest( 'article' ) === tweet ) && ( new URL( element.closest( 'a' ).href ).pathname.replace( /\/$/, '' ).toLowerCase() == ( '/' + username ).toLowerCase() );
          } );

      return {
          fullname : ( fullname_container ) ? get_text_from_element( fullname_container ).trim() : '',
          username : username,
      };
  } // end of get_author_on_new_x_client()


  function get_timestamp_ms_from_tweet_id( tweet_id ) {
      if ( isNaN( tweet_id ) ) {
          return null;
      }
      tweet_id = parseInt( tweet_id, 10 );
      
      if ( tweet_id <= 30000000000 ) {
          return null;
      }
      return ( 1288834974657 + ( tweet_id / ( 1 << 22 ) ) );
  } // end of get_timestamp_ms_from_tweet_id()


  function get_timestamp_ms_from_tweet_url( tweet_url ) {
      var tweet_id = get_tweet_id_from_tweet_url( tweet_url );
      
      if ( tweet_id ) {
          return get_timestamp_ms_from_tweet_id( tweet_id );
      }
      return null;
  } // end of get_timestamp_ms_from_tweet_url()


  function get_datetime_string_from_timestamp_ms( timestamp_ms ) {
      if ( ( ! timestamp_ms ) || isNaN( timestamp_ms ) ) {
          return '';
      }
      return ( new Date( parseInt( timestamp_ms, 10 ) ).toLocaleString().replace( /\u200e/g, '' ) ); // MS-Edge では U+200E (LEFT-TO-RIGHT MARK) が含まれてしまう
  } // end of get_datetime_string_from_timestamp_ms()


  // TODO: zip.file() で date オプションを指定した際、ZIP のタイムスタンプがずれてしまう
  // => 暫定対応
  function adjust_date_for_zip( date ) {
      // TODO: なぜかタイムスタンプに1秒前後の誤差が出てしまう
      return new Date( date.getTime() - date.getTimezoneOffset() * 60000 );
  } // end of adjust_date_for_zip()


  function is_tweet_detail_on_react_twitter( tweet ) {
      //return ( tweet.getAttribute( 'data-testid' ) == 'tweetDetail' );
      // ※ [2019.08.07] article[data-testid="tweetDetail"] は無くなり、article[role="article"] に置き換わっている
      //return ! tweet.querySelector( 'a[role="link"][href^="/"][href*="/status/"] time' );
      // ※ TODO: 個別ツイートを判別方法要検討（暫定的に、個別ツイートへのリンク(タイムスタンプ)有無で判定）
      //return !! tweet.querySelector('a[role="link"][href*="/status/"] ~ a[role="link"][href*="/help.twitter.com/"]');
      // [2022.09] 個別ツイートでも 'a[role="link"][href^="/"][href*="/status/"] time' でマッチするようになったため、判定方法変更
      const
          location_tweet_id = get_tweet_id_from_tweet_url( location.href ),
          timestamp_container = tweet.querySelector( 'a[role="link"][href^="/"][href*="/status/"] time' ),
          tweet_link = timestamp_container ? search_ancestor_by_attribute( timestamp_container, 'role', 'link' ) : null,
          tweet_id = get_tweet_id_from_tweet_url( tweet_link?.href ?? '' );
      log_debug( ( location_tweet_id == tweet_id ), `location_tweet_id=${location_tweet_id} vs tweet_id=${tweet_id}` );
      return ( ( location_tweet_id ) && ( tweet_id ) && ( location_tweet_id == tweet_id ) );
      // [2023.08] a[role="link"][href*="/help.twitter.com/"]が存在しなくなっている／自身へのリンクは存在
  } // end of is_tweet_detail_on_react_twitter()


  function get_tweet_link_on_react_twitter( tweet ) {
      if ( is_new_x_client() ) {
          return get_tweet_link_on_new_x_client( tweet );
      }
      var tweet_link,
          timestamp_container = tweet.querySelector( [
              'a[role="link"][href^="/"][href*="/status/"] time:last-of-type',
              'a[role="link"][href^="https://twitter.com/"][href*="/status/"] time:last-of-type',
              'a[role="link"][href^="https://mobile.twitter.com/"][href*="/status/"] time:last-of-type',
          ].join( ',' ) );
      
      if ( timestamp_container ) {
          tweet_link = search_ancestor_by_attribute( timestamp_container, 'role', 'link' );
      }
      return tweet_link;
  } // end of get_tweet_link_on_react_twitter()


  function get_text_from_element( element ) {
      var text = [ ... element.childNodes ].map( node => {
              if ( node.nodeType == Node.TEXT_NODE ) return node.textContent || '';
              if ( node.nodeType != Node.ELEMENT_NODE ) return '';
              if ( node.tagName == 'IMG' ) return node.alt || '';
              return get_text_from_element( node );
          } ).join( '' );
      
      return text;
  } // end of get_text_from_element()




  const
      is_valid_image = ( img_url ) => {
          return new Promise( ( resolve, reject ) => {
              const
                  try_img = new Image();
              try_img.addEventListener( 'load', ( event ) => {
                  resolve( true );
              } );
              try_img.addEventListener( 'error', ( event ) => {
                  resolve( false );
              } );
              try {
                  try_img.src = img_url;
              }
              catch ( error ) {
                  // TODO: Firefox だとうまくいかない場合がある模様
                  // Content Security Policy: ページの設定により次のリソースの読み込みをブロックしました: (try_url) ("img-src https://abs.twimg.com https://ssl.google-analytics.com http://www.google-analytics.com")
                  resolve( false );
              }
          } );
      },
      
      find_valid_img_url = ( () => {
          const
              img_url_replace_map = {},
              extension_list = [ 'jpg', 'png', 'gif', 'webp' ];
          
          return async ( source_img_url ) => {
              if ( ! source_img_url ) {
                  return source_img_url;
              }
              let
                  current_extension = get_img_extension( source_img_url, extension_list );
              if ( ! current_extension ) {
                  return source_img_url;
              }
              if ( current_extension == 'webp' ) {
                  // format=webpにはname=origが存在しないため、ひとまずformat=jpgに置換
                  current_extension = 'jpg';
                  source_img_url = source_img_url.replace( 'format=webp', `format=${current_extension}` );
              }
              const
                  valid_img_url = img_url_replace_map[ source_img_url ];
              if ( valid_img_url ) {
                  return valid_img_url;
              }
              if ( await is_valid_image( source_img_url ) ) {
                  img_url_replace_map[ source_img_url ] = source_img_url;
                  return source_img_url;
              }
              for ( const extension of extension_list ) {
                  if ( extension == current_extension ) {
                      continue;
                  }
                  const
                      try_img_url = source_img_url.replace( `format=${current_extension}`, `format=${extension}` );
                  if ( await is_valid_image( try_img_url ) ) {
                      img_url_replace_map[ source_img_url ] = try_img_url;
                      return try_img_url;
                  }
              }
              return source_img_url;
          };
      } )();


  var DragScroll = {
      is_dragging : false
  ,   element : null
  ,   mouse_x : 0
  ,   mouse_y : 0


  ,   init : function ( element ) {
          var self = this;
          
          self.element = element;
          
          return self;
      
      } // end of init()


  ,   start : function () {
          var self = this,
              element = self.element;
          
          self._add_event( element, 'mousedown', self._drag_start, true );
          self._add_event( element, 'mousemove', self._drag_move, true );
          
          return self;
      } // end of start()


  ,   stop : function () {
          var self = this,
              element = self.element;
          
          self._remove_event( self.element, 'mousemove' );
          self._remove_event( self.element, 'mousedown' );
          
          return self;
      } // end of stop()


  ,   _add_event : function ( target, event_name, event_function ) {
          var self = this;
          
          add_event.apply( self, arguments );
      } // end of _add_event()


  ,   _remove_event : function ( target, event_name, event_function ) {
          var self = this;
          
          remove_event.apply( self, arguments );
      } // end of _remove_event()


  ,   _drag_start : function ( event ) {
          var self = this,
              element = self.element;
          
          if ( self.is_dragging ) {
              return;
          }
          self.is_dragging = true;
          
          var mouse_position = get_mouse_position( event );
          
          self.mouse_x = mouse_position.x;
          self.mouse_y = mouse_position.y;
          
          w.getSelection().removeAllRanges();
      } // end of _drag_start()


  ,   _drag_stop : function ( event ) {
          var self = this,
              element = self.element;
          
          self.is_dragging = false;
          
          w.getSelection().removeAllRanges();
      } // end of _drag_stop()


  ,   _drag_move : function ( event ) {
          var self = this,
              element = self.element;
          
          if ( ! self.is_dragging ) {
              return;
          }
          
          if ( ! event.buttons ) {
              self._drag_stop( event );
              return;
          }
          
          var mouse_position = get_mouse_position( event ),
              dx = mouse_position.x - self.mouse_x,
              dy = mouse_position.y - self.mouse_y;
          
          element.scrollLeft -= dx;
          element.scrollTop -= dy;
          
          self.mouse_x = mouse_position.x;
          self.mouse_y = mouse_position.y;
          
          w.getSelection().removeAllRanges();
      } // end of _drag_move()
  };


  var create_download_link = ( function () {
      var link_template = d.createElement( 'a' ),
          link_style = link_template.style;
      
      link_template.className = 'download-link';
      link_style.display = 'inline-block';
      link_style.fontWeight = 'normal';
      link_style.fontSize = '12px';
      link_style.color = 'gray';
      link_style.background = 'white';
      link_style.textDecoration = 'none';
      link_style.margin = '0 0 0 8px';
      link_style.padding = '4px 8px';
      link_style.border = 'solid 2px';
      link_style.borderRadius = '3px';
      link_style.minWidth = '90px';
      link_style.textAlign = 'center';
      
      function create_download_link( img_url, doc ) {
          if ( ! doc ) {
              doc = d;
          }
          
          var link = import_node( link_template, doc ),
              link_style = link.style,
              link_border_color = '#e1e8ed';
          
          link_style.borderColor = link_border_color;
          
          add_event( link, 'mouseover', function ( event ) {
              link_border_color = link_style.borderColor;
              link_style.borderColor = 'red';
          } );
          
          add_event( link, 'mouseout', function ( event ) {
              link_style.borderColor = link_border_color;
          } );
          
          link.appendChild( doc.createTextNode( OPTIONS.DOWNLOAD_HELPER_BUTTON_TEXT ) );
          
          if ( img_url ) {
              var filename = get_img_filename( img_url );
              
              link.href = img_url;
              link.download = filename;
          }
          return link;
      }
      
      return create_download_link;
  } )(); // end of create_download_link()


  function can_copy_image() {
      return !! ( navigator.clipboard && navigator.clipboard.write && ( typeof ClipboardItem == 'function' ) );
  } // end of can_copy_image()


  function copy_image_to_clipboard( img_url_or_promise ) {
      // the clipboard only takes png: fetch the photo (cors-free via GM_xmlhttpRequest) and re-encode it.
      // the promise goes into ClipboardItem so write() still runs inside the key event (user activation);
      // the url may itself be a promise, for a photo the viewer has not settled on yet.
      function fetch_blob( img_url ) {
          if ( ! img_url ) {
              return Promise.reject( new Error( 'no image' ) );
          }
          return new Promise( ( resolve, reject ) => {
              if ( typeof GM_xmlhttpRequest != 'function' ) {
                  fetch( img_url ).then( ( response ) => response.ok ? response.blob() : Promise.reject( new Error( 'http ' + response.status ) ) ).then( resolve, reject );
                  return;
              }
              GM_xmlhttpRequest( {
                  method : 'GET'
              ,   url : img_url
              ,   responseType : 'blob'
              ,   onload : ( response ) => ( ( 200 <= response.status ) && ( response.status < 300 ) && response.response ) ? resolve( response.response ) : reject( new Error( 'http ' + response.status ) )
              ,   onerror : () => reject( new Error( 'network error' ) )
              } );
          } );
      } // end of fetch_blob()

      function to_png( blob ) {
          if ( blob.type == 'image/png' ) {
              return blob;
          }
          return createImageBitmap( blob ).then( ( bitmap ) => {
              var canvas = d.createElement( 'canvas' );

              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
              canvas.getContext( '2d' ).drawImage( bitmap, 0, 0 );
              bitmap.close();

              return new Promise( ( resolve, reject ) => canvas.toBlob( ( png ) => png ? resolve( png ) : reject( new Error( 'png encode failed' ) ), 'image/png' ) );
          } );
      } // end of to_png()

      if ( ( ! img_url_or_promise ) || ( ! can_copy_image() ) ) {
          return Promise.reject( new Error( 'clipboard not available' ) );
      }
      return navigator.clipboard.write( [ new ClipboardItem( { 'image/png' : Promise.resolve( img_url_or_promise ).then( fetch_blob ).then( to_png ) } ) ] );
  } // end of copy_image_to_clipboard()


  function alert_failed_downloads( img_urls ) {
      if ( img_urls.length ) {
          alert( 'Download failure:\n' + img_urls.join( '\n' ) );
      }
  } // end of alert_failed_downloads()


  function save_blob( filename, blob ) {
      function _save() {
          var blob_url = URL.createObjectURL( blob ),
              download_button = d.createElement( 'a' );
          
          download_button.href = blob_url;
          download_button.download = filename;
          
          download_button.addEventListener( 'click', ( event ) => {
              event.stopPropagation(); // イベントハンドラ無効化
          } );
          
          d.documentElement.appendChild( download_button );
          
          download_button.click();
          // TODO: src を画像のURL(https://pbs.twimg.com/media/*)としたIFRAME 内では、なぜかダウンロードではなく、ページ遷移されてしまい、
          //   その上で、CSPエラーとなってしまう(Chrome 65.0.3325.162)
          //   Refused to frame '' because it violates the following Content Security Policy directive: "frame-src 'self' https://staticxx.facebook.com https://twitter.com https://*.twimg.com 
          //     https://5415703.fls.doubleclick.net https://player.vimeo.com https://pay.twitter.com https://www.facebook.com https://ton.twitter.com https://syndication.twitter.com 
          //     https://vine.co twitter: https://www.youtube.com https://platform.twitter.com https://upload.twitter.com https://s-static.ak.facebook.com https://4337974.fls.doubleclick.net 
          //     https://8122179.fls.doubleclick.net https://donate.twitter.com".
          
          download_button.parentNode.removeChild( download_button );
          setTimeout( () => URL.revokeObjectURL( blob_url ), 60 * 1000 ); // free the file's memory once the download has started
      } // end of _save()
      
      if ( typeof saveAs == 'function' ) {
          try {
              //window.saveAs( blob, filename ); // Firefoxでは saveAs は window 下に存在しない
              saveAs( blob, filename );
          }
          catch ( error ) {
              //log_error( error );
              _save();
          }
      }
      else {
          _save();
      }
  } // end of save_blob()


  function save_base64( filename, base64, mimetype ) {
      mimetype = ( mimetype ) ? mimetype : 'application/octet-stream';
      
      var data_url = 'data:' + mimetype + ';base64,' + base64,
          download_button = d.createElement( 'a' );
      
      download_button.href = data_url;
      download_button.download = filename;
      
      download_button.addEventListener( 'click', ( event ) => {
          event.stopPropagation(); // イベントハンドラ無効化
      } );
      
      d.documentElement.appendChild( download_button );
      
      download_button.click();
      
      download_button.parentNode.removeChild( download_button );
  } // end of save_base64()


  function get_filename_prefix( tweet_url ) {
      return tweet_url.replace( /^https?:\/\/(?:mobile\.)?(?:twitter|x)\.com\/([^\/]+)\/status(?:es)?\/(\d+).*$/, '$1-$2' );
  } // end of get_filename_prefix()


  function download_zip( tweet_info_json ) {
      var tweet_info,
          tweet_url,
          title,
          fullname,
          username,
          timestamp_ms,
          img_urls;
      
      try {
          tweet_info = JSON.parse( tweet_info_json );
          tweet_url = tweet_info.url;
          title = ( tweet_info.title ) ? tweet_info.title : '';
          fullname = tweet_info.fullname.trim();
          username = tweet_info.username.trim();
          timestamp_ms = tweet_info.timestamp_ms;
          img_urls = tweet_info.img_urls;
          
          tweet_url = /^http/.test( tweet_url ) ? tweet_url : 'https://twitter.com' + tweet_url;
          
          if ( ( ! tweet_url ) || ( ! img_urls ) || ( img_urls.length <= 0 ) ) {
              return false;
          }
      }
      catch ( error ) {
          return false;
      }
      
      var zip = new JSZip(),
          filename_prefix = get_filename_prefix(tweet_url);
      
      timestamp_ms = ( timestamp_ms ) ? timestamp_ms : get_timestamp_ms_from_tweet_url( tweet_url );
      
      var date = new Date( parseInt( timestamp_ms, 10 ) ),
          zipdate = adjust_date_for_zip( date ),
          datetime_string = get_datetime_string_from_timestamp_ms( timestamp_ms ),
          img_info_dict = {};
      
      if ( filename_prefix == tweet_url ) {
          return false;
      }
      
      zip.file( filename_prefix + '.url', '[InternetShortcut]\nURL=' + tweet_url + '\n', {
          date : zipdate
      } );
      
      var tweet_id = get_tweet_id_from_tweet_url( tweet_url ),
          callback = ( result, is_error ) => {
              if ( ! is_error ) {
                  try {
                      fullname = result.user.name;
                      username = result.user.screen_name;
                      title = result.full_text || result.text;
                      datetime_string = get_datetime_string_from_timestamp_ms( new Date( result.created_at ).getTime() );
                  }
                  catch ( error ) {
                      log_error( 'download_zip() callback() error:', error );
                  }
              }
              
              if ( fullname && username ) {
                  var media_list = ( result?.media_list || [] ).filter( ( media_info ) => ( media_info.type == 'photo' ) );
                  var media_text = ( media_list.length < 1 ) ? img_urls.join( '\n' ) : media_list.map( ( media_info ) => {
                          const
                              text_list = [ media_info.media_url_https ],
                              media_alt_text = media_info.ext_alt_text;
                          if ( media_alt_text ) {
                              text_list.push( `[Alt]\n${media_alt_text}\n` );
                          }
                          return text_list.join( '\n' );
                      } ).join( '\n' ),
                      tweet_info_text = [
                          tweet_url,
                          `${fullname}\n@${username}\n${datetime_string}`,
                          title + ( result?.quoted_tweet_url ? `\n\n${result.quoted_tweet_url}` : '' ),
                          media_text,
                      ].join( `\n${'-'.repeat(80)}\n` ) + '\n';
                  
                  zip.file( filename_prefix + '.txt', tweet_info_text, {
                      date : zipdate
                  } );
              }
              
              function add_img_info( img_url, arrayBuffer ) {
                  var img_info = {
                          filename : get_img_filename( img_url )
                      ,   arrayBuffer : ( arrayBuffer ) ? arrayBuffer : ''
                      };
                  
                  img_info_dict[ img_url ] = img_info;
                  
                  if ( Object.keys( img_info_dict ).length < zip_img_urls.length ) {
                      return;
                  }
                  
                  zip_img_urls.forEach( function ( img_url, index ) {
                      var img_info = img_info_dict[ img_url ],
                          img_extension = get_img_extension( img_info.filename ),
                          img_filename = filename_prefix + '-img' + ( index + 1 ) + '.' + img_extension;
                      
                      if ( ( ! img_extension ) || ( ! img_info.arrayBuffer ) ) {
                          return; // failed download: leave it out instead of saving an empty or error file
                      }
                      zip.file( img_filename, img_info.arrayBuffer, {
                          date : zipdate
                      } );
                  } );
                  
                  var zip_content_type = ( is_firefox() ) ? 'base64' : 'blob';
                      // ※ JSZip 自体は 'base64' 等もサポートしている [generateAsync(options[, onUpdate])](https://stuk.github.io/jszip/documentation/api_jszip/generate_async.html)
                      // ※ 'base64' の場合、'data:application/zip;base64,' + zip_content でデータ URL を作成できるが、これでダウンロードすると、 Chrome ではセキュリティの警告が出て削除されてしまう
                      
                      // TODO: ZIP を保存しようとすると、Firefox でセキュリティ警告が出る場合がある（「このファイルを開くのは危険です」(This file is not commonly downloaded.)）
                      // → Firefox のみ、Blob URL ではなく、Data URL(Base64) で様子見
                  
                  zip.generateAsync( { type : zip_content_type } ).then( function ( zip_content ) {
                      var zip_filename = filename_prefix + '.zip';
                      
                      if ( zip_content_type == 'base64' ) {
                          save_base64( zip_filename, zip_content );
                      }
                      else {
                          save_blob( zip_filename, zip_content );
                      }
                      alert_failed_downloads( zip_img_urls.filter( ( img_url ) => ! img_info_dict[ img_url ].arrayBuffer ) );
                      
                      if ( w.opener && ( w === top ) && ( /^https?:\/\/pbs\.twimg\.com\/media\//.test( w.location.href ) ) ) {
                          // ダウンロード用に開かれた window を閉じる
                          setTimeout( function () {
                              w.close();
                          }, 1000 );
                      }
                  } ).catch( ( error ) => {
                      log_error( 'add_img_info() zip.generateAsync()', error );
                  } );
              } // end of add_img_info()
              
              
              var zip_img_urls = img_urls.filter( ( img_url, index ) => is_media_url( img_url ) && ( img_url != get_img_filename( img_url ) ) && ( img_urls.indexOf( img_url ) == index ) );
              
              zip_img_urls.forEach( function ( img_url ) {
                  if ( typeof GM_xmlhttpRequest == 'function' ) { // userscript: GM_xmlhttpRequest works around cors on every browser
                      GM_xmlhttpRequest( {
                          method : 'GET'
                      ,   url : img_url
                      ,   responseType : 'arraybuffer'
                      ,   onload : function ( response ) {
                              if ( ( response.status < 200 ) || ( 300 <= response.status ) ) {
                                  log_error( response.status, response.statusText, img_url );
                                  add_img_info( img_url );
                                  return;
                              }
                              add_img_info( img_url, response.response );
                          }
                      ,   onerror : function ( response ) {
                              log_error( response.status, response.statusText );
                              add_img_info( img_url );
                          }
                      } );
                  }
                  else {
                      var xhr = new XMLHttpRequest();
                      
                      xhr.open( 'GET', img_url, true );
                      xhr.responseType = 'arraybuffer';
                      xhr.onload = function () {
                          if ( xhr.readyState != 4 ) {
                              return;
                          }
                          if ( xhr.status != 200 ) {
                              log_error( xhr.status, xhr.statusText );
                              add_img_info( img_url );
                              return;
                          }
                          add_img_info( img_url, xhr.response );
                      };
                      xhr.onerror = function () {
                          log_error( xhr.status, xhr.statusText );
                          add_img_info( img_url );
                      };
                      xhr.send();
                  }
              } );
              
          };
      
      callback( {}, true ); // no api for post details: the .txt uses what the page shows
      return true;
  } // end of download_zip()


  function initialize_download_helper() {
      if ( ! is_media_url() ) {
          return false;
      }
      
      if ( ! OPTIONS.DOWNLOAD_HELPER_SCRIPT_IS_VALID ) {
          return true;
      }
      
      var img_url = w.location.href,
          img_referrer = d.referrer;
      
      if ( d.querySelector( 'form.search-404' ) ) {
          var current_extension = get_img_extension( img_url );
          
          if ( ! current_extension ) {
              return;
          }
          
          
          ( async () => {
              const
                  valid_img_url = await find_valid_img_url( img_url );
              
              if ( valid_img_url != img_url ) {
                  w.location.replace( valid_img_url );
              }
          } )();
          return;
      }
      
      // ※ 以下、通常の window(top) として開いた場合、もしくは本スクリプトにより window.open() で開いた場合
      
      if ( ( ! img_referrer ) || ( get_img_url( img_url ) !== get_img_url( img_referrer ) ) ) {
          // 画像単体で開いた場合、もしくは画像以外のページからの遷移時→デフォルトで原寸画像(:orig)を開く
          let
              orig_url = get_img_url( img_url, 'orig' );
          
          if ( img_url != orig_url ) {
              const
                  current_extension = get_img_extension( img_url );
              
              if ( ! current_extension ) {
                  return;
              }
              ( async () => {
                  const
                      valid_img_url = await find_valid_img_url( orig_url );
                  w.location.replace( valid_img_url );
              } )();
              return;
          }
      }
      
      var link = create_download_link( img_url ),
          link_container = d.createElement( 'div' ),
          link_container_style = link_container.style,
          kind_list = [ 'thumb', 'small', '900x900', 'medium', 'large', 'orig' ],
          current_kind = get_img_kind( img_url ),
          fadeout = true,
          initial_fadeout_limit_msec = 1500,
          default_fadeout_limit_msec = 500,
          fadeout_unit_msec = 100,
          timerid = null,
          fadeout_later_timerid = null;
          
      
      link_container_style.position = 'fixed';
      link_container_style.top = 0;
      link_container_style.left = 0;
      link_container_style.zIndex = 10000;
      link_container_style.width = '100%';
      //link_container_style.margin = '2px 0 1px 0';
      link_container_style.margin = '0 0 0 0';
      link_container_style.fontFamily = FONT_FAMILY;
      link_container_style.padding = '2px 4px';
      link_container_style.opacity = '1.0';
      link_container_style.background = 'lightyellow';
      link_container_style.border = 'solid 1px silver';
      
      link.style.marginRight = '6px';
      link_container.appendChild( link );
      
      add_event( d.body, 'keydown', function ( event ) {
          var key_code = event.keyCode;
          
          if ( event.ctrlKey || event.altKey || event.shiftKey ) {
              return false;
          }
          
          switch ( key_code ) {
              case 68 : // [d]
                  link.click(); // ダウンロード開始
                  break;
              case 67 : // [c]
                  var page_img = d.querySelector( 'img' );

                  copy_image_to_clipboard( page_img && page_img.src ).catch( ( error ) => log_error( 'copy image', error ) );
                  break;
          }
      } );
      
      kind_list.forEach( function ( kind ) {
          var kind_link = d.createElement( 'a' ),
              kind_link_style = kind_link.style;
          
          if ( kind == current_kind ) {
              kind_link_style.color = 'olive';
          }
          else {
              kind_link.href = get_img_url( img_url, kind );
          }
          kind_link_style.fontSize = '14px';
          kind_link_style.fontWeight = 'bolder';
          kind_link_style.background = 'white';
          kind_link_style.margin = '0 2px';
          kind_link_style.padding = '2px 4px';
          kind_link.appendChild( d.createTextNode( kind ) );
          
          link_container.appendChild( kind_link );
      } );
      
      
      function clear_fadeout_later_timer() {
          if ( ! fadeout_later_timerid ) {
              return;
          }
          
          clearTimeout( fadeout_later_timerid );
          fadeout_later_timerid = null;
      } // end of clear_fadeout_later_timer()
      
      
      function start_fadeout( fadeout_limit_msec ) {
          function clear_timer() {
              if ( ! timerid ) {
                  return;
              }
              
              clearInterval( timerid );
              timerid = null;
          } // end of clear_timer()
          
          
          if ( ! fadeout_limit_msec ) {
              fadeout_limit_msec = default_fadeout_limit_msec;
          }
          
          clear_timer();
          fadeout = true;
          link_container_style.opacity = '1.0';
          
          var current_msec = fadeout_limit_msec;
          
          timerid = setInterval( function () {
              if ( ! fadeout ) {
                  clear_timer();
                  return;
              }
              current_msec -= fadeout_unit_msec;
              
              if ( current_msec <= 0 ) {
                  clear_timer();
                  link_container_style.opacity = '0.0';
                  fadeout = false;
                  return;
              }
              
              if ( current_msec < default_fadeout_limit_msec ) {
                  link_container_style.opacity = current_msec / default_fadeout_limit_msec;
              }
          }, fadeout_unit_msec );
          
      } // end of start_fadeout()
      
      add_event( link_container, 'mouseover', function ( event ) {
          event.stopPropagation();
          clear_fadeout_later_timer();
          fadeout = false;
          link_container_style.opacity = '1.0';
      } );
      
      add_event( link_container, 'mousemove', function ( event ) {
          event.stopPropagation();
          clear_fadeout_later_timer();
          fadeout = false;
          link_container_style.opacity = '1.0';
      } );
      
      add_event( link_container, 'mouseout', function ( event ) {
          clear_fadeout_later_timer();
          fadeout_later_timerid = setTimeout( function() {
              start_fadeout();
          }, 300 );
      } );
      
      start_fadeout( initial_fadeout_limit_msec );
      
      d.body.insertBefore( link_container, d.body.firstChild );
      
      return true;
  } // end of initialize_download_helper()


  function initialize( user_options ) {
      if ( user_options ) {
          Object.keys( user_options ).forEach( function ( name ) {
              if ( user_options[ name ] === null ) {
                  return;
              }
              OPTIONS[ name ] = user_options[ name ];
          } );
      }
      
      if ( ! OPTIONS.OPERATION ) {
          return;
      }
      
      if ( typeof JSZip != 'function' ) {
          OPTIONS.DOWNLOAD_ZIP_IS_VALID = false;
      }
      
      if ( initialize_download_helper() !== false ) {
          return;
      }
      
      if ( w !== parent ) {
          return;
      }
      
      function is_valid_url( url ) {
          if ( ! url ) {
              url = w.location.href;
          }
          
          if ( url.match( /\/([^/]+)\/status(?:es)?\/(\d+)/ ) ) {
              // 個別ページ
              if ( ! OPTIONS.SHOW_IN_DETAIL_PAGE ) {
                  return false;
              }
          }
          else {
              // タイムライン
              if ( ! OPTIONS.SHOW_IN_TIMELINE ) {
                  return false;
              }
          }
          return true;
      } // end of is_valid_url()
      
      
      var add_open_button = ( function () {
          var button_container_classname = SCRIPT_NAME + 'Button',
              opened_name_map = {},
              top_offset = 26, // overlay header height
              
              MouseClick = {
                  move_count : 0
              ,   fullscreen_container_width_scrollbar : null
              ,   element : null
              ,   start_mouse_position : { x : 0, y : 0 }
              
              
              ,   init : function ( element, fullscreen_container_width_scrollbar ) {
                      var self = this;
                      
                      self.element = element;
                      self.fullscreen_container_width_scrollbar = fullscreen_container_width_scrollbar;
                      
                      return self;
                  } // end of init()
              
              
              ,   start : function ( click_function ) {
                      var self = this,
                          element = self.element;
                      
                      self.click_function = click_function;
                      
                      self._add_event( element, 'click', self._click, true );
                      self._add_event( element, 'mousedown', self._mousedown, true );
                      self._add_event( element, 'mousemove', self._mousemove, true );
                      self._add_event( element, 'mouseup', self._mouseup, true );
                      self._add_event( element, 'MouseClick', self._do_click_function, true );
                      
                      return self;
                  } // end of start()
              
              
              ,   stop : function () {
                      var self = this,
                          element = self.element;
                      
                      self._remove_event( element, 'MouseClick' );
                      self._remove_event( element, 'mouseup' );
                      self._remove_event( element, 'mousemove' );
                      self._remove_event( element, 'mousedown' );
                      self._remove_event( element, 'click' );
                      
                      return self;
                  } // end of start()
              
              
              ,   _add_event : function ( target, event_name, event_function ) {
                      var self = this;
                      
                      add_event.apply( self, arguments );
                  } // end of _add_event()
              
              
              ,   _remove_event : function ( target, event_name, event_function ) {
                      var self = this;
                      
                      remove_event.apply( self, arguments );
                  } // end of _remove_event()
              
              
              ,   _mouse_is_on_scrollbar : function ( event ) {
                      var self = this,
                          fullscreen_container_width_scrollbar = self.fullscreen_container_width_scrollbar;
                      
                      if ( ! fullscreen_container_width_scrollbar ) {
                          return false;
                      }
                      
                      var mouse_x = event.clientX,
                          mouse_y = event.clientY,
                          max_x = fullscreen_container_width_scrollbar.clientWidth,
                          max_y = fullscreen_container_width_scrollbar.clientHeight;
                      
                      if ( ( mouse_x < 0 || max_x <= mouse_x ) || ( mouse_y < 0 || max_y <= mouse_y ) ) {
                          return true;
                      }
                      
                      return false;
                  } // end of _mouse_is_on_scrollbar()
              
              
              ,   _do_click_function : function ( event ) {
                      var self = this;
                      
                      if ( typeof self.click_function == 'function' ) {
                          self.click_function.apply( self, arguments );
                      }
                  }
              
              ,   _click : function ( event ) {
                      var self = this;
                      
                      // デフォルトのクリックイベントは無効化
                      event.stopPropagation();
                      event.preventDefault();
                  }
              
              
              ,   _mousedown : function ( event ) {
                      var self = this;
                      
                      self.move_count = 0;
                      self.start_mouse_position = get_mouse_position( event );
                  } // end of _mousedown()
              
              
              ,   _mousemove : function ( event ) {
                      var self = this;
                      
                      self.move_count ++;
                  } // end of _mousemove()
              
              
              ,   _mouseup : function ( event ) {
                      var self = this,
                          start_mouse_position = self.start_mouse_position;
                      
                      if ( event.button != 0 ) {
                          // メインボタン以外
                          return false;
                      }
                      
                      if ( self._mouse_is_on_scrollbar( event ) ) {
                          return false;
                      }
                      
                      var stop_mouse_position = get_mouse_position( event );
                      
                      if ( 10 < Math.max( Math.abs( stop_mouse_position.x - start_mouse_position.x ), Math.abs( stop_mouse_position.y - start_mouse_position.y ) ) ) {
                          return false;
                      }
                      
                      self._do_click_function.apply( self, arguments );
                  } // end of _mouseup()
              },
              
              header_template = ( function () {
                  var header_template = d.createElement( 'h1' ),
                      header_style = header_template.style;
                  
                  header_style.fontSize = '16px';
                  header_style.margin = '0 0 8px';
                  header_style.padding = '6px 8px 2px';
                  //header_style.height = '16px';
                  header_style.fontFamily = FONT_FAMILY;
                  header_style.lineHeight = '0.8';
                  
                  return header_template;
              } )(),
              
              button_container_template = ( function () {
                  var button_container_template = d.createElement( 'div' ),
                      button = d.createElement( 'button' ),
                      button_container_style = button_container_template.style,
                      button_style = button.style,
                      alt_text = ( is_mac() ) ? '[option]' : '[alt]',
                      button_title;
                  
                  var help_map = {
                      'display_all' : OPTIONS.BUTTON_HELP_DISPLAY_ALL_IN_ONE_PAGE,
                      'display_one' : OPTIONS.BUTTON_HELP_DISPLAY_ONE_PER_PAGE,
                      'download_all': OPTIONS.BUTTON_HELP_DOWNLOAD_IMAGES,
                      'download_one': OPTIONS.BUTTON_HELP_DOWNLOAD_ONE_IMAGE,
                      'download_zip': OPTIONS.BUTTON_HELP_DOWNLOAD_IMAGES_ZIP,
                      'do_nothing'  : OPTIONS.BUTTON_HELP_DO_NOTHING
                  };

                  button_title = escape_html( 
                      '[click]: ' + help_map[ OPTIONS.DEFAULT_ACTION_ON_CLICK_EVENT ] + 
                      ' / ' + alt_text + '+[click]: ' + help_map[ OPTIONS.DEFAULT_ACTION_ON_ALT_CLICK_EVENT ] +
                      ' / [shift]+[click]: ' + help_map[ OPTIONS.DEFAULT_ACTION_ON_SHIFT_CLICK_EVENT ]
                  );
                  
                  button_container_template.setAttribute( 'data-original-title', button_title );
                  
                  button.className = 'btn';
                  if ( is_react_twitter() ) {
                      // X-style action: icon + optional label (empty label = icon only)
                      var ns = 'http://www.w3.org/2000/svg',
                          icon = d.createElementNS( ns, 'svg' ),
                          icon_path = d.createElementNS( ns, 'path' ),
                          label_text = String( OPTIONS.BUTTON_TEXT || '' ).trim(); // empty = icon only
                      
                      icon.setAttribute( 'viewBox', '0 0 24 24' );
                      icon.setAttribute( 'aria-hidden', 'true' );
                      icon.setAttribute( 'class', SCRIPT_NAME + '-icon' );
                      icon_path.setAttribute( 'd', 'M3 3h7v2H6.41l4.3 4.29-1.42 1.42L5 6.41V10H3V3zm18 0v7h-2V6.41l-4.29 4.3-1.42-1.42L17.59 5H14V3h7zM3 21v-7h2v3.59l4.29-4.3 1.42 1.42L6.41 19H10v2H3zm18 0h-7v-2h3.59l-4.3-4.29 1.42-1.42L19 17.59V14h2v7z' );
                      icon.appendChild( icon_path );
                      button.appendChild( icon );
                      button.setAttribute( 'aria-label', OPTIONS.BUTTON_TEXT || 'Original' );
                      
                      if ( label_text ) {
                          var label = d.createElement( 'span' );
                          label.className = SCRIPT_NAME + '-label';
                          label.textContent = label_text;
                          button.appendChild( label );
                      }
                  }
                  else {
                      button.textContent = escape_html( OPTIONS.BUTTON_TEXT || 'Original' );
                  }
                  button_container_template.className = 'ProfileTweet-action ' + button_container_classname + ' js-tooltip';
                  button_container_template.appendChild( button );
                  
                  button_style.position = 'relative';
                  
                  const
                      loading_container = d.createElement( 'div' ),
                      loading_container_style = loading_container.style,
                      svg_doc = new DOMParser().parseFromString( LOADING_SVG, 'application/xml' );
                  
                  loading_container.classList.add( 'loading' );
                  
                  loading_container_style.display = 'none';
                  loading_container_style.position = 'absolute';
                  loading_container_style.top = '0';
                  loading_container_style.right = '0';
                  loading_container_style.width = '24px';
                  loading_container_style.color = 'rgb(29, 155, 240)';
                  
                  loading_container.appendChild(
                      loading_container.ownerDocument.importNode( svg_doc.documentElement, true )
                  );
                  
                  button.appendChild( loading_container );
                  
                  return button_container_template;
              } )(),
              
              link_template = ( function () {
                  var link_template = d.createElement( 'a' ),
                      link_style = link_template.style;
                  
                  link_template.target = '_blank';
                  link_style.textDecoration = 'none';
                  link_style.color = '#66757f';
                  
                  return link_template;
              } )(),
              
              img_template = ( function () {
                  var img_template = d.createElement( 'img' ),
                      img_style = img_template.style;
                  
                  img_style.maxWidth = '100%';
                  img_style.height = 'auto';
                  img_style.background = 'white';
                  img_style.display = 'inline';
                  
                  return img_template;
              } )(),
              
              img_link_container_template = ( function () {
                  var img_link_container_template = d.createElement( 'div' ),
                      img_link_container_style = img_link_container_template.style;
                  
                  img_link_container_template.className = 'image-link-container';
                  img_link_container_style.clear = 'both';
                  img_link_container_style.margin = '0 auto 8px auto';
                  img_link_container_style.padding = '0 0 4px 0';
                  img_link_container_style.textAlign = 'center';
                  img_link_container_style.position = 'relative';
                  
                  return img_link_container_template;
              } )(),
              
              help_item_template = ( function () {
                  var help_item_template = d.createElement( 'span' ),
                      help_item_template_style = help_item_template.style;
                  
                  help_item_template.className = 'help-item';
                  help_item_template_style.marginRight = '4px';
                  help_item_template_style.fontSize = '14px';
                  help_item_template_style.fontWeight = 'normal';
                  help_item_template_style.pointerEvents = 'auto';
                  help_item_template_style.cursor = 'pointer';
                  //help_item_template_style.color = 'black';
                  
                  return help_item_template;
              } )(),
              
              download_link_container_template = ( function () {
                  var download_link_container_template = d.createElement( 'div' ),
                      download_link_container_style = download_link_container_template.style;
                  
                  download_link_container_template.className = 'download-link-container';
                  download_link_container_style.margin = '0 0 1px 0';
                  download_link_container_style.padding = '0 0 0 0';
                  
                  if ( OPTIONS.HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY ) {
                      download_link_container_style.opacity = '1.0';
                      download_link_container_style.transition = 'opacity .5s ease-in-out';
                      download_link_container_style.position = 'absolute';
                      download_link_container_style.top = '0';
                      download_link_container_style.left = '0';
                      download_link_container_style.background = 'rgba( 0, 0, 0, 0.5 )';
                      download_link_container_style.width = '100%';
                      //download_link_container_style.height = '50%';
                      download_link_container_style.minHeight = '50px';
                  }
                  
                  return download_link_container_template;
              } )(),
              
              image_overlay = ( function () {
                  var //top_offset = 26,
                      image_overlay_image_container = ( function () {
                          var image_overlay_image_container = d.createElement( 'div' ),
                              image_overlay_image_container_style = image_overlay_image_container.style;
                          
                          image_overlay_image_container.className = SCRIPT_NAME + '_image_overlay_image_container';
                          image_overlay_image_container_style.width = '100%';
                          image_overlay_image_container_style.height = 'auto';
                          
                          return image_overlay_image_container;
                      } )(),
                      
                      image_overlay_container = ( function () {
                          var image_overlay_container = d.createElement( 'div' ),
                              image_overlay_container_style = image_overlay_container.style,
                              timerid_list = [];
                          
                          image_overlay_container.id = SCRIPT_NAME + '_image_overlay_container';
                          image_overlay_container_style.display = 'none';
                          image_overlay_container_style.position = 'fixed';
                          image_overlay_container_style.top = 0;
                          image_overlay_container_style.bottom = 0;
                          image_overlay_container_style.left = 0;
                          image_overlay_container_style.right = 0;
                          image_overlay_container_style.overflow = 'auto';
                          image_overlay_container_style.zIndex = 10000;
                          image_overlay_container_style.padding = top_offset + 'px 0 0 0';
                          image_overlay_container_style.background = 'rgba( 0, 0, 0, 0.8 )';
                          image_overlay_container_style.fontFamily = FONT_FAMILY; // download buttons on the photos
                          
                          image_overlay_container.appendChild( image_overlay_image_container );
                          
                          
                          function clear_timerid_list() {
                              while ( 0 < timerid_list.length ) {
                                  var timerid = timerid_list.pop();
                                  clearTimeout( timerid );
                              }
                          } // end of clear_timerid_list()
                          
                          
                          function remove_timerid( timerid ) {
                              var index = timerid_list.indexOf( timerid );
                              if ( 0 <= index ) {
                                  timerid_list.splice( index, 1 );
                              }
                          } // end of remove_timerid()
                          
                          
                          function lock_mouseover( wait_offset ) {
                              if ( ! wait_offset ) {
                                  wait_offset = 0;
                              }
                              var timerid = setTimeout( function() {
                                  remove_timerid( timerid );
                              }, wait_offset + 500 );
                              
                              timerid_list.push( timerid );
                          } // end of lock_mouseover()
                          
                          
                          function mouseover_is_locked() {
                              return ( 0 < timerid_list.length );
                          } // end of mouseover_is_locked()
                          
                          
                          function set_image_container_to_current( target_container, options ) {
                              if ( ! target_container ) {
                                  return;
                              }
                              
                              if ( ! options ) {
                                  options = {};
                              }
                              
                              var scroll_to = options.scroll_to,
                                  smooth_scroll = options.smooth_scroll;
                              
                              if ( ! target_container.classList.contains( 'current' ) ) {
                                  var current_container = image_overlay_container.querySelector( '.image-link-container.current' ),
                                      download_link;
                                  
                                  if ( current_container ) {
                                      download_link = current_container.querySelector( '.download-link' );
                                      
                                      if ( download_link ) {
                                          download_link.style.border = 'solid 2px #e1e8ed';
                                          download_link.style.background = 'white';
                                      }
                                      current_container.style.background = 'transparent';
                                      current_container.classList.remove( 'current' );
                                  }
                                  
                                  target_container.classList.add( 'current' );
                                  target_container.style.background = 'rgba( 128, 128, 128, 0.1 )';
                                  
                                  download_link = target_container.querySelector( '.download-link' );
                                  
                                  if ( download_link ) {
                                      download_link.style.border = 'solid 2px silver';
                                      download_link.style.background = 'lightyellow';
                                  }
                                  
                                  update_overlay_status( target_container );
                              }
                              
                              if ( is_carousel_view() ) {
                                  if ( scroll_to ) {
                                      carousel_show( target_container, smooth_scroll );
                                  }
                                  return;
                              }
                              
                              if ( ! scroll_to ) {
                                  return;
                              }
                              
                              if ( smooth_scroll ) {
                                  var target_container_top = target_container.getBoundingClientRect().top - top_offset,
                                      scroll_height = Math.abs( target_container_top ),
                                      scroll_direction = ( target_container_top < 0 ) ? -1 : 1;
                                  
                                  image_overlay_container_smooth_scroll( {
                                      scroll_height : scroll_height
                                  ,   step : scroll_direction * OPTIONS.SMOOTH_SCROLL_STEP
                                  ,   lock_after_scroll : true
                                  } );
                              }
                              else {
                                  image_overlay_container_scroll_to( {
                                      offset : get_scroller().scrollTop + target_container.getBoundingClientRect().top - top_offset
                                  ,   lock_after_scroll : true
                                  } );
                              }
                          } // end of set_image_container_to_current()
                          
                          
                          function image_overlay_container_scroll_to( options ) {
                              options = ( options ) ? options : {};
                              
                              var offset = options.offset,
                                  lock_after_scroll = options.lock_after_scroll;
                              
                              if ( lock_after_scroll ) {
                                  // スクロール完了後にウェイトを設ける(mousemove等のイベントをすぐには発火させないため)
                                  lock_mouseover();
                              }
                              get_scroller().scrollTop = offset;
                          } // end of image_overlay_container_scroll_to()
                          
                          
                          function image_overlay_container_horizontal_scroll_to( options ) {
                              options = ( options ) ? options : {};
                              
                              var offset = options.offset,
                                  lock_after_scroll = options.lock_after_scroll;
                              
                              if ( lock_after_scroll ) {
                                  // スクロール完了後にウェイトを設ける(mousemove等のイベントをすぐには発火させないため)
                                  lock_mouseover();
                              }
                              get_scroller().scrollLeft = offset;
                          } // end of image_overlay_container_horizontal_scroll_to()
                          
                          
                          function image_overlay_container_scroll_step( step ) {
                              image_overlay_container_scroll_to( {
                                  offset : get_scroller().scrollTop + step
                              } );
                          } // end of image_overlay_container_scroll_step()
                          
                          
                          function image_overlay_container_horizontal_scroll_step( step ) {
                              image_overlay_container_horizontal_scroll_to( {
                                  offset : get_scroller().scrollLeft + step
                              } );
                          } // end of image_overlay_container_horizontal_scroll_step()
                          
                          
                          function image_overlay_container_smooth_scroll( options ) {
                              options = ( options ) ? options : {};
                              
                              var scroll_height = options.scroll_height,
                                  step = options.step,
                                  interval = options.interval,
                                  lock_after_scroll = options.lock_after_scroll,
                                  remain_height = scroll_height;
                              
                              step = ( step ) ? step : OPTIONS.SMOOTH_SCROLL_STEP;
                              
                              var direction = ( step < 0 ) ? -1 : 1;
                              
                              step = Math.abs( step );
                              interval = ( interval ) ? interval : OPTIONS.SMOOTH_SCROLL_INTERVAL;
                              
                              
                              function step_scroll( remain_height, timing ) {
                                  var timerid = setTimeout( function () {
                                      var current_step = direction * ( ( step < remain_height ) ? step : remain_height );
                                      image_overlay_container_scroll_step( current_step );
                                      
                                      remove_timerid( timerid );
                                  }, timing );
                                  
                                  timerid_list.push( timerid );
                              } // end of step_scroll()
                              
                              
                              for ( var ci = 0; 0 < remain_height; ci ++, remain_height -= step ) {
                                  step_scroll( remain_height, interval * ci );
                              }
                              
                              if ( lock_after_scroll ) {
                                  // スクロール完了後にウェイトを設ける(mousemove等のイベントをすぐには発火させないため)
                                  lock_mouseover( interval * ci );
                              }
                          } // end of image_overlay_container_smooth_scroll()
                          
                          
                          function image_overlay_container_page_step( direction ) {
                              direction = ( direction ) ? direction : 1;
                              
                              image_overlay_container_smooth_scroll( {
                                  scroll_height : get_scroller().clientHeight
                              ,   step : direction * OPTIONS.SMOOTH_SCROLL_STEP - top_offset 
                              } );
                          
                          } // end of image_overlay_container_page_step()
                          
                          
                          function get_scroller() {
                              // carousel: the viewer itself never scrolls, a photo bigger than the window scrolls in its own slot
                              return ( is_carousel_view() && image_overlay_container.querySelector( '.image-link-container.current' ) ) || image_overlay_container;
                          } // end of get_scroller()
                          
                          
                          function carousel_show( target_container, animate ) {
                              var containers = to_array( image_overlay_image_container.querySelectorAll( '.image-link-container' ) ),
                                  index = containers.indexOf( target_container ),
                                  style = image_overlay_image_container.style;
                              
                              if ( index < 0 ) {
                                  return;
                              }
                              // opening on photo 4 puts it in place at once; moving to another photo slides
                              image_overlay_image_container.classList.toggle( 'no-transition', ! animate );
                              style.setProperty( '--' + SCRIPT_NAME + '-index', index );
                              style.setProperty( '--' + SCRIPT_NAME + '-drag', '0px' );
                              
                              // decode the photos next to this one now, so sliding to them never waits for a decode
                              [ index - 1, index + 1 ].forEach( function ( neighbour_index ) {
                                  var img = containers[ neighbour_index ] && containers[ neighbour_index ].querySelector( 'img.original-image' );
                                  
                                  if ( img && img.complete && img.naturalWidth && ( typeof img.decode == 'function' ) ) {
                                      img.decode().catch( function () {} );
                                  }
                              } );
                          } // end of carousel_show()
                          
                          
                          function can_scroll( element, horizontal, delta ) {
                              var position = horizontal ? element.scrollLeft : element.scrollTop,
                                  max = horizontal ? ( element.scrollWidth - element.clientWidth ) : ( element.scrollHeight - element.clientHeight );
                              
                              return ( delta < 0 ) ? ( 0 < position ) : ( position < max - 1 );
                          } // end of can_scroll()
                          
                          
                          var carousel_wheel_until = 0;
                          
                          function carousel_wheel( event ) {
                              // one wheel gesture (a notch, or a touchpad swipe with its momentum) moves one photo
                              var slide = image_overlay_container.querySelector( '.image-link-container.current' ),
                                  horizontal = Math.abs( event.deltaY ) < Math.abs( event.deltaX ),
                                  delta = horizontal ? event.deltaX : event.deltaY,
                                  now = Date.now(),
                                  in_gesture = now < carousel_wheel_until;
                              
                              if ( slide && slide.contains( event.target ) && can_scroll( slide, horizontal, delta ) ) {
                                  return; // a photo bigger than the window scrolls first (overscroll-behavior keeps it inside)
                              }
                              event.preventDefault();
                              event.stopPropagation();
                              
                              if ( ! delta ) {
                                  return;
                              }
                              carousel_wheel_until = now + 200;
                              if ( in_gesture ) {
                                  return;
                              }
                              image_overlay_container_image_step( ( 0 < delta ) ? 1 : -1 );
                          } // end of carousel_wheel()
                          
                          image_overlay_container.addEventListener( 'wheel', function ( event ) {
                              if ( is_carousel_view() ) {
                                  carousel_wheel( event );
                              }
                          }, { passive : false } );
                          
                          
                          // drag or swipe sideways: the row follows the pointer, then snaps to a photo
                          ( function () {
                              var swipe = null,
                                  frame = 0;
                              
                              function set_drag( dx ) {
                                  swipe.dx = dx;
                                  if ( frame ) {
                                      return;
                                  }
                                  frame = w.requestAnimationFrame( function () {
                                      frame = 0;
                                      if ( swipe ) {
                                          image_overlay_image_container.style.setProperty( '--' + SCRIPT_NAME + '-drag', swipe.dx + 'px' );
                                      }
                                  } );
                              } // end of set_drag()
                              
                              function end_swipe( event ) {
                                  if ( ( ! swipe ) || ( event.pointerId != swipe.id ) ) {
                                      return;
                                  }
                                  var ended = swipe;
                                  
                                  swipe = null;
                                  w.cancelAnimationFrame( frame );
                                  frame = 0;
                                  if ( ! ended.moving ) {
                                      return;
                                  }
                                  image_overlay_image_container.classList.remove( 'no-transition' );
                                  
                                  var dx = ended.dx,
                                      speed = Math.abs( dx ) / Math.max( 1, event.timeStamp - ended.time ),
                                      go = ( event.type == 'pointerup' ) && ( ( ended.width * 0.2 < Math.abs( dx ) ) || ( ( 0.5 < speed ) && ( 30 < Math.abs( dx ) ) ) );
                                  
                                  if ( go && ! ended.at_end( dx ) ) {
                                      image_overlay_container_image_step( ( dx < 0 ) ? 1 : -1 );
                                  }
                                  else {
                                      image_overlay_image_container.style.setProperty( '--' + SCRIPT_NAME + '-drag', '0px' ); // snap back
                                  }
                              } // end of end_swipe()
                              
                              add_event( image_overlay_image_container, 'pointerdown', function ( event ) {
                                  if ( ( ! is_carousel_view() ) || ( ! event.isPrimary ) || ( event.button != 0 ) || ( event.target.closest && event.target.closest( '.download-link-container' ) ) ) {
                                      return;
                                  }
                                  var containers = to_array( image_overlay_image_container.querySelectorAll( '.image-link-container' ) ),
                                      index = containers.indexOf( image_overlay_container.querySelector( '.image-link-container.current' ) );
                                  
                                  swipe = {
                                      id : event.pointerId
                                  ,   x : event.clientX
                                  ,   y : event.clientY
                                  ,   dx : 0
                                  ,   moving : false
                                  ,   time : event.timeStamp
                                  ,   width : image_overlay_image_container.clientWidth
                                      // no wrap-around by dragging: past the first or last photo the row only gives a little
                                  ,   at_end : ( dx ) => ( ( 0 < dx ) && ( index <= 0 ) ) || ( ( dx < 0 ) && ( containers.length - 1 <= index ) )
                                  };
                              } );
                              
                              add_event( image_overlay_image_container, 'pointermove', function ( event ) {
                                  if ( ( ! swipe ) || ( event.pointerId != swipe.id ) ) {
                                      return;
                                  }
                                  var dx = event.clientX - swipe.x,
                                      dy = event.clientY - swipe.y;
                                  
                                  if ( ! swipe.moving ) {
                                      if ( ( Math.abs( dx ) < 8 ) || ( Math.abs( dx ) <= Math.abs( dy ) ) ) {
                                          if ( 8 <= Math.abs( dy ) ) {
                                              swipe = null; // vertical: leave it to the photo's own scrolling
                                          }
                                          return;
                                      }
                                      swipe.moving = true;
                                      swipe.x = event.clientX; // start following from here, without a jump
                                      swipe.time = event.timeStamp;
                                      dx = 0;
                                      image_overlay_image_container.classList.add( 'no-transition' );
                                      try {
                                          image_overlay_image_container.setPointerCapture( event.pointerId );
                                      }
                                      catch ( error ) {
                                      }
                                  }
                                  event.preventDefault();
                                  set_drag( swipe.at_end( dx ) ? ( dx / 4 ) : dx );
                              } );
                              
                              add_event( image_overlay_image_container, 'pointerup', end_swipe );
                              add_event( image_overlay_image_container, 'pointercancel', end_swipe );
                          } )();
                          
                          
                          function image_overlay_container_image_init() {
                              var image_link_containers = to_array( image_overlay_container.querySelectorAll( '.image-link-container' ) ),
                                  start_container = image_overlay_container.querySelector( '.image-link-container.start' );
                              
                              start_container = ( start_container ) ? start_container : image_overlay_container.querySelector( '.image-link-container' );
                              
                              image_link_containers.forEach( function ( image_link_container, index ) {
                                  var image_link = image_link_container.querySelector( '.image-link' ),
                                      original_image = image_link.querySelector( '.original-image' ),
                                      mouse_click = object_extender( MouseClick );
                                  
                                  
                                  function disable_event( event ) {
                                      event.stopPropagation();
                                      event.preventDefault();
                                  } // end of disable_event( event );
                                  
                                  
                                  function set_focus( event ) {
                                      event.stopPropagation();
                                      event.preventDefault();
                                      
                                      set_image_container_to_current( image_link_container, {
                                          scroll_to : true
                                      ,   smooth_scroll : true
                                      } );
                                  } // end of set_focus()
                                  
                                  
                                  function set_focus_mouseover( event ) {
                                      if ( mouseover_is_locked() || is_carousel_view() ) {
                                          return;
                                      }
                                      set_image_container_to_current( image_link_container );
                                  } // end of set_focus_mouseover()
                                  
                                  
                                  original_image.setAttribute( 'draggable', false );
                                  add_event( original_image, 'dragstart', disable_event );
                                  
                                  image_link.setAttribute( 'draggable', false );
                                  add_event( image_link, 'dragstart', disable_event );
                                  
                                  mouse_click.init( image_link, image_overlay_container ).start( set_focus );
                                  add_event( image_link_container, 'mouseover', set_focus_mouseover );
                                  add_event( image_link_container, 'mousemove', set_focus_mouseover );
                                  add_event( image_link_container, 'remove-mouse-click-event', function ( event ) {
                                      mouse_click.stop();
                                      
                                      var download_link = image_link_container.querySelector( '.download-link' );
                                      
                                      if ( download_link ) {
                                          fire_event( download_link, 'remove-mouse-click-event-download' );
                                      }
                                  } );
                              } );
                              
                              fire_event( image_overlay_container, 'toggle-image-size' );
                              
                              image_overlay_image_container.style.visibility = 'visible';
                              
                              set_image_container_to_current( start_container, {
                                  scroll_to : true
                              } );
                          } // end of image_overlay_container_image_init()
                          
                          
                          function image_overlay_container_image_step( direction ) {
                              direction = ( direction ) ? direction : 1;
                              
                              var image_link_containers = to_array( image_overlay_container.querySelectorAll( '.image-link-container' ) ),
                                  current_container = image_overlay_container.querySelector( '.image-link-container.current' ),
                                  next_container;
                              
                              if ( image_link_containers.length <= 0 ) {
                                  return;
                              }
                              
                              if ( current_container ) {
                                  next_container = ( 0 < direction ) ? current_container.nextSibling : current_container.previousSibling;
                                  
                                  while ( next_container ) {
                                      if ( next_container.classList.contains( 'image-link-container' ) ) {
                                          break;
                                      }
                                      next_container = ( 0 < direction ) ? next_container.nextSibling : next_container.previousSibling;
                                  }
                                  if ( ! next_container ) {
                                      next_container = ( 0 < direction ) ? image_link_containers[ 0 ] : image_link_containers[ image_link_containers.length - 1 ];
                                  }
                              }
                              else {
                                  next_container = image_link_containers[ 0 ];
                              }
                              
                              set_image_container_to_current( next_container, {
                                  scroll_to : true
                              ,   smooth_scroll : true
                              } );
                          } // end of image_overlay_container_image_step()
                          
                          
                          function image_overlay_container_download_current_image() {
                              var download_link = image_overlay_container.querySelector( '.image-link-container.current .download-link' );
                              
                              if ( download_link ) {
                                  fire_event( download_link, 'MouseClick' );
                              }
                          } // end of image_overlay_container_download_current_image()
                          
                          
                          function image_overlay_container_download_image_zip() {
                              var tweet_url = image_overlay_close_link.href,
                                  //img_urls = to_array( image_overlay_container.querySelectorAll( '.image-link-container .download-link' ) ).map( function ( download_link ) {
                                  //    return download_link.href;
                                  //} ),
                                  img_urls = JSON.parse( decodeURIComponent( image_overlay_close_link.getAttribute( 'data-all-img-urls' ) ) ),
                                  tweet_info_json = JSON.stringify( {
                                      url : tweet_url
                                  ,   img_urls : img_urls
                                  ,   title : image_overlay_close_link.getAttribute( 'data-title' ) || ''
                                  ,   fullname : image_overlay_close_link.getAttribute( 'data-fullname' )
                                  ,   username : image_overlay_close_link.getAttribute( 'data-username' )
                                  ,   timestamp_ms : image_overlay_close_link.getAttribute( 'data-timestamp-ms' )
                                  } );
                              
                              // TODO: Chrome でも IFRAME 経由の呼び出しが CSP にひっかかるようになってしまった(Chrome 65.0.3325.162)
                              // ※(srcを画像のURL(https://pbs.twimg.com/media/*)とした)IFRAME内で、a[download]にて Blob URL を指定してダウンロードしようとすると、CSPエラー発生
                              // →主要ブラウザでは XMLHttpRequest Level 2 対応しているため、直接呼び出し
                              // the viewer no longer pre-checks formats, so resolve them here (photos are cached by now)
                              Promise.all( img_urls.map( img_url => find_valid_img_url( img_url ) ) ).then( valid_img_urls => {
                                  var tweet_info = JSON.parse( tweet_info_json );
                                  tweet_info.img_urls = valid_img_urls;
                                  download_zip( JSON.stringify( tweet_info ) );
                              } );
                              
                              return;
                              
                          } // end of image_overlay_container_download_image_zip()
                          
                          
                          add_event( image_overlay_container, 'lock-mouseover', function() {
                              lock_mouseover();
                          } );
                          
                          add_event( image_overlay_container, 'scroll-to-top', function () {
                              clear_timerid_list();
                              image_overlay_container_scroll_to( {
                                  offset : 0
                              } );
                          } );
                          
                          add_event( image_overlay_container, 'scroll-to-bottom', function () {
                              clear_timerid_list();
                              image_overlay_container_scroll_to( {
                                  offset : image_overlay_container.scrollHeight
                              } );
                          } );
                          
                          add_event( image_overlay_container, 'smooth-scroll-to-top', function () {
                              clear_timerid_list();
                              image_overlay_container_smooth_scroll( {
                                  scroll_height : image_overlay_container.scrollTop
                              ,   step : - OPTIONS.SMOOTH_SCROLL_STEP
                              } );
                          } );
                          
                          add_event( image_overlay_container, 'smooth-scroll-to-bottom', function () {
                              clear_timerid_list();
                              image_overlay_container_smooth_scroll( {
                                  scroll_height : image_overlay_container.scrollHeight - image_overlay_container.scrollTop
                              ,   step : OPTIONS.SMOOTH_SCROLL_STEP
                              } );
                          } );
                          
                          add_event( image_overlay_container, 'scroll-to-horizontal-middle', function () {
                              clear_timerid_list();
                              
                              if ( w.innerWidth < image_overlay_container.scrollWidth ) {
                                  image_overlay_container_horizontal_scroll_to( {
                                      offset : ( image_overlay_container.scrollWidth - w.innerWidth ) / 2
                                  } );
                              }
                          } );
                          
                          add_event( image_overlay_container, 'scroll-to-current-image-container', function () {
                              clear_timerid_list();
                              
                              set_image_container_to_current( image_overlay_container.querySelector( '.image-link-container.current' ), {
                                  scroll_to : true
                              ,   smooth_scroll : true
                              } );
                          } );
                          
                          add_event( image_overlay_container, 'jump-to-current-image-container', function () {
                              clear_timerid_list();
                              
                              set_image_container_to_current( image_overlay_container.querySelector( '.image-link-container.current' ), {
                                  scroll_to : true
                              } );
                          } );
                          
                          add_event( image_overlay_container, 'scroll-down', function () {
                              clear_timerid_list();
                              image_overlay_container_scroll_step( OPTIONS.SCROLL_STEP );
                          } );
                          
                          add_event( image_overlay_container, 'scroll-up', function () {
                              clear_timerid_list();
                              image_overlay_container_scroll_step( - OPTIONS.SCROLL_STEP );
                          } );
                          
                          add_event( image_overlay_container, 'scroll-left', function () {
                              clear_timerid_list();
                              if ( is_carousel_view() && ! can_scroll( get_scroller(), true, -1 ) ) {
                                  image_overlay_container_image_step( -1 );
                                  return;
                              }
                              image_overlay_container_horizontal_scroll_step( - OPTIONS.SCROLL_STEP );
                          } );
                          
                          add_event( image_overlay_container, 'scroll-right', function () {
                              clear_timerid_list();
                              if ( is_carousel_view() && ! can_scroll( get_scroller(), true, 1 ) ) {
                                  image_overlay_container_image_step( 1 );
                                  return;
                              }
                              image_overlay_container_horizontal_scroll_step( OPTIONS.SCROLL_STEP );
                          } );
                          
                          add_event( image_overlay_container, 'page-up', function () {
                              clear_timerid_list();
                              image_overlay_container_page_step( -1 );
                          } );
                          
                          add_event( image_overlay_container, 'page-down', function () {
                              clear_timerid_list();
                              image_overlay_container_page_step();
                          } );
                          
                          add_event( image_overlay_container, 'image-init', function () {
                              clear_timerid_list();
                              image_overlay_container_image_init();
                          } );
                          
                          add_event( image_overlay_container, 'image-next', function () {
                              clear_timerid_list();
                              image_overlay_container_image_step();
                          } );
                          
                          add_event( image_overlay_container, 'image-prev', function () {
                              clear_timerid_list();
                              image_overlay_container_image_step( -1 );
                          } );
                          
                          add_event( image_overlay_container, 'download-image', function () {
                              clear_timerid_list();
                              image_overlay_container_download_current_image();
                          } );
                          
                          add_event( image_overlay_container, 'download-image-zip', function () {
                              clear_timerid_list();
                              image_overlay_container_download_image_zip();
                          } );

                          var copy_running = false;
                          
                          function wait_current_image_url( timeout_ms ) {
                              // right after the viewer opens no photo is current yet: wait for one instead of failing
                              return new Promise( ( resolve, reject ) => {
                                  var started = Date.now();
                                  
                                  ( function check() {
                                      var current_image = image_overlay_container.querySelector( '.image-link-container.current img.original-image' );
                                      
                                      if ( current_image && current_image.src ) {
                                          resolve( current_image.src );
                                          return;
                                      }
                                      if ( timeout_ms < Date.now() - started ) {
                                          reject( new Error( 'no current image' ) );
                                          return;
                                      }
                                      setTimeout( check, 100 );
                                  } )();
                              } );
                          } // end of wait_current_image_url()
                          
                          add_event( image_overlay_container, 'copy-image', function () {
                              var help_copy = d.querySelector( '#' + SCRIPT_NAME + '_image_overlay_header .help-copy' );
                              
                              if ( copy_running ) {
                                  return; // spamming c: the copy already running will report
                              }

                              function show_result( label, result ) {
                                  if ( ! help_copy ) {
                                      return;
                                  }
                                  set_help_label( help_copy, label );
                                  help_copy.setAttribute( 'data-result', result ); // colours the label (see set_user_css)
                                  clearTimeout( help_copy._reset_timerid );
                                  help_copy._reset_timerid = setTimeout( () => {
                                      set_help_label( help_copy, OPTIONS.HELP_OVERLAY_SHORTCUT_COPY );
                                      help_copy.removeAttribute( 'data-result' );
                                  }, 1500 );
                              } // end of show_result()

                              // instant feedback: the fetch and png encode can take a moment, so say so right away
                              if ( help_copy ) {
                                  clearTimeout( help_copy._reset_timerid );
                                  set_help_label( help_copy, OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_BUSY );
                                  help_copy.setAttribute( 'data-result', 'busy' );
                              }

                              copy_running = true;
                              copy_image_to_clipboard( wait_current_image_url( 15000 ) ).then( () => {
                                  show_result( OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_DONE, 'done' );
                              } ).catch( ( error ) => {
                                  log_error( 'copy image', error );
                                  show_result( OPTIONS.HELP_OVERLAY_SHORTCUT_COPY_FAILED, 'failed' );
                              } ).then( () => {
                                  copy_running = false;
                              } );
                          } );
                          
                          d.body.appendChild( image_overlay_container );
                          
                          return image_overlay_container;
                      } )(),
                      
                      image_overlay_loading = ( function () {
                          var image_overlay_loading = d.createElement( 'div' ),
                              image_overlay_loading_style = image_overlay_loading.style,
                              loading = d.createElement( 'div' ),
                              loading_style = loading.style;
                          
                          image_overlay_loading.id = SCRIPT_NAME + '_image_overlay_loading';
                          image_overlay_loading_style.display = 'none';
                          image_overlay_loading_style.pointerEvents = 'none';
                          image_overlay_loading_style.position = 'fixed';
                          image_overlay_loading_style.top = 0;
                          image_overlay_loading_style.right = 0;
                          image_overlay_loading_style.bottom = 0;
                          image_overlay_loading_style.left = 0;
                          image_overlay_loading_style.zIndex = 10010;
                          image_overlay_loading_style.background = 'transparent';
                          image_overlay_loading_style.fontFamily = FONT_FAMILY;
                          
                          loading.appendChild( d.importNode( new DOMParser().parseFromString( LOADING_SVG, 'application/xml' ).documentElement, true ) );
                          loading_style.width = '40px';
                          loading_style.height = '40px';
                          loading_style.color = 'rgb(29, 155, 240)';
                          loading_style.position = 'absolute';
                          loading_style.top = 0;
                          loading_style.right = 0;
                          loading_style.bottom = 0;
                          loading_style.left = 0;
                          loading_style.margin = 'auto';
                          loading_style.opacity = 1;
                          
                          image_overlay_loading.appendChild( loading );
                          
                          // progress text under the spinner, so a 20-photo post visibly reacts at once
                          var loading_text = d.createElement( 'div' ),
                              loading_text_style = loading_text.style;
                          loading_text.className = SCRIPT_NAME + '_loading_text';
                          loading_text_style.position = 'absolute';
                          loading_text_style.top = 'calc(50% + 32px)';
                          loading_text_style.left = 0;
                          loading_text_style.right = 0;
                          loading_text_style.textAlign = 'center';
                          loading_text_style.color = '#fff';
                          loading_text_style.fontSize = '14px';
                          loading_text_style.textShadow = '0 1px 2px rgba(0, 0, 0, 0.8)';
                          image_overlay_loading.appendChild( loading_text );
                          
                          d.body.appendChild( image_overlay_loading );
                          
                          return image_overlay_loading;
                      } )(),
                      
                      image_overlay_close_link = ( function () {
                          var image_overlay_close_link = import_node( link_template ),
                              image_overlay_close_link_style = image_overlay_close_link.style;
                          
                          image_overlay_close_link.className = SCRIPT_NAME + '_close_overlay';
                          image_overlay_close_link_style.display = 'block';
                          image_overlay_close_link_style.cssFloat = 'right';
                          image_overlay_close_link_style.margin = '0 8px';
                          
                          image_overlay_close_link.appendChild( d.createTextNode( OPTIONS.CLOSE_TEXT ) );
                          
                          return image_overlay_close_link;
                      } )(),
                      
                      image_overlay_status_container = ( function () {
                          var image_overlay_status_container = d.createElement( 'div' ),
                              image_overlay_status_container_style = image_overlay_status_container.style;
                          
                          image_overlay_status_container.className = SCRIPT_NAME + '_status_overlay';
                          image_overlay_status_container_style.position = 'absolute';
                          image_overlay_status_container_style.display = 'block';
                          image_overlay_status_container_style.width = '100%';
                          image_overlay_status_container_style.top = 0;
                          //image_overlay_status_container_style.right = 0;
                          //image_overlay_status_container_style.bottom = 0;
                          //image_overlay_status_container_style.left = '16px';
                          image_overlay_status_container_style.left = '0';
                          //image_overlay_status_container_style.padding = '6px 0';
                          image_overlay_status_container_style.padding = '0';
                          image_overlay_status_container_style.paddingTop = '8px';
                          if ( 1024 < window.innerWidth ) {
                              image_overlay_status_container_style.textAlign = 'center';
                              image_overlay_status_container_style.paddingLeft = '0';
                          }
                          else {
                              image_overlay_status_container_style.textAlign = 'left';
                              image_overlay_status_container_style.paddingLeft = '16px';
                          }
                          image_overlay_status_container_style.pointerEvents = 'none';
                          //image_overlay_status_container_style.color = 'black';
                          
                          return image_overlay_status_container;
                      } )(),
                      
                      image_overlay_shortcut_help = ( function () {
                          var image_overlay_shortcut_help = d.createElement( 'div' ),
                              image_overlay_shortcut_help_style = image_overlay_shortcut_help.style;
                          
                          image_overlay_shortcut_help.className = SCRIPT_NAME + '_shortcut_help_overlay';
                          image_overlay_shortcut_help_style.cssFloat = 'left';
                          image_overlay_shortcut_help_style.margin = '2px 8px 2px';
                          if ( 1024 < window.innerWidth ) {
                              image_overlay_shortcut_help_style.marginLeft = '8px';
                          }
                          else {
                              image_overlay_shortcut_help_style.marginLeft = '64px';
                          }
                          
                          return image_overlay_shortcut_help;
                      } )(),
                      
                      image_overlay_header = ( function () {
                          var image_overlay_header = import_node( header_template ),
                              image_overlay_header_style = image_overlay_header.style;
                          
                          image_overlay_header.id = SCRIPT_NAME + '_image_overlay_header';
                          image_overlay_header_style.display = 'none';
                          image_overlay_header_style.position = 'fixed';
                          image_overlay_header_style.top = 0;
                          image_overlay_header_style.left = 0;
                          image_overlay_header_style.width = '100%';
                          image_overlay_header_style.padding = '6px 0 2px';
                          image_overlay_header_style.background = 'white';
                          image_overlay_header_style.borderBottom = 'solid 1px silver';
                          image_overlay_header_style.zIndex = 10020;
                          
                          image_overlay_header.appendChild( image_overlay_shortcut_help );
                          image_overlay_header.appendChild( image_overlay_status_container );
                          image_overlay_header.appendChild( image_overlay_close_link );
                          
                          d.body.appendChild( image_overlay_header );
                          
                          return image_overlay_header;
                      } )(),
                      
                      image_overlay_drag_scroll = object_extender( DragScroll ).init( image_overlay_container );
                  
                  return {
                      container : image_overlay_container
                  ,   image_container : image_overlay_image_container
                  ,   loading : image_overlay_loading
                  ,   header : image_overlay_header
                  ,   close_link : image_overlay_close_link
                  ,   status_container : image_overlay_status_container
                  ,   shortcut_help : image_overlay_shortcut_help
                  ,   drag_scroll : image_overlay_drag_scroll
                  };
              } )(),
              
              image_overlay_container = image_overlay.container,
              image_overlay_image_container = image_overlay.image_container,
              image_overlay_loading = image_overlay.loading,
              image_overlay_header = image_overlay.header,
              image_overlay_close_link = image_overlay.close_link,
              image_overlay_status_container = image_overlay.status_container,
              image_overlay_shortcut_help = image_overlay.shortcut_help,
              image_overlay_drag_scroll = image_overlay.drag_scroll;
          
          
          function mouse_is_on_scrollbar( event ) {
              var mouse_x = event.clientX,
                  mouse_y = event.clientY,
                  max_x = image_overlay_container.clientWidth,
                  max_y = image_overlay_container.clientHeight;
              
              if ( ( mouse_x < 0 || max_x <= mouse_x ) || ( mouse_y < 0 || max_y <= mouse_y ) ) {
                  return true;
              }
              
              return false;
          } // end of mouse_is_on_scrollbar()
          
          
          function add_images_to_page( img_urls, tweet_url, parent, options ) {
              if ( ! options ) {
                  options = {};
              }
              var target_document = options.document,
                  callback = options.callback,
                  start_img_url = options.start_img_url;
              
              if ( ! target_document ) {
                  target_document = d;
              }
              
              var filename_prefix = get_filename_prefix( tweet_url ),
                  start_index = Math.max( 0, img_urls.indexOf( start_img_url ) ),
                  loaded_flags = img_urls.map( () => false ),
                  ready_fired = false,
                  on_late_load = options.on_late_load,
                  on_progress = options.on_progress,
                  loaded_count = 0,
                  // Load the clicked photo alone first (it gets the full bandwidth), then the rest a few at a time.
                  // 20 parallel full-size downloads made every photo, including the clicked one, finish at about the same time.
                  MAX_PARALLEL_LOADS = 3,
                  loaders = [],
                  load_order = [],
                  active_loads = 0,
                  first_load_done = false,
                  is_current = options.is_current || ( () => true ),
                  pump_loads = function () {
                      if ( ! is_current() ) {
                          load_order.length = 0; // viewer closed or reopened: start no more downloads for this one
                          return;
                      }
                      while ( first_load_done && ( active_loads < MAX_PARALLEL_LOADS ) && ( 0 < load_order.length ) ) {
                          loaders[ load_order.shift() ]();
                      }
                  },
                  release_first_load = function () {
                      if ( ! first_load_done ) {
                          first_load_done = true;
                          pump_loads();
                      }
                  };

              img_urls.forEach( function ( img_url, index ) {
                  var img = import_node( img_template, target_document ),
                      link = import_node( link_template, target_document ),
                      img_link_container = import_node( img_link_container_template, target_document );
                  
                  if ( OPTIONS.DOWNLOAD_HELPER_SCRIPT_IS_VALID ) {
                      var download_link = create_download_link( img_url, target_document ),
                          download_link_container = import_node( download_link_container_template, target_document ),
                          mouse_click = object_extender( MouseClick ).init( download_link ),
                          img_filename = ( OPTIONS.SAME_FILENAME_AS_IN_ZIP ) ? ( filename_prefix + '-img' + ( index + 1 ) + '.' + get_img_extension( img_url ) ) : download_link.download;
                      
                      download_link.href = img_url;
                      
                      {
                          mouse_click.start( function ( event ) {
                              event.stopPropagation();
                              event.preventDefault();
                              
                              if ( typeof GM_xmlhttpRequest == 'function' ) {
                                  GM_xmlhttpRequest( {
                                      method : 'GET',
                                      url : download_link.href,
                                      responseType : 'blob',
                                      onload : function ( response ) {
                                          if ( ( response.status < 200 ) || ( 300 <= response.status ) ) {
                                              log_error( 'Download failure:', download_link.href, img_filename, response.status, response.statusText );
                                              alert( 'Download failure:\n' + download_link.href );
                                              return;
                                          }
                                          save_blob( img_filename, response.response );
                                      },
                                      onerror : function ( response ) {
                                          log_error( 'Download failure:', download_link.href, img_filename, response.status, response.statusText );
                                          alert( 'Download failure:\n' + download_link.href );
                                      }
                                  } );
                              }
                              else {
                                  fetch( download_link.href )
                                  .then( response => response.blob() )
                                  .then( blob => save_blob( img_filename, blob ) )
                                  .catch( error => {
                                      log_error( 'Download failure:', download_link.href, img_filename, error );
                                      alert( 'Download failure:\n' + download_link.href );
                                  });
                              }
                              return false;
                          } );
                      }
                      
                      add_event( download_link, 'remove-mouse-click-event-download', function ( event ) {
                          mouse_click.stop();
                      } );
                      
                      
                      if ( OPTIONS.HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY ) {
                          add_event( download_link_container, 'mouseover', function ( event ) {
                              download_link_container.style.opacity = '1.0';
                          } );
                          
                          add_event( download_link_container, 'mousemove', function ( event ) {
                              download_link_container.style.opacity = '1.0';
                          } );
                          
                          add_event( download_link_container, 'mouseout', function ( event ) {
                              download_link_container.style.opacity = '0';
                          } );
                          
                          object_extender( MouseClick ).init( download_link_container ).start( function ( event ) {
                              event.stopPropagation();
                              event.preventDefault();
                              return false;
                          } );
                          
                          download_link_container.style.opacity = '0';
                      }
                      
                      download_link_container.appendChild( download_link );
                      img_link_container.appendChild( download_link_container );
                  }
                  
                  img.className = 'original-image';
                  
                  img.decoding = 'async';
                  if ( index == start_index ) {
                      img.setAttribute( 'fetchpriority', 'high' );
                  }
                  
                  function check_loaded_image( event ) {
                      if ( img.naturalWidth ) {
                          img.setAttribute( 'width', img.naturalWidth );
                          img.setAttribute( 'height', img.naturalHeight );
                      }
                      if ( loaded_flags[ index ] ) {
                          return;
                      }
                      loaded_flags[ index ] = true;
                      loaded_count ++;
                      active_loads = Math.max( 0, active_loads - 1 );
                      if ( index == start_index ) {
                          release_first_load();
                      }
                      pump_loads();
                      
                      if ( img.naturalWidth && ( img.src != img_url ) ) {
                          // a fallback format worked: keep downloads pointing at the file that exists
                          var ext = get_img_extension( img.src ) || 'jpg';
                          if ( download_link ) {
                              download_link.href = img.src;
                              img_filename = img_filename.replace( /\.[a-z0-9]+$/i, '.' + ext );
                              download_link.download = img_filename;
                          }
                          if ( link.href == img_url ) {
                              link.href = img.src;
                          }
                      }
                      if ( typeof on_progress == 'function' ) {
                          on_progress( loaded_count, img_urls.length );
                      }
                      
                      if ( ready_fired ) {
                          // photo below the visible one finished later: re-apply the current fit mode
                          if ( typeof on_late_load == 'function' ) {
                              on_late_load( img );
                          }
                          return;
                      }
                      // the clicked photo and everything above it are ready -> show the viewer now
                      if ( loaded_flags.slice( options.carousel ? start_index : 0, start_index + 1 ).every( Boolean ) ) {
                          ready_fired = true;
                          if ( typeof callback == 'function' ) {
                              callback();
                          }
                      }
                  } // end of check_loaded_image()
                  
                  add_event( img, 'load', check_loaded_image );
                  var tried_formats = [];
                  add_event( img, 'error', function ( event ) {
                      // try the other formats only when needed (replaces the slow up-front check of every photo)
                      var format_match = /format=([a-z0-9]+)/i.exec( img.src );
                      if ( format_match ) {
                          tried_formats.push( format_match[ 1 ].toLowerCase() );
                          var next_format = [ 'jpg', 'png', 'gif', 'webp' ].find( format => ! tried_formats.includes( format ) );
                          if ( next_format ) {
                              img.src = img.src.replace( /format=[a-z0-9]+/i, 'format=' + next_format );
                              return;
                          }
                      }
                      else if ( /\.jpg/.test( img.src ) ) {
                          img.src = img.src.replace( /\.jpg/, '.png' );
                          return;
                      }
                      check_loaded_image( event );
                  });
                  
                  loaders[ index ] = function () {
                      active_loads ++;
                      // format=webp has no name=orig, so start with jpg
                      img.src = img_url.replace( 'format=webp', 'format=jpg' );
                  };
                  link.href = ( OPTIONS.SAME_FILENAME_AS_IN_ZIP && tweet_url ) ? ( tweet_url + '/photo/' + ( index + 1 ) ) : img_url;
                  
                  link.className = 'image-link';
                  link.appendChild( img );
                  
                  add_event( link, 'click', function ( event ) {
                      event.stopPropagation();
                  } );
                  
                  img_link_container.appendChild( link );
                  
                  if ( img_url == start_img_url ) {
                      img_link_container.classList.add( 'start' );
                  }
                  img_link_container.setAttribute( 'data-image-number', index + 1 );
                  img_link_container.setAttribute( 'data-image-total', img_urls.length );
                  parent.appendChild( img_link_container );
              } );
              
              // clicked photo first, then the ones above it (needed to show it in place), then the rest
              for ( let ci = 0; ci < img_urls.length; ci ++ ) {
                  if ( ci != start_index ) {
                      load_order.push( ci );
                  }
              }
              if ( options.carousel ) {
                  // carousel: the photos next to the clicked one come next, they are the ones a slide reveals
                  load_order.sort( ( a, b ) => ( Math.abs( a - start_index ) - Math.abs( b - start_index ) ) || ( b - a ) );
              }
              if ( loaders[ start_index ] ) {
                  loaders[ start_index ]();
              }
              // don't let one slow photo hold back the others for long
              setTimeout( release_first_load, 1500 );
          } // end of add_images_to_page()
          
          
          function is_carousel_view() {
              return image_overlay_container.classList.contains( SCRIPT_NAME + '_carousel' );
          } // end of is_carousel_view()
          
          
          function update_overlay_status( target_container ) {
              if ( ! target_container ) {
                  return;
              }
              clear_node( image_overlay_status_container );
              image_overlay_status_container.appendChild( d.createTextNode( target_container.getAttribute( 'data-image-number' ) + ' / ' + target_container.getAttribute( 'data-image-total' ) ) );
          } // end of update_overlay_status()
          
          
          function show_overlay( img_urls, tweet_url, title, start_img_url, tweet, all_img_urls ) {
              if ( image_overlay_container.style.display != 'none' ) {
                  //log_error( 'show_overlay(): duplicate called' );
                  // TODO: 重複して呼ばれるケース(不正な動作)に対するガード
                  return;
              }
              
              var html_element = d.querySelector( 'html' ),
                  body = d.body,
                  fullname_container,
                  fullname,
                  username_container,
                  username,
                  timestamp_container,
                  timestamp_ms;
              
              if ( is_new_x_client() ) {
                  ( { fullname, username } = get_author_on_new_x_client( tweet ) );
              }
              else if ( is_react_page() ) {
                  //fullname_container = tweet.querySelector( 'a[role="link"] [dir="auto"] > span > span[dir="auto"]' );
                  fullname_container = tweet.querySelector( 'a[role="link"] [dir="auto"] > span' );
                  //fullname = ( fullname_container ) ? fullname_container.textContent.trim() : '';
                  fullname = ( fullname_container ) ? get_text_from_element( fullname_container ).trim() : '';
                  username_container = ( fullname_container ) ? search_ancestor_by_attribute( fullname_container, 'role', 'link' ) : null;
                  username = ( username_container ) ? new URL( username_container.href ).pathname.replace( /^\//, '' ) : '';
              }
              else {
                  fullname_container = tweet.querySelector( '.fullname' );
                  //fullname = ( fullname_container ) ? fullname_container.textContent.trim() : '';
                  fullname = ( fullname_container ) ? get_text_from_element( fullname_container ).trim() : '';
                  username_container = tweet.querySelector( '.username' );
                  username = ( username_container ) ? username_container.textContent.trim() : '';
              }
              timestamp_container = tweet.querySelector( '*[data-time-ms], time[data-time]' );
              timestamp_ms = ( timestamp_container ) ? ( timestamp_container.getAttribute( 'data-time-ms' ) || timestamp_container.getAttribute( 'data-time' ) ) : '';


              var image_overlay_container_style = image_overlay_container.style,
                  image_overlay_loading_style = image_overlay_loading.style,
                  image_overlay_header_style = image_overlay_header.style,
                  image_overlay_image_container_style = image_overlay_image_container.style,
                  html_style = html_element.style,
                  body_style = body.style,
                  
                  saved_html_overflowX = html_style.overflowX,
                  saved_html_overflowY = html_style.overflowY,
                  saved_body_position = body_style.position,
                  
                  event_list = [],
                  image_overlay_container_mouse_click = object_extender( MouseClick ),
                  
                  on_wheel = ( event ) => {
                      // Keep the wheel inside the viewer: only let it through while the viewer itself can still scroll
                      // that way. Uses clientHeight + 1px tolerance: at 125% zoom the old getBoundingClientRect() height
                      // was fractional, the "at the bottom" check never matched, and scrolling down leaked to X.
                      if ( is_carousel_view() ) {
                          return; // the carousel's own wheel handler moves between photos
                      }
                      var container = image_overlay_container,
                          delta_y = event.deltaY,
                          can_scroll = ( getComputedStyle( container ).overflowY != 'hidden' ) && ( 1 < container.scrollHeight - container.clientHeight );
                      
                      if ( ( ! delta_y ) && ( event.deltaX ) && ( getComputedStyle( container ).overflowX != 'hidden' ) ) {
                          return; // horizontal scrolling inside the viewer ("original" size)
                      }
                      if ( can_scroll ) {
                          if ( ( delta_y < 0 ) && ( 0 < container.scrollTop ) ) {
                              return;
                          }
                          if ( ( 0 < delta_y ) && ( container.scrollTop + container.clientHeight < container.scrollHeight - 1 ) ) {
                              return;
                          }
                      }
                      event.preventDefault();
                      event.stopPropagation();
                  },
                  on_header_wheel = ( event ) => {
                      // the top bar never scrolls the page behind it
                      event.preventDefault();
                      event.stopPropagation();
                  };
              
              function add_events() {
                  image_overlay_container.addEventListener( 'wheel', on_wheel, { passive: false } );
                  image_overlay_header.addEventListener( 'wheel', on_header_wheel, { passive: false } );
                  event_list.forEach( function ( event_item ) {
                      add_event( event_item.element,  event_item.name, event_item.func, true );
                  } );
                  
                  image_overlay_container_mouse_click.init( image_overlay_container, image_overlay_container ).start( close_image_overlay_container );
              } // end of add_events()
              
              
              function remove_events() {
                  var _event_list = event_list.slice( 0 );
                  
                  image_overlay_container_mouse_click.stop();
                  
                  _event_list.reverse();
                  _event_list.forEach( function ( event_item ) {
                      remove_event( event_item.element, event_item.name, event_item.func );
                  } );
                  
                  to_array( image_overlay_image_container.querySelectorAll( '.image-link-container' ) ).forEach( function ( image_link_container ) {
                      fire_event( image_link_container, 'remove-mouse-click-event' );
                  } );
                  
                  image_overlay_container.removeEventListener( 'wheel', on_wheel );
                  image_overlay_header.removeEventListener( 'wheel', on_header_wheel );
              } // end of remove_events()
              
              
              function close_image_overlay_container( event ) {
                  event.stopPropagation();
                  event.preventDefault();
                  
                  image_overlay_drag_scroll.stop();
                  
                  fire_event( image_overlay_container, 'scroll-to-top' );
                  
                  image_overlay_image_container_style.visibility = 'hidden';
                  image_overlay_header_style.display = 'none';
                  image_overlay_loading_style.display = 'none';
                  image_overlay_container_style.display = 'none';
                  
                  {
                      html_style.overflowX = saved_html_overflowX;
                      html_style.overflowY = saved_html_overflowY;
                  }
                  
                  remove_events();
                  
                  clear_node( image_overlay_image_container );
                  
                  return false;
              } // end of close_image_overlay_container()
              
              
              image_overlay_image_container_style.visibility = 'hidden';
              clear_node( image_overlay_image_container );
              
              // carousel: decided per opening, so a changed setting applies the next time the viewer opens
              image_overlay_container.classList.toggle( SCRIPT_NAME + '_carousel', !! OPTIONS.VIEWER_CAROUSEL );
              
              image_overlay_close_link.href = tweet_url;
              image_overlay_close_link.title = OPTIONS.CLOSE_TEXT + ( title ? ' \u2014 ' + title : '' );
              image_overlay_close_link.setAttribute( 'data-title', title || '' ); // the post text alone, for the zip
              image_overlay_close_link.setAttribute( 'data-fullname', fullname );
              image_overlay_close_link.setAttribute( 'data-username', username );
              image_overlay_close_link.setAttribute( 'data-timestamp-ms', timestamp_ms );
              image_overlay_close_link.setAttribute( 'data-img-urls', encodeURIComponent( JSON.stringify( img_urls ) ) );
              image_overlay_close_link.setAttribute( 'data-all-img-urls', encodeURIComponent( JSON.stringify( all_img_urls ) ) );
              
              image_overlay_header.setAttribute( 'data-nightmode', is_night_mode() ? 'true' : 'false' );
              
              var late_fit_timer = null;
              
              var loading_text = image_overlay_loading.querySelector( '.' + SCRIPT_NAME + '_loading_text' ),
                  set_loading_text = function ( loaded, total ) {
                      if ( loading_text ) {
                          loading_text.textContent = ( 1 < total ) ? ( 'loading\u2026 ' + loaded + ' / ' + total ) : 'loading\u2026';
                      }
                  };
              set_loading_text( 0, img_urls.length );
              
              // each opening is its own session: photos of an earlier, closed one must not touch this viewer
              var session_id = show_overlay.session_id = ( show_overlay.session_id || 0 ) + 1,
                  is_current_session = () => ( session_id === show_overlay.session_id ) && ( image_overlay_container.style.display != 'none' );
              
              add_images_to_page( img_urls, tweet_url, image_overlay_image_container, {
                  start_img_url : start_img_url
              ,   carousel : is_carousel_view()
              ,   is_current : is_current_session
              ,   on_progress : ( loaded, total ) => { if ( is_current_session() ) { set_loading_text( loaded, total ); } }
              ,   callback : function () {
                      if ( ! is_current_session() ) {
                          return;
                      }
                      image_overlay_loading_style.display = 'none';
                      fire_event( image_overlay_container, 'image-init' );
                  }
              ,   on_late_load : function () {
                      if ( ! is_current_session() ) {
                          return;
                      }
                      clearTimeout( late_fit_timer );
                      late_fit_timer = setTimeout( function () {
                          // only the handler for the active size mode does anything
                          fire_event( image_overlay_container, 'image-fit-height' );
                          fire_event( image_overlay_container, 'image-fit-window' );
                      }, 50 );
                  }
              } );
              
              update_overlay_status( image_overlay_container.querySelector( '.image-link-container.start' ) );
              
              clear_node( image_overlay_shortcut_help );
              
              if ( 1 < image_overlay_image_container.querySelectorAll( '.image-link-container' ).length ) {
                  var help_move_next = import_node( help_item_template ),
                      help_move_previous = import_node( help_item_template );
                  
                  help_move_next.classList.add( 'help-move-next' );
                  set_help_label( help_move_next, OPTIONS.HELP_OVERLAY_SHORTCUT_MOVE_NEXT );
                  add_event( help_move_next, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();
                      
                      fire_event( image_overlay_container, 'image-next' );
                      
                      return false;
                  } );
                  
                  image_overlay_shortcut_help.appendChild( help_move_next );
                  
                  help_move_previous.classList.add( 'help-move-previous' );
                  set_help_label( help_move_previous, OPTIONS.HELP_OVERLAY_SHORTCUT_MOVE_PREVIOUS );
                  add_event( help_move_previous, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();
                      
                      fire_event( image_overlay_container, 'image-prev' );
                      
                      return false;
                  } );
                  
                  image_overlay_shortcut_help.appendChild( help_move_previous );
              }
              
              if ( OPTIONS.DOWNLOAD_HELPER_SCRIPT_IS_VALID && tweet_url ) {
                  var help_download = import_node( help_item_template );
                  
                  help_download.classList.add( 'help-download' );
                  set_help_label( help_download, OPTIONS.HELP_OVERLAY_SHORTCUT_DOWNLOAD );
                  
                  add_event( help_download, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();
                      
                      fire_event( image_overlay_container, 'download-image' );
                      
                      return false;
                  } );
                  
                  image_overlay_shortcut_help.appendChild( help_download );
              }
              
              if ( OPTIONS.DOWNLOAD_HELPER_SCRIPT_IS_VALID && OPTIONS.DOWNLOAD_ZIP_IS_VALID && tweet_url ) {
                  var help_download_zip = import_node( help_item_template );
                  
                  help_download_zip.classList.add( 'help-download-zip' );
                  set_help_label( help_download_zip, OPTIONS.HELP_OVERLAY_SHORTCUT_DOWNLOAD_ZIP );
                  
                  add_event( help_download_zip, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();
                      
                      fire_event( image_overlay_container, 'download-image-zip' );
                      
                      return false;
                  } );
                  
                  image_overlay_shortcut_help.appendChild( help_download_zip );
              }

              if ( can_copy_image() ) {
                  var help_copy = import_node( help_item_template );

                  help_copy.classList.add( 'help-copy' );
                  set_help_label( help_copy, OPTIONS.HELP_OVERLAY_SHORTCUT_COPY );

                  add_event( help_copy, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();

                      fire_event( image_overlay_container, 'copy-image' );

                      return false;
                  } );

                  image_overlay_shortcut_help.appendChild( help_copy );
              }

              var toggle_image_size = ( function () {
                  var image_size_types = {
                          'fit-width' : 'full'
                      ,   'full' : 'fit-height'
                      ,   'fit-height' : 'fit-window'
                      ,   'fit-window' : 'fit-width'
                      },
                      help_image_size_types = {
                          'fit-width' : 'HELP_OVERLAY_SHORTCUT_SIZE_FIT_WIDTH'
                      ,   'full' : 'HELP_OVERLAY_SHORTCUT_SIZE_FULL'
                      ,   'fit-height' : 'HELP_OVERLAY_SHORTCUT_SIZE_FIT_HEIGHT'
                      ,   'fit-window' : 'HELP_OVERLAY_SHORTCUT_SIZE_FIT_WINDOW'
                      },
                      saved_image_size = localStorage[ SCRIPT_NAME + '_saved_image_size' ],
                      image_size = ( image_size_types[ saved_image_size ] ) ? saved_image_size : OPTIONS.DEFAULT_IMAGE_SIZE,
                      help = import_node( help_item_template ),
                      first_event = true;
                  
                  if ( ! image_size_types[ image_size ] ) {
                      image_size = OPTIONS.DEFAULT_IMAGE_SIZE;
                  }
                  
                  help.classList.add( 'help-toggle-size' );
                  
                  add_event( help, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();
                      
                      fire_event( image_overlay_container, 'toggle-image-size' );
                      
                      return false;
                  } );
                  
                  image_overlay_shortcut_help.appendChild( help );
                  
                  remove_event( image_overlay_container, 'image-fit-height' );
                  remove_event( image_overlay_container, 'image-fit-window' );
                  
                  add_event( image_overlay_container, 'image-fit-height', function ( event ) {
                      if ( image_size != 'fit-height' ) {
                          return false;
                      }
                      
                      var first_image = image_overlay_image_container.querySelector( 'img.original-image' );
                      
                      if ( ! first_image ) {
                          return false;
                      }
                      
                      // carousel: photos are centred in their slot, so their top says nothing about the room above them
                      var first_element_top_offset = parseInt( getComputedStyle( image_overlay_container ).paddingTop ) + ( is_carousel_view() ? 0 : ( get_element_position( first_image ).y - get_element_position( image_overlay_image_container ).y ) ),
                          maxWidth = w.innerWidth - 16, // TODO: スクロールバーの幅分を自動で調整したい
                          maxHeight_with_scrollbar = w.innerHeight - first_element_top_offset - 4, // TODO: パディング分を自動で調整したい
                          maxHeight = maxHeight_with_scrollbar, // TODO: スクロールバーの幅分を自動で調整したい
                          image_list = to_array( image_overlay_image_container.querySelectorAll( 'img.original-image' ) ),
                          overflow_image_list = [];
                      
                      if ( image_list.length == 1 ) {
                          // 1枚のみの場合、縦スクロールバーは出さない
                          // →調節してもスクロールバーが出てしまうことがあるので強制的に隠す
                          image_overlay_container.style.overflowY = 'hidden';
                          maxWidth = w.innerWidth;
                      }
                      else {
                          image_overlay_container.style.overflowY = 'auto';
                      }
                      
                      overflow_image_list = image_list.filter( function ( img, index ) {
                          if ( ( img.naturalWidth <= maxWidth ) && ( img.naturalHeight <= maxHeight_with_scrollbar ) ) {
                              return false;
                          }
                          else if ( ( img.naturalWidth * maxHeight_with_scrollbar / img.naturalHeight ) <= maxWidth ) {
                              return false;
                          }
                          return true;
                      } );
                      
                      if ( 0 < overflow_image_list.length ) {
                          maxHeight = maxHeight_with_scrollbar - 16;
                          image_overlay_container.style.overflowX = 'auto';
                      }
                      else {
                          // オーバーフローしないならば、横スクロールバーも出さない
                          // →調節してもスクロールバーが出てしまうことがあるので強制的に隠す
                          image_overlay_container.style.overflowX = 'hidden';
                      }
                      
                      image_list.forEach( function ( img ) {
                          img.style.maxHeight = maxHeight + 'px';
                      } );
                      
                      return false;
                  }, true );
                  
                  add_event( image_overlay_container, 'image-fit-window', function ( event ) {
                      if ( image_size != 'fit-window' ) {
                          return false;
                      }
                      
                      var first_image = image_overlay_image_container.querySelector( 'img.original-image' );
                      
                      if ( ! first_image ) {
                          return false;
                      }
                      
                      // carousel: photos are centred in their slot, so their top says nothing about the room above them
                      var first_element_top_offset = parseInt( getComputedStyle( image_overlay_container ).paddingTop ) + ( is_carousel_view() ? 0 : ( get_element_position( first_image ).y - get_element_position( image_overlay_image_container ).y ) ),
                          maxWidth = w.innerWidth,
                          maxHeight = w.innerHeight - first_element_top_offset - 4, // TODO: パディング分を自動で調整したい
                          image_list = to_array( image_overlay_image_container.querySelectorAll( 'img.original-image' ) );
                      
                      image_overlay_container.style.overflowX = 'hidden'; // 横スクロールバーは出さない
                      
                      if ( image_list.length == 1 ) {
                          // 1枚のみの場合、縦スクロールバーも出さない
                          // →調節してもスクロールバーが出てしまうことがあるので強制的に隠す
                          image_overlay_container.style.overflowY = 'hidden';
                      }
                      else {
                          image_overlay_container.style.overflowY = 'auto';
                      }
                      
                      image_list.forEach( function ( img ) {
                          // start from scratch: limits from a smaller window must not stick
                          img.style.maxWidth = 'none';
                          img.style.maxHeight = 'none';
                          
                          if ( ( img.naturalWidth <= maxWidth ) && ( img.naturalHeight <= maxHeight ) ) {
                              return;
                          }
                          
                          if ( ( img.naturalHeight * maxWidth / img.naturalWidth ) <= maxHeight ) {
                              img.style.maxWidth = '100%';
                              return;
                          }
                          
                          img.style.maxHeight = maxHeight + 'px';
                      } );
                      
                      return false;
                  }, true );
                  
                  remove_event( w, 'resize' );
                  add_event( w, 'resize', function ( event ) {
                      if ( image_overlay_container.style.display == 'none' ) {
                          return; // viewer closed: nothing to fit
                      }
                      switch ( image_size ) {
                          case 'fit-height' :
                              setTimeout( function () {
                                  fire_event( image_overlay_container, 'image-fit-height' );
                              }, 100 );
                              break;
                          
                          case 'fit-window' :
                              setTimeout( function () {
                                  fire_event( image_overlay_container, 'image-fit-window' );
                              }, 100 );
                              break;
                      }
                      adjust_last_image_link_container();
                      
                      if ( 1024 < window.innerWidth ) {
                          image_overlay_status_container.style.textAlign = 'center';
                          image_overlay_status_container.style.paddingLeft = '0';
                          image_overlay_shortcut_help.style.marginLeft = '8px';
                      }
                      else {
                          image_overlay_status_container.style.textAlign = 'left';
                          image_overlay_status_container.style.paddingLeft = '16px';
                          image_overlay_shortcut_help.style.marginLeft = '64px';
                      }
                      return false;
                  }, true );
                  
                  
                  function adjust_last_image_link_container() {
                      var image_link_containers = to_array( image_overlay_container.querySelectorAll( '.image-link-container' ) );
                      
                      if ( image_link_containers.length < 2 ) {
                          // 1 枚しかない場合は調節しない（横幅調整時、画面内に収まる時でも縦スクロールバーが出てしまうのを防ぐため）
                          return;
                      }
                      
                      var first_image = image_link_containers[ 0 ].querySelector( 'img.original-image' ),
                          first_element_top_offset = parseInt( getComputedStyle( image_overlay_container ).paddingTop ) + get_element_position( first_image ).y - get_element_position( image_overlay_image_container ).y,
                          maxHeight = w.innerHeight - first_element_top_offset - 4; // TODO: パディング分を自動で調整したい
                      
                      image_link_containers[ image_link_containers.length - 1 ].style.minHeight = maxHeight + 'px';
                  } // end of adjust_last_image_link_container()
                  
                  
                  function get_next_size( image_size ) {
                      if ( image_size_types[ image_size ] ) {
                          return image_size_types[ image_size ];
                      }
                      return OPTIONS.DEFAULT_IMAGE_SIZE;
                  } // end of next_size()
                  
                  
                  function change_size( next_size ) {
                      var width_max = 0,
                          original_images = to_array( image_overlay_image_container.querySelectorAll( 'img.original-image' ) ),
                          image_link_containers =to_array( image_overlay_image_container.querySelectorAll( '.image-link-container' ) );
                      
                      image_overlay_container.style.overflowX = 'auto';
                      image_overlay_container.style.overflowY = 'auto';
                      
                      original_images.forEach( function ( img ) {
                          if ( width_max < img.naturalWidth ) {
                              width_max = img.naturalWidth;
                          }
                          
                          switch ( next_size ) {
                              case 'fit-width' :
                                  img.style.width = 'auto';
                                  img.style.height = 'auto';
                                  img.style.maxWidth = '100%';
                                  img.style.maxHeight = 'none';
                                  break;
                              
                              case 'full' :
                                  img.style.width = 'auto';
                                  img.style.height = 'auto';
                                  img.style.maxWidth = 'none';
                                  img.style.maxHeight = 'none';
                                  break;
                              
                              case 'fit-height' :
                                  img.style.width = 'auto';
                                  img.style.height = 'auto';
                                  img.style.maxWidth = 'none';
                                  img.style.maxHeight = 'none';
                                  break;
                              
                              case 'fit-window' :
                                  img.style.width = 'auto';
                                  img.style.height = 'auto';
                                  img.style.maxWidth = 'none';
                                  img.style.maxHeight = 'none';
                                  break;
                          }
                      } );
                      
                      image_link_containers.forEach( function ( image_link_container ) {
                          switch ( next_size ) {
                              case 'fit-width' :
                                  image_link_container.style.width = 'auto';
                                  image_link_container.style.height = 'auto';
                                  break;
                              
                              case 'full' :
                                  image_link_container.style.width = width_max + 'px';
                                  image_link_container.style.height = 'auto';
                                  break;
                              
                              case 'fit-height' :
                                  image_link_container.style.width = 'auto';
                                  image_link_container.style.height = 'auto';
                                  break;
                              
                              case 'fit-window' :
                                  image_link_container.style.width = 'auto';
                                  image_link_container.style.height = 'auto';
                                  break;
                          }
                      } );
                      
                      adjust_last_image_link_container();
                      
                      set_help_label( help, OPTIONS.HELP_OVERLAY_SHORTCUT_SIZE + OPTIONS[ help_image_size_types[ next_size ] ] );
                      
                      image_size = next_size;
                      image_overlay_container.setAttribute( 'data-image-size', next_size ); // for the carousel's css
                      
                      fire_event( image_overlay_container, 'lock-mouseover' ); // current 要素を変更しないようにロックしておく
                      
                      setTimeout( function () {
                          switch ( image_size ) {
                              case 'fit-height' :
                                  fire_event( image_overlay_container, 'image-fit-height' );
                                  break;
                              
                              case 'fit-window' :
                                  fire_event( image_overlay_container, 'image-fit-window' );
                                  break;
                          }
                          fire_event( image_overlay_container, 'scroll-to-horizontal-middle' );
                          fire_event( image_overlay_container, 'scroll-to-current-image-container' );
                      }, 100 );
                      
                      // fit right away, also while photos below are still loading: the viewer then opens with the
                      // clicked photo already in place (late photos are re-fitted as they arrive)
                      switch ( image_size ) {
                          case 'fit-height' :
                              fire_event( image_overlay_container, 'image-fit-height' );
                              break;

                          case 'fit-window' :
                              fire_event( image_overlay_container, 'image-fit-window' );
                              break;
                      }
                      
                      // the photos above changed their height too: go back to the current one before the browser paints,
                      // or another photo shows until the timer above runs (a carousel moves by transform, nothing shifts)
                      if ( ! is_carousel_view() ) {
                          fire_event( image_overlay_container, 'scroll-to-horizontal-middle' );
                          fire_event( image_overlay_container, 'jump-to-current-image-container' );
                      }
                      
                      localStorage[ SCRIPT_NAME + '_saved_image_size' ] = image_size;
                      
                  } // end of change_size()
                  
                  
                  function toggle_image_size( event ) {
                      if ( first_event ) {
                          first_event = false;
                          change_size( image_size );
                      }
                      else {
                          change_size( get_next_size( image_size ) );
                      }
                  } // end of toggle_image_size()
                  
                  return toggle_image_size;
              } )(); // end of toggle_image_size()
              
              
              var toggle_image_background_color = ( function () {
                  var image_background_color_types = {
                          'black' : 'white'
                      ,   'white' : 'black'
                      },
                      saved_background_color = localStorage[ SCRIPT_NAME + '_saved_background_color' ],
                      image_background_color = ( image_background_color_types[ saved_background_color ] ) ? saved_background_color : OPTIONS.DEFAULT_IMAGE_BACKGROUND_COLOR,
                      help = import_node( help_item_template );
                  
                  help.classList.add( 'help-toggle-bgcolor' );
                  
                  add_event( help, 'click', function ( event ) {
                      event.stopPropagation();
                      event.preventDefault();
                      
                      fire_event( image_overlay_container, 'toggle-image-background-color' );
                      
                      return false;
                  } );
                  
                  image_overlay_shortcut_help.appendChild( help );
                  
                  function change_background_color( background_color ) {
                      image_overlay_container.style.background = ( background_color == 'black' ) ? 'rgba( 0, 0, 0, 0.8 )' : 'rgba( 255, 255, 255, 0.8 )';
                      
                      to_array( image_overlay_image_container.querySelectorAll( 'img.original-image' ) ).forEach( function ( img ) {
                          img.style.background = background_color;
                      } );
                      
                      set_help_label( help, OPTIONS.HELP_OVERLAY_SHORTCUT_BGCOLOR + OPTIONS[ ( background_color == 'black' ) ? 'HELP_OVERLAY_SHORTCUT_BGCOLOR_BLACK' : 'HELP_OVERLAY_SHORTCUT_BGCOLOR_WHITE' ] );
                      
                      image_background_color = background_color;
                      
                      localStorage[ SCRIPT_NAME + '_saved_background_color' ] = image_background_color;
                  } // end of change_help()
                  
                  change_background_color( image_background_color );
                  
                  function toggle_image_background_color( event ) {
                      change_background_color( image_background_color_types[ image_background_color ] );
                  } // end of toggle_image_background_color()
                  
                  return toggle_image_background_color;
              } )(); // end of toggle_image_background_color()
              
              
              event_list.push( { element : image_overlay_close_link, name : 'click', func : close_image_overlay_container } );
              event_list.push( { element : image_overlay_header, name : 'click', func : close_image_overlay_container } );
              event_list.push( { element : image_overlay_container, name : 'toggle-image-size', func : toggle_image_size } );
              event_list.push( { element : image_overlay_container, name : 'toggle-image-background-color', func : toggle_image_background_color } );
              add_events();
              
              html_style.overflowX = 'hidden';
              html_style.overflowY = 'hidden';
              image_overlay_header_style.display = 'block';
              image_overlay_loading_style.display = 'block';
              image_overlay_container_style.display = 'block';
              
              image_overlay_drag_scroll.start();
              
          } // end of show_overlay()
          
          
          function open_page( img_urls, tweet_url, title ) {
              var is_complete = false,
                  child_window_name = '_blank';
              
              if ( tweet_url ) {
                  // window名定義 (同一ツイートのページについては、複数開かないようにする)
                  child_window_name = SCRIPT_NAME + '_' + tweet_url.replace(/^.*\/(\d+)$/, '$1' );
                  
                  if ( opened_name_map[ child_window_name ] ) {
                      opened_name_map[ child_window_name ].close(); // 前面に出すため、同じ名前の window が開いていたら、一度閉じて開きなおす(※ window.focus()ではタブは前面に出てこない)
                      // TODO: Firefox(Greasemonkey) の場合には、これでも前面に出てこない場合有り(違うタブのタイムラインから、同一ツイートに対して操作した場合等)
                  }
              }
              
              var child_window = w.open( 'about:blank', child_window_name ),
                  child_document;
              
              opened_name_map[ child_window_name ] = child_window;
              
              function page_onload() {
                  if ( is_complete ) {
                      return;
                  }
                  
                  try {
                      child_document = child_window.document;
                  }
                  catch ( error ) {
                      log_error( 'cannot access document of child-window ', error );
                      // TODO: Firefox 68.0.1 では 「DOMException: "Permission denied to access property "document" on cross-origin object"」となってアクセスできない
                      return;
                  }
                  
                  try {
                      child_document.open();
                      child_document.write( '<head></head><body></body>' );
                      child_document.close();
                  }
                  catch ( error ) {
                      //log_error( error ); // Firefox 43.0.4 (Greasemonkey): SecurityError: The operation is insecure.
                      // ※ Firefox(Greasemonkey) の場合、child_document.open() が SecurityError となってしまう
                      //    また、load された時点で、既に '<head></head><body></body>' になっている模様
                  }
                  
                  var head = child_document.querySelector( 'head' ),
                      body = child_document.querySelector( 'body' ),
                      title_node = child_document.createElement( 'title' ),
                      title_text = OPTIONS.TITLE_PREFIX + ( ( title ) ? title : '' );
                  
                  body.style.background = '#f5f8fa';
                  
                  clear_node( title_node );
                  title_node.appendChild( child_document.createTextNode( title_text ) );
                  head.appendChild( title_node );
                  
                  if ( tweet_url ) {
                      var link = import_node( link_template, child_document ),
                          header = import_node( header_template, child_document );
                      
                      link.href = tweet_url;
                      link.appendChild( child_document.createTextNode( OPTIONS.TWEET_LINK_TEXT ) );
                      header.style.cssFloat = 'right';
                      header.appendChild( link );
                      body.appendChild( header );
                  }
                  
                  add_images_to_page( img_urls, tweet_url, body, { document : child_document } );
                  
                  child_window.focus();
                  
                  is_complete = true;
              }
              
              if ( is_firefox() ) {
                  // TODO: Firefox(Greasemonkey) で window.open() した後 document を書きかえるまでにウェイトをおかないとうまく行かない
                  
                  // TODO: ページが load された後でも書き換えがうまくいかない場合がある
                  // - 一瞬書き換え結果の表示がされた後、空の("<head></head><body></body>"だけの)HTMLになったり、titleだけが書き換わった状態になったりする
                  // - 元のページが固まってしまう場合がある
                  // - Firefoxを再起動すると解消されたりと、結果が安定しない
                  //add_event( child_window, 'load', function ( event ) {
                  //    page_onload();
                  //} );
                  
                  setTimeout( function () {
                      page_onload();
                  }, OPTIONS.WAIT_AFTER_OPENPAGE );
              }
              else {
                  page_onload();
              }
              
          } // end of open_page()
          
          
          function add_open_button( tweet ) {
              var tweet_container,
                  gallery,
                  old_button;
              
              
              function remove_old_button( old_button ) {
                  if ( ! old_button ) {
                      return;
                  }
                  fire_event( old_button, 'remove-all-image-events' );
                  if ( ! old_button.classList.contains( 'removed' ) ) {
                      old_button.classList.add( 'removed' );
                  }
                  if ( old_button.parentNode ) {
                      old_button.parentNode.removeChild( old_button );
                  }
                  old_button = null;
              } // end of remove_old_button()
              
              
              function get_img_number( img_object ) {
                  var number,
                      offset;
                  
                  try {
                      if ( is_new_x_client() ) {
                          // quoted photos after the post's own ones (a post can have up to 20)
                          number = parseInt( get_photo_link_on_new_x_client( img_object ).href.replace( /^.*\/photo\//, '' ), 10 );
                          return ( ( img_object.closest( 'article' ) === tweet ) ? 0 : 100 ) + number;
                      }
                      number = parseInt( search_ancestor_by_attribute( img_object, 'href' ).href.replace( /^.*\/photo\//, '' ), 10 );
                      if ( is_react_page() ) {
                          //offset = ( search_ancestor_by_attribute( img_object, 'role', 'blockquote' ) ) ? 10 : 0;
                          offset = img_object.closest( 'div[role="link"], [role="blockquote"]' ) ? 10 : 0;
                      }
                      else {
                          offset = ( search_ancestor( img_object, [ 'js-quote-detail', 'quoted-tweet' ] ) ) ? 10 : 0;
                      }
                      return offset + number;
                  }
                  catch ( error ) {
                      return 0;
                  }
              } // end of get_img_number()
              
              
              function get_img_objects( container ) {
                  var img_objects = [];

                  if ( is_new_x_client() ) {
                      // the photo next to each photo link (alt texts and labels are not reliable: real descriptions / localized)
                      img_objects = to_array( container.querySelectorAll( NEW_X_PHOTO_LINK_SELECTOR ) ).map( get_img_of_photo_link_on_new_x_client ).filter( ( img_object ) => {
                          return img_object && ( OPTIONS.SHOW_IMAGES_OF_QUOTE_TWEET || ( img_object.closest( 'article' ) === container ) );
                      } );
                      img_objects = img_objects.map( ( img_object ) => [ get_img_number( img_object ), img_object ] ).sort( ( a, b ) => a[ 0 ] - b[ 0 ] ).map( ( entry ) => entry[ 1 ] );
                  }
                  else if ( is_react_page() ) {
                      img_objects = to_array( container.querySelectorAll( 'div[aria-label] > img[src*="//pbs.twimg.com/media/"]' ) ).filter( ( img_object ) => {
                          if ( OPTIONS.SHOW_IMAGES_OF_QUOTE_TWEET ) {
                              return true;
                          }
                          else {
                              // 引用ツイート中の画像は対象としない
                              //return ( ! search_ancestor_by_attribute( img_object, 'role', 'blockquote' ) );
                              return ( ! img_object.closest( 'div[role="link"], [role="blockquote"]' ) );
                          }
                      } );
                      img_objects = img_objects.map( ( img_object ) => [ get_img_number( img_object ), img_object ] ).sort( ( a, b ) => a[ 0 ] - b[ 0 ] ).map( ( entry ) => entry[ 1 ] );
                  }
                  else {
                      img_objects = to_array( container.querySelectorAll( '.AdaptiveMedia-photoContainer img, a.js-media-image-link img.media-img, div.js-media > div:not(.is-video) a.js-media-image-link[rel="mediaPreview"], .QuoteTweet .js-quote-photo > img' ) ).filter( ( img_object ) => {
                          if ( OPTIONS.SHOW_IMAGES_OF_QUOTE_TWEET ) {
                              return true;
                          }
                          else {
                              return ( ! search_ancestor( img_object, [ 'js-quote-detail', 'quoted-tweet', 'js-quote-photo' ] ) ); // 引用ツイート中の画像は対象としない
                          }
                      } );
                  }
                  return img_objects;
              } // end of get_img_objects()
              
              
              function get_img_url_from_background( element ) {
                  var bgimage = element.style.backgroundImage;
                  
                  if ( ! bgimage || ! bgimage.match( /url\(['"\s]*(.*?)['"\s]*\)/ ) ) {
                      return null;
                  }
                  return RegExp.$1;
              } // end of get_img_url_from_background()
              
              
              function get_img_urls( img_objects ) {
                  var img_urls = [];
                  
                  to_array( img_objects ).forEach( function ( img ) {
                      var img_url;
                      
                      if ( img.src ) {
                          img_url = get_img_url_orig( img.src );
                          
                          if ( OPTIONS.SWAP_IMAGE_URL ) {
                              ( async () => {
                                  img.setAttribute( 'src', await find_valid_img_url( img_url ) );
                              } )();
                          }
                          img_urls.push( img_url );
                      }
                      else if ( img.href ) {
                          img_url = normalize_img_url( img.getAttribute( 'data-original-url' ) || get_img_url_from_background( img ) || img.href );
                          
                          if ( img_url && /\.(?:jpg|png|gif|webp)/.test( img_url ) ) {
                              img_url = get_img_url_orig( img_url );
                              if ( OPTIONS.SWAP_IMAGE_URL ) {
                                  ( async () => {
                                      img.setAttribute( 'href', await find_valid_img_url( img_url ) );
                                  } )();
                              }
                              img_urls.push( img_url );
                          }
                      }
                  } );
                  
                  return img_urls;
              } // end of get_img_urls()
              
              
              tweet_container = tweet;
              
              if ( is_react_page() ) {
                  // TODO: React 版 Twitter の Gallery 表示には未対応
                  //gallery = d.querySelector( '[aria-labelledby="modal-header"]' );
              }
              else {
                  gallery = search_ancestor( tweet, [ 'Gallery', 'js-modal-panel' ] );
              }
              
              if ( gallery ) {
                  old_button = gallery.querySelector( '.' + button_container_classname );
                  remove_old_button( old_button );
                  old_button = null;
              }
              
              old_button = tweet_container.querySelector( '.' + button_container_classname );
              
              if ( ! is_react_page() ) {
                  remove_old_button( old_button );
              }
              
              var source_container = tweet_container,
                  all_img_objects = get_img_objects( source_container ),
                  gallery_media = ( gallery ) ? gallery.querySelector( '.Gallery-media, .js-embeditem' ) : null,
                  img_objects = ( gallery_media ) ? gallery_media.querySelectorAll( 'img.media-image, img.media-img, a.med-origlink[href^="https://ton.twitter.com"]' ) : null,
                  action_list = ( gallery_media ) ? gallery_media.querySelector( '.js-media-preview-container' ) : null,
                  img_urls = [],
                  all_img_urls = [];
              
              if ( is_new_x_client() ) {
                  // the post's own action bar (reply / repost / like ...), not the one of a nested post. x makes it a role=group only
                  // once the post has a reply, repost or like, before that it is a plain div around the buttons
                  const
                      reply_button = [ ... tweet.querySelectorAll( '[data-engagement-action="reply"]' ) ].find( ( element ) => element.closest( 'article' ) === tweet ),
                      group = reply_button && reply_button.closest( '[role="group"]' );

                  action_list = ( group && tweet.contains( group ) ) ? group : ( reply_button ? reply_button.parentElement : null );
              }
              else if ( is_react_page() ) {
                  if ( ! action_list ) {
                      if ( is_tweet_detail_on_react_twitter( tweet ) ) {
                          // Opened post: use its action bar (reply / repost / like ...) like on the timeline
                          action_list = [ ... tweet_container.querySelectorAll( '[role="group"]' ) ].find( group => group.querySelector( '[data-testid="reply"]' ) ) || null;
                          if ( action_list ) {
                              if ( OPTIONS.DISPLAY_ORIGINAL_BUTTONS ) {
                                  action_list.style.maxWidth = 'initial';
                              }
                          }
                          else {
                              action_list = get_tweet_link_on_react_twitter( tweet );
                              if ( action_list ) {
                                  action_list = action_list.parentNode;
                              }
                          }
                      }
                      else {
                          action_list = tweet_container.querySelector( '[role="group"]' );
                          if ( action_list ) {
                              if ( OPTIONS.DISPLAY_ORIGINAL_BUTTONS ) {
                                  action_list.style.maxWidth = 'initial';
                              }
                          }
                      }
                  }
              }
              else {
                  action_list = ( action_list ) ? action_list : tweet_container.querySelector( '.ProfileTweet-actionList, footer' );
              }
              img_objects = ( img_objects && ( 0 < img_objects.length ) ) ? img_objects : all_img_objects;
              if ( ( img_objects.length <= 0 ) || ( ! action_list ) ) {
                  return null;
              }
              
              if ( is_react_page() && old_button ) {
                  // checked on every page scan: return before any url, react or network work when nothing changed
                  if ( old_button.getAttribute( 'data-image-number' ) == img_objects.length ) {
                      return null;
                  }
                  remove_old_button( old_button );
                  old_button = null;
              }
              
              img_urls = get_img_urls( img_objects );
              all_img_urls = get_img_urls( all_img_objects );
              
              if ( img_urls.length <= 0 ) {
                  return null;
              }
              
              if ( all_img_urls.length < img_urls.length ) {
                  all_img_urls = img_urls.slice( 0 );
              }
              
              if ( is_react_page() && ( ! gallery ) ) {
                  // [2026-11] posts can have up to 20 photos, but only a few thumbnails are rendered → complete the list from the post data
                  const add_missing_photos = ( full_urls ) => {
                      if ( full_urls.length <= 0 ) {
                          return;
                      }
                      const merged_urls = merge_photo_urls( full_urls, img_urls );
                      if ( img_urls.length < merged_urls.length ) {
                          img_urls.splice( 0, img_urls.length, ...merged_urls ); // in place: the click handler reads these arrays later
                      }
                      if ( all_img_urls.length < merged_urls.length ) {
                          all_img_urls.splice( 0, all_img_urls.length, ...merged_urls );
                      }
                  };

                  if ( is_new_x_client() ) {
                      // each post (own / quoted) has its own media list on its photos
                      const
                          levels = [ img_objects.filter( ( img_object ) => img_object.closest( 'article' ) === tweet ), img_objects.filter( ( img_object ) => img_object.closest( 'article' ) !== tweet ) ].filter( ( level ) => 0 < level.length ),
                          level_urls = levels.map( ( level ) => get_photo_urls_from_new_x_client( level[ 0 ] ) );

                      if ( level_urls.some( ( urls ) => 0 < urls.length ) ) {
                          add_missing_photos( [].concat( ... levels.map( ( level, index ) => merge_photo_urls( level_urls[ index ], level.map( ( img_object ) => get_img_url_orig( img_object.src ) ) ) ) ) );
                      }
                  }
                  else {
                      add_missing_photos( get_photo_urls_from_react( tweet ) );
                  }
              }

              var button_container = button_container_template.cloneNode( true ),
                  button = button_container.querySelector( 'button' );
              
              if ( is_react_page() ) {
                  button_container.setAttribute( 'data-image-number', img_objects.length );
                  button_container.style.cssFloat = 'right';
                  button.title = button_container.getAttribute( 'data-original-title' );
              }
              
              if ( ! OPTIONS.DISPLAY_ORIGINAL_BUTTONS ) {
                  button_container.style.display = 'none';
              }
              
              add_event( button, 'click', function ( event ) {
                  event.stopPropagation();
                  if ( event.detail ) {
                      button.blur(); // mouse click: don't keep the hover/focus highlight after the viewer closes
                  }
                  
                  const
                      button_loading_container_style = button.querySelector( '.loading' ).style,
                      alt_key_pushed = event.altKey || ( button.getAttribute( 'data-event-alt-key' ) == 'yes' ),
                      ctrl_key_pushed = event.ctrlKey || ( button.getAttribute( 'data-event-ctrl-key' ) == 'yes' ),
                      shift_key_pushed = event.shiftKey || ( button.getAttribute( 'data-event-shift-key' ) == 'yes' );
                  
                  let
                      focused_img_url = button.getAttribute( 'data-target-img-url' ),
                      target_img_urls = img_urls.slice( 0 ),
                      target_all_img_urls = all_img_urls.slice( 0 );
                  
                  if ( focused_img_url ) {
                      // the clicked thumbnail and the post data can name the same photo differently (format=webp vs .jpg): match by media id
                      focused_img_url = img_urls.find( ( img_url ) => get_media_id( img_url ) == get_media_id( focused_img_url ) ) || focused_img_url;
                  }
                  
                  button_loading_container_style.display = 'block';
                  
                  button.removeAttribute( 'data-target-img-url' );
                  button.removeAttribute( 'data-event-alt-key' );
                  button.removeAttribute( 'data-event-ctrl-key' );
                  button.removeAttribute( 'data-event-shift-key' );
                  
                  // Determine action
                  var action = OPTIONS.DEFAULT_ACTION_ON_CLICK_EVENT;
                  if ( shift_key_pushed ) {
                      action = OPTIONS.DEFAULT_ACTION_ON_SHIFT_CLICK_EVENT;
                  }
                  else if ( alt_key_pushed ) {
                      action = OPTIONS.DEFAULT_ACTION_ON_ALT_CLICK_EVENT;
                  }

                  if (! ['display_one', 'display_all', 'download_all', 'download_one', 'download_zip', 'do_nothing'].includes( action ) ) {
                      action = 'display_one';
                  }

                  if ( action == 'do_nothing' ) {
                      button_loading_container_style.display = 'none';
                      return;
                  }

                  // TODO: Too many duplicated code, refactoring needed
                  if ( action == 'download_zip' ) {
                      ( async () => {
                          // Validate all image URLs first
                          for ( let ci = 0; ci < target_img_urls.length; ci ++ ) {
                              target_img_urls[ ci ] = await find_valid_img_url( target_img_urls[ ci ] );
                          }
                          
                          var tweet_link,
                              tweet_url,
                              fullname_container,
                              fullname,
                              username_container,
                              username,
                              timestamp_container,
                              timestamp_ms;
                          
                          // Extract Tweet Info
                          if ( is_react_page() ) {
                              tweet_link = get_tweet_link_on_react_twitter( tweet );
                              tweet_url = tweet_link && tweet_link.href;
                              
                              if ( ! tweet_url ) {
                                  try {
                                      tweet_url = tweet.querySelector( 'a[role="link"][href$="/photo/1"]' ).href.replace( /\/photo\/1$/, '' );
                                  }
                                  catch ( error ) {
                                      log_error( 'cannot find tweet_url in tweet element', tweet );
                                  }
                              }
                              
                              if ( is_new_x_client() ) {
                                  ( { fullname, username } = get_author_on_new_x_client( tweet ) );
                              }
                              else {
                                  fullname_container = tweet.querySelector( 'a[role="link"] [dir="auto"] > span' );
                                  fullname = ( fullname_container ) ? get_text_from_element( fullname_container ).trim() : '';
                                  username_container = ( fullname_container ) ? search_ancestor_by_attribute( fullname_container, 'role', 'link' ) : null;
                                  username = ( username_container ) ? new URL( username_container.href ).pathname.replace( /^\//, '' ) : '';
                              }
                          }
                          else {
                              tweet_link = tweet.querySelector( 'a[rel="url"][href^="https://twitter.com/"],a[rel="url"][href^="/"]' );
                              tweet_url = tweet.getAttribute( 'data-permalink-path' ) || ( tweet_link && tweet_link.href );
                              
                              fullname_container = tweet.querySelector( '.fullname' );
                              fullname = ( fullname_container ) ? get_text_from_element( fullname_container ).trim() : '';
                              username_container = tweet.querySelector( '.username' );
                              username = ( username_container ) ? username_container.textContent.trim() : '';
                          }
                          
                          timestamp_container = tweet.querySelector( '*[data-time-ms], time[data-time]' );
                          timestamp_ms = ( timestamp_container ) ? ( timestamp_container.getAttribute( 'data-time-ms' ) || timestamp_container.getAttribute( 'data-time' ) ) : '';

                          if ( ! tweet_url ) {
                               button_loading_container_style.display = 'none';
                               return;
                          }

                          var tweet_info = {
                              url : tweet_url,
                              fullname : fullname,
                              username : username,
                              timestamp_ms : timestamp_ms,
                              img_urls : target_img_urls,
                              title : '' // title will be fetched in download_zip if needed
                          };

                          download_zip( JSON.stringify( tweet_info ) );
                          
                          button_loading_container_style.display = 'none';
                      } )();
                      
                      return false;
                  }

                  if ( action == 'download_all' || action == 'download_one' ) {
                      ( async () => {
                           // Determine which URLs to download
                          var urls_to_download = target_img_urls;
                          if ( action == 'download_one' ) {
                              if ( focused_img_url ) {
                                  urls_to_download = [ focused_img_url ];
                              }
                          }

                          // Validate image URLs first
                          for ( let ci = 0; ci < urls_to_download.length; ci ++ ) {
                              urls_to_download[ ci ] = await find_valid_img_url( urls_to_download[ ci ] );
                          }
                          
                          // Get tweet URL for filename prefix
                          var tweet_link,
                              tweet_url;
                          
                          if ( is_react_page() ) {
                              tweet_link = get_tweet_link_on_react_twitter( tweet );
                              tweet_url = tweet_link && tweet_link.href;
                              if ( ! tweet_url ) {
                                  try {
                                      tweet_url = tweet.querySelector( 'a[role="link"][href$="/photo/1"]' ).href.replace( /\/photo\/1$/, '' );
                                  }
                                  catch ( error ) {
                                      log_error( 'cannot find tweet_url in tweet element', tweet );
                                  }
                              }
                          }
                          else {
                              tweet_link = tweet.querySelector( 'a[rel="url"][href^="https://twitter.com/"],a[rel="url"][href^="/"]' );
                              tweet_url = tweet.getAttribute( 'data-permalink-path' ) || ( tweet_link && tweet_link.href );
                          }
                          
                          var filename_prefix = tweet_url ? get_filename_prefix( tweet_url ) : '';
                          
                          var failed_img_urls = [];
                          
                          // Download all images sequentially
                          async function download_single_image( img_url, index ) {
                              return new Promise( ( resolve, reject ) => {
                                  var img_filename = filename_prefix ? 
                                      ( filename_prefix + '-img' + ( index + 1 ) + '.' + get_img_extension( img_url ) ) :
                                      get_img_filename( img_url );
                                  
                                  if ( typeof GM_xmlhttpRequest == 'function' ) {
                                      GM_xmlhttpRequest( {
                                          method : 'GET',
                                          url : img_url,
                                          responseType : 'blob',
                                          onload : function ( response ) {
                                              if ( ( 200 <= response.status ) && ( response.status < 300 ) ) {
                                                  save_blob( img_filename, response.response );
                                              }
                                              else {
                                                  log_error( 'Download failure:', img_url, img_filename, response.status, response.statusText );
                                                  failed_img_urls.push( img_url );
                                              }
                                              resolve();
                                          },
                                          onerror : function ( response ) {
                                              log_error( 'Download failure:', img_url, img_filename, response.status, response.statusText );
                                              failed_img_urls.push( img_url );
                                              resolve(); // Continue even on error
                                          }
                                      } );
                                  }
                                  else {
                                      fetch( img_url )
                                      .then( response => response.blob() )
                                      .then( blob => {
                                          save_blob( img_filename, blob );
                                          resolve();
                                      } )
                                      .catch( error => {
                                          log_error( 'Download failure:', img_url, img_filename, error );
                                          failed_img_urls.push( img_url );
                                          resolve(); // Continue even on error
                                      } );
                                  }
                              } );
                          }
                          
                          // Download images one by one
                          for ( let ci = 0; ci < urls_to_download.length; ci ++ ) {
                              var index = ( action == 'download_one' && focused_img_url ) 
                                          ? target_img_urls.indexOf( focused_img_url ) 
                                          : ci;
                              if ( index < 0 ) index = 0;

                              await download_single_image( urls_to_download[ ci ], index );
                          }
                          
                          button_loading_container_style.display = 'none';
                          alert_failed_downloads( failed_img_urls );
                      } )();
                      
                      return false;
                  }
                  
                  if ( action == 'display_all' ) {
                      ( async () => {
                          // Open the viewer right away. (Before, every photo was downloaded one by one here just to
                          // check its format, so a 20-photo post showed nothing until all 20 were loaded.)
                          // The viewer now falls back to another format per photo only if one fails to load.

                          var tweet_link,
                              tweet_url,
                              tweet_text,
                              title,
                              article;
                          
                          if ( is_react_page() ) {
                              tweet_link = get_tweet_link_on_react_twitter( tweet );
                              tweet_url = tweet_link && tweet_link.href;
                              if ( ! tweet_url ) {
                                  try {
                                      tweet_url = tweet.querySelector( 'a[role="link"][href$="/photo/1"]' ).href.replace( /\/photo\/1$/, '' );
                                  }
                                  catch ( error ) {
                                      log_error( 'cannot find tweet_url in tweet element', tweet );
                                  }
                              }
                              //tweet_text = tweet.querySelector( 'div[lang][dir="auto"] > span' );
                              tweet_text = tweet.querySelector( 'div[lang][dir="auto"]' );
                              if ( ! tweet_text ) {
                                  article = search_ancestor_by_attribute( tweet, 'role', 'article' );
                                  
                                  if ( article ) {
                                      //tweet_text = tweet.querySelector( 'div[lang][dir="auto"] > span' );
                                      tweet_text = tweet.querySelector( 'div[lang][dir="auto"]' );
                                  }
                              }
                          }
                          else {
                              tweet_link = tweet.querySelector( 'a[rel="url"][href^="https://twitter.com/"],a[rel="url"][href^="/"]' );
                              tweet_url = tweet.getAttribute( 'data-permalink-path' ) || ( tweet_link && tweet_link.href );
                              tweet_text = tweet.querySelector( '.tweet-text,.js-tweet-text' );
                          }
                          //title = ( tweet_text ) ? ( ( tweet_text.innerText !== undefined ) ? tweet_text.innerText : tweet_text.textContent ) : '';
                          title = ( tweet_text ) ? get_text_from_element( tweet_text ).trim() : '';
                          
                          button_loading_container_style.display = 'none';
                          
                          if ( OPTIONS.DISPLAY_OVERLAY ) {
                              // TODO: Firefox 68.0.1 では about:blank の document が「DOMException: "Permission denied to access property "document" on cross-origin object"」となってアクセス不可のため、常にオーバーレイ表示
                              show_overlay( target_img_urls, tweet_url, title, focused_img_url, tweet, target_all_img_urls );
                          }
                          else {
                              open_page( ( focused_img_url ) ? [ focused_img_url ] : target_img_urls, tweet_url, title );
                          }
                      } )();

                      return false;
                  }
                  
                  if ( action == 'display_one' ) {
                      // [覚書] find_valid_img_url()してから画像を開くとボタンを押してから開くまでに顕著なタイムラグが出てしまう
                      // →ひとまずformat=webpだけはname=4096x4096で開いておき、開いた先でname=origにリダイレクト
                      if ( focused_img_url ) {
                          target_img_urls = [ focused_img_url ];
                      }
                      target_img_urls = target_img_urls.map( ( target_img_url ) => {
                          if ( get_img_extension( target_img_url ) == 'webp' ) {
                              target_img_url = target_img_url.replace( /name=orig/, 'name=4096x4096' ); // webpでもname=4096x4096ならば404にならずに開ける模様
                          }
                          return target_img_url;
                      } );
                      
                      var window_name = '_blank';
                      
                      // TODO: 順に開くと最後の画像タブがアクティブになってしまう
                      {
                          // 逆順にして、最初の画像がアクティブになるようにする
                          target_img_urls.reverse();
                          target_img_urls.forEach( function ( img_url, index ) {
                              w.open( img_url, '_blank' );
                          } );
                      }
                      button_loading_container_style.display = 'none';

                      return false;
                  }
                  return false;
              } );
              
              
              function insert_button( event ) {
                  if ( action_list.querySelector( '.' + button_container_classname ) ) {
                      // TODO: タイミングによっては、ボタンが二重に表示されてしまう不具合対策
                      return;
                  }
                  button_container.classList.remove( 'removed' );
                  
                  {
                      var action_more = action_list.querySelector( '.ProfileTweet-action--more' );
                      
                      if ( action_more ) {
                          // 操作性のため、「その他」メニュー("float:right;"指定)よりも左側に挿入
                          action_list.insertBefore( button_container, action_more );
                      }
                      else if ( insert_after_share() ) {
                          match_share_look();
                      }
                      else {
                          action_list.appendChild( button_container );
                          
                          if ( is_react_twitter() ) {
                              var previous_element = button_container.previousSibling;
                              
                              if ( previous_element ) {
                                  if ( ( previous_element.tagName == 'A' ) && ( previous_element.getAttribute( 'role' ) == 'link' ) ) {
                                      button.style.marginLeft = '8px';
                                  }
                                  else if ( previous_element.querySelector( 'svg' ) ) {
                                      button.style.marginLeft = '16px';
                                  }
                              }
                          }
                      }
                  }
              } // end of insert_button()
              
              function get_share_button() {
                  return [ ... action_list.querySelectorAll( '[data-engagement-action="share"], [data-testid="share"], button[aria-haspopup="menu"]' ) ].find( ( element ) => {
                      return element.matches( '[data-engagement-action="share"], [data-testid="share"]' ) || ( ( ! element.closest( '[data-engagement-action]' ) ) && ( ! /retweet|caret/i.test( element.getAttribute( 'data-testid' ) || '' ) ) );
                  } ) || null;
              } // end of get_share_button()
              
              function insert_after_share() {
                  // shared order of the author's scripts: share, download (xsave), copy embed link (xembed), open image (this)
                  var share = get_share_button(),
                      slot = share && [ ... action_list.children ].find( ( child ) => child.contains( share ) );
                  
                  if ( ! slot ) {
                      return false;
                  }
                  while ( slot.nextElementSibling && slot.nextElementSibling.matches( '.xt-save-btn, .xt-embed-btn, .xsave-btn, .xembed-btn' ) ) {
                      slot = slot.nextElementSibling;
                  }
                  slot.after( button_container );
                  return true;
              } // end of insert_after_share()
              
              function match_share_look() {
                  // size, hit area and colour from x's own share button, so light, dim and dark all match
                  var share = get_share_button(),
                      icon = share && share.querySelector( 'svg' ),
                      size = icon && icon.getBoundingClientRect().width;
                  
                  if ( ! size ) {
                      return;
                  }
                  var box = share.getBoundingClientRect().height;
                  
                  button.style.setProperty( '--' + SCRIPT_NAME + '-size', size + 'px' );
                  if ( size < box ) {
                      button.style.setProperty( '--' + SCRIPT_NAME + '-box', box + 'px' );
                  }
                  button.style.setProperty( '--' + SCRIPT_NAME + '-color', getComputedStyle( icon ).color );
              } // end of match_share_look()
              
              add_event( button_container, 'reinsert', insert_button );
              
              if ( OPTIONS.OVERRIDE_CLICK_EVENT ) {
                  if ( gallery_media ) {
                      // TODO: ナビが覆いかぶさっている(z-index:1)ため、手前に出して画像クリックイベントの方を優先化しているが、もっとスマートな方法は無いか？
                      //gallery_media.style.zIndex = 10;
                      //gallery_media.style.pointerEvents = 'none';
                      // →この設定だと、.Gallery-media を上に持ってくると、.GalleryTweet が隠れてしまう(マウスオーバしても表示されない)
                      
                      // 画像クリック用に、前後(prev/next)移動用のクリック範囲を絞って、真ん中を開けておく
                      gallery_media.style.cursor = 'pointer';
                      var nav_next = gallery_media.parentNode.querySelector( '.GalleryNav--next' );
                      if ( nav_next ) {
                          nav_next.style.width = '33%'; // 67% → 33% (画像クリック用に真ん中を空けておく）
                      }
                  }
                  
                  to_array( img_objects ).forEach( function ( img ) {
                      if ( img.classList.contains( SCRIPT_NAME + '_touched' ) ) {
                          fire_event( img, 'remove-image-events' );
                      }
                      
                      var open_target_image = ( function () {
                          var lock_event = false;
                          
                          function open_target_image( event ) {
                              if ( lock_event ) {
                                  lock_event = false;
                                  return;
                              }
                              
                              if ( ! is_click_place_enabled( img ) ) {
                                  // this place is switched off in the settings: x handles the click
                                  return;
                              }
                              
                              if ( ( event.shiftKey && event.altKey ) || event.ctrlKey ) {
                                  if ( is_new_x_client() ) {
                                      // the click is on x's own photo link: just let it through
                                      return;
                                  }
                                  // [Alt] / [option] キー押下時には、デフォルト動作を実施
                                  lock_event = true;
                                  event.preventDefault();
                                  img.click();
                                  return;
                              }
                              
                              event.stopPropagation();
                              event.preventDefault();
                              
                              button.setAttribute( 'data-event-alt-key', event.altKey ? 'yes' : 'no' );
                              button.setAttribute( 'data-event-ctrl-key', event.ctrlKey ? 'yes' : 'no' );
                              button.setAttribute( 'data-event-shift-key', event.shiftKey ? 'yes' : 'no' );
                              
                              if ( img.src ) {
                                  button.setAttribute( 'data-target-img-url', get_img_url_orig( img.src ) );
                                  button.click();
                              }
                              else if ( img.href ) {
                                  var img_url = normalize_img_url( img.getAttribute( 'data-original-url' ) || get_img_url_from_background( img ) || img.href );
                                  
                                  if ( img_url && /\.(?:jpg|png|gif|webp)/.test( img_url ) ) {
                                      button.setAttribute( 'data-target-img-url', get_img_url_orig( img_url ) );
                                      button.click();
                                  }
                              }
                              
                              return false;
                          } // end of open_target_image()
                          
                          return open_target_image;
                      } )(); // end of open_target_image()
                      
                      
                      // new x client: the <img> is inert and covered by a photo link, so the link gets the click
                      var click_target = ( is_new_x_client() && get_photo_link_on_new_x_client( img ) ) || img;

                      function remove_image_events( event ) {
                          remove_event( img, 'remove-image-events', remove_image_events );
                          remove_event( click_target, 'click', open_target_image );
                          click_target.removeAttribute( 'data-twooi-click' );
                          img.classList.remove( SCRIPT_NAME + '_touched' );
                      } // end of remove_image_events()


                      if ( ! has_some_classes( img, 'med-origlink' ) ) {
                          add_event( click_target, 'click', open_target_image );
                          add_event( img, 'remove-image-events', remove_image_events );
                          click_target.setAttribute( 'data-twooi-click', '' ); // the photo-link fallback leaves these alone
                      }

                      if ( img.classList.contains( 'media-image' ) || ( is_react_page() && ( ! is_new_x_client() ) ) ) {
                          img.style.pointerEvents = 'auto';
                      }
                      
                      img.classList.add( SCRIPT_NAME + '_touched' );
                  } );
                  
                  
              }
              
              function remove_all_image_events( event ) {
                  to_array( img_objects ).forEach( function ( img ) {
                      fire_event( img, 'remove-image-events' );
                  } );
              } // end of remove_all_image_events()
              
              add_event( button_container, 'remove-all-image-events', remove_all_image_events );
              
              insert_button();
              
              return button_container;
          } // end of add_open_button()
          
          // the viewer, also for the photo-link fallback
          add_open_button.show_overlay = show_overlay;
          add_open_button.open_page = open_page;
          
          return add_open_button;
      } )(); // end of add_open_button()
      
      
      function check_tweets( node ) {
          if ( ( ! node ) || ( node.nodeType != 1 ) ) {
              return false;
          }
          
          var tweet_list = [];
          
          if ( is_new_x_client() ) {
              // top-level posts only (a quoted post is handled with the post that quotes it)
              tweet_list = to_array( node.querySelectorAll( 'article' ) ).filter( ( article ) => {
                  if ( article.parentElement && article.parentElement.closest( 'article' ) ) {
                      return false;
                  }
                  if ( ! article.querySelector( NEW_X_PHOTO_LINK_SELECTOR ) ) {
                      return false;
                  }
                  return ( !! add_open_button( article ) );
              } );

              log_debug( '*** added button number: ', tweet_list.length );
          }
          else {
              const
                 article_selector = 'div[data-testid="primaryColumn"] article[role="article"]';
                 
              tweet_list = to_array( node.querySelectorAll( article_selector ) ).filter( ( article ) => {
                  if ( ( ( article.getAttribute( 'data-testid' ) == 'tweet' ) || article.querySelector( 'div[data-testid="tweet"]' ) ) && article.querySelector( 'div[aria-label] > img' ) ) {
                      if ( ! article.querySelector( 'a[role="link"][href*="/photo/"]' ) ) {
                          return false;
                      }
                      return ( !! add_open_button( article ) );
                  }
                  return false;
              } );
              
              log_debug( '*** added button number: ', tweet_list.length );
          }
          
          log_debug(`tweet_list.length=${tweet_list.length}`);
          if ( tweet_list.length <= 0 ) {
              return false;
          }
          return true;
      } // end of check_tweets()
      
      
      function check_help_dialog( node ) {
          if ( ( ! node ) || ( node.nodeType != 1 ) ) {
              return false;
          }
          
          {
              if ( ! /^\/i\/keyboard_shortcuts/.test( location.pathname ) ) {
                  return false;
              }
              
              if ( is_new_x_client() ) {
                  return add_new_x_help_item();
              }
              
              var shortcut_parents = d.querySelectorAll( '[aria-labelledby="modal-header"] ul[role="list"]' );
              
              if ( shortcut_parents.length <= 0 ) {
                  return false;
              }
              
              var shortcut_parent = shortcut_parents[ shortcut_parents.length - 1 ];
              
              if ( shortcut_parent.querySelector( '.' + SCRIPT_NAME + '_key_help' ) ) {
                  return false;
              }
              
              //var shorcut_list = shortcut_parent.querySelectorAll( ':scope > div' );
              var shorcut_list = shortcut_parent.querySelectorAll( ':scope > li[role="listitem"]' );
              
              if ( shorcut_list.length < 1 ) {
                  return false;
              }
              
              var shortcut_container = shorcut_list[ shorcut_list.length - 1 ].cloneNode( true ),
                  shortcut_header = shortcut_container.firstChild,
                  shortcut_content_container = shortcut_container.lastChild,
                  shortcut_content = shortcut_content_container && shortcut_content_container.firstChild;
              
              if ( ( ! shortcut_header ) || ( ! shortcut_content ) ) {
                  return false; // x changed the dialog's markup
              }
              
              shortcut_container.classList.add( SCRIPT_NAME + '_key_help' );
              shortcut_container.setAttribute( 'aria-label', OPTIONS.HELP_KEYPRESS_DISPLAY_IMAGES + ': ' + OPTIONS.HELP_KEYCHAR_DISPLAY_IMAGES.toUpperCase() );
              
              while ( 1 < shortcut_content_container.childNodes.length ) {
                  shortcut_content_container.removeChild( shortcut_content_container.lastChild );
              }
              
              clear_node( shortcut_header );
              clear_node( shortcut_content );
              
              shortcut_header.appendChild( d.createTextNode( OPTIONS.HELP_KEYPRESS_DISPLAY_IMAGES ) );
              shortcut_content.appendChild( d.createTextNode( OPTIONS.HELP_KEYCHAR_DISPLAY_IMAGES.toUpperCase() ) );
              
              shortcut_parent.appendChild( shortcut_container );
          }
          
          return true;
          
          // new layout: x's list is "div > h3 + ul > li > (span label, kbd keys)" inside the modal.
          // clone x's last row so the hint looks native; skip if x's markup changed.
          function add_new_x_help_item() {
              const
                  lists = to_array( d.querySelectorAll( '[role="dialog"] ul, main ul' ) ).filter( ( ul ) => ul.querySelector( ':scope > li > kbd' ) );
              
              if ( lists.length <= 0 ) {
                  return false;
              }
              const list = lists[ lists.length - 1 ];
              
              if ( d.querySelector( '.' + SCRIPT_NAME + '_key_help' ) ) {
                  return false;
              }
              const
                  item = list.querySelector( ':scope > li:last-of-type' ).cloneNode( true ),
                  label = item.firstElementChild,
                  keys = item.querySelector( ':scope > kbd' );
              
              if ( ( ! label ) || ( label === keys ) || ( ! keys ) ) {
                  return false;
              }
              item.classList.add( SCRIPT_NAME + '_key_help' );
              item.removeAttribute( 'id' );
              label.textContent = OPTIONS.HELP_KEYPRESS_DISPLAY_IMAGES;
              keys.textContent = OPTIONS.HELP_KEYCHAR_DISPLAY_IMAGES.toUpperCase();
              list.appendChild( item );
              return true;
          } // end of add_new_x_help_item()
      } // end of check_help_dialog()
      
      
      function update_display_mode() {
          var mode = is_night_mode() ? 'true' : 'false';
          
          if ( d.body.getAttribute( 'data-nightmode' ) !== mode ) {
              d.body.setAttribute( 'data-nightmode', mode );
          }
      } // end of update_display_mode()
      
      
      function start_mutation_observer() {
          var react_check_scheduled = false,
              react_check_last = 0,
              REACT_CHECK_MIN_INTERVAL = 100, // ms: X mutates the DOM constantly; scan at most ~10x per second
              
              run_react_check = () => {
                  react_check_scheduled = false;
                  react_check_last = performance.now();
                  
                  if ( ! is_valid_url() ) {
                      return;
                  }
                  update_display_mode();
                  stop_observe();
                  try {
                      check_tweets( d.body );
                      check_help_dialog( d.body );
                  }
                  finally {
                      start_observe();
                  }
              },
              
              schedule_react_check = () => {
                  if ( react_check_scheduled ) {
                      return;
                  }
                  react_check_scheduled = true;
                  setTimeout( run_react_check, Math.max( 0, REACT_CHECK_MIN_INTERVAL - ( performance.now() - react_check_last ) ) );
              };
          
          var is_own_node = ( node ) => {
                  const element = ( node && ( node.nodeType == 1 ) ) ? node : ( node && node.parentElement );
                  return !! ( element && element.closest( '[id^="' + SCRIPT_NAME + '_"], .' + SCRIPT_NAME + 'Button' ) );
              },
              observer = new MutationObserver( function ( records ) {
                  // changes inside the script's own viewer / buttons need no page scan
                  if ( records.every( ( record ) => is_own_node( record.target ) ) ) {
                      return;
                  }
                  schedule_react_check();
              } ),
              
              start_observe = () => observer.observe( d.body, { childList : true, subtree : true } ),
              
              stop_observe = () => observer.disconnect();
          
          start_observe();
          
      } // end of start_mutation_observer()
      
      
      function get_visible_overlay_container() {
          var image_overlay_container = d.querySelector( '#' + SCRIPT_NAME + '_image_overlay_container' );
          
          return ( image_overlay_container && image_overlay_container.style.display != 'none' ) ? image_overlay_container : null;
          
      } // end of get_visible_overlay_container()
      
      
      function close_overlay() {
          var image_overlay_container = get_visible_overlay_container();
          
          if ( ! image_overlay_container ) {
              return false;
          }
          
          var image_overlay_close_link = d.querySelector( '#' + SCRIPT_NAME + '_image_overlay_header a.' + SCRIPT_NAME + '_close_overlay' );
              
          if ( ! image_overlay_close_link ) {
              return false;
          }
          
          image_overlay_close_link.click();
          
          return true;
      } // end of close_overlay()
      
      
      function view_images_on_keypress( event ) {
          if ( close_overlay() ) {
              event.stopPropagation();
              event.preventDefault();
              
              return false;
          }
          
          function get_button( ancestor ) {
              return ( ancestor ) ? ancestor.querySelector( '.' + SCRIPT_NAME + 'Button button' ) : null;
          } // end of get_button()
          
          // the first post with a button that is at least half on screen (or fills half of the screen), else the one
          // that shows most. x keeps posts above and below the screen in the page: those don't count.
          function get_post_on_screen( articles ) {
              var best = null,
                  best_height = 0;
              
              for ( const article of articles ) {
                  const
                      rect = article.getBoundingClientRect(),
                      height = Math.min( rect.bottom, w.innerHeight ) - Math.max( rect.top, 0 );
                  
                  if ( ( height <= best_height ) || ( ! get_button( article ) ) ) {
                      continue;
                  }
                  if ( Math.min( rect.height, w.innerHeight ) / 2 <= height ) {
                      return article;
                  }
                  best = article;
                  best_height = height;
              }
              return best;
          } // end of get_post_on_screen()
          
          var gallery,
              target_tweet,
              button;

          if ( is_new_x_client() ) {
              const
                  top_article = ( element ) => {
                      let article = element && element.closest( 'article' );
                      while ( article && article.parentElement && article.parentElement.closest( 'article' ) ) {
                          article = article.parentElement.closest( 'article' );
                      }
                      return article;
                  },
                  active_element = d.activeElement,
                  tweet_id = get_tweet_id_from_tweet_url( location.href ),
                  top_articles = to_array( d.querySelectorAll( 'article' ) ).filter( ( article ) => ! ( article.parentElement && article.parentElement.closest( 'article' ) ) );

              // 1. the focused post, 2. the opened post (status page), 3. the first post with a button on screen
              if ( active_element && ( active_element !== d.body ) ) {
                  target_tweet = top_article( active_element ) || top_article( active_element.querySelector( 'article' ) );
              }
              if ( ( ! get_button( target_tweet ) ) && tweet_id ) {
                  target_tweet = top_articles.find( ( article ) => {
                      const tweet_link = get_tweet_link_on_new_x_client( article );
                      return tweet_link && ( get_tweet_id_from_tweet_url( tweet_link.href ) == tweet_id ) && get_button( article );
                  } );
              }
              if ( ! get_button( target_tweet ) ) {
                  target_tweet = get_post_on_screen( top_articles );
              }
              button = get_button( target_tweet );

              // x's own layers (dialogs, menus, pickers) behave as without the script: while one is open, v doesn't reach
              // through it to a post underneath. x's photo viewer (/status/<id>/photo/N) shows the post v opens, so it stays.
              const x_layer = to_array( d.querySelectorAll( '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]' ) )
                  .find( ( layer ) => ( 0 < layer.getClientRects().length ) && ( ! layer.closest( '[id^="' + SCRIPT_NAME + '_"], [data-twooi-click]' ) ) );

              if ( x_layer && ( ! /\/status\/\d+\/(?:photo|video)\/\d+/.test( location.pathname ) ) && ! ( target_tweet && x_layer.contains( target_tweet ) ) ) {
                  return;
              }
          }
          else if ( is_react_twitter() ) {
              // TODO: React 版 Twitter の Gallery 表示には未対応
              gallery = d.querySelector( '[aria-labelledby="modal-header"]' );
              var region = d.querySelector( 'main[role="main"] [data-testid="primaryColumn"] section[role="region"]' );
              
              if ( region ) {
                  //target_tweet = region.querySelector( '.rn-errtx7' ) || region.querySelector( 'article[role="article"] [data-testid="tweet"]' ) || region.querySelector( 'article[role="article"][data-testid="tweetDetail]' );
                  target_tweet = region.querySelector( 'article[role="article"][data-focusvisible-polyfill="true"]' );
                  
                  if ( ! target_tweet ) {
                      //target_tweet = region.querySelector( 'article[role="article"] [data-testid="tweet"]' );
                      target_tweet = region.querySelector( '[data-focusvisible-polyfill="true"]' );
                      if ( ! target_tweet ) {
                          var tweet_id = get_tweet_id_from_tweet_url( location.href );
                          if ( tweet_id ) {
                              target_tweet = region.querySelector( 'a[role="link"][href$="' + tweet_id + '"]' );
                          }
                          if ( ! target_tweet ) {
                              target_tweet = get_post_on_screen( region.querySelectorAll( 'article[role="article"]' ) );
                          }
                      }
                      if ( target_tweet ) {
                          target_tweet = search_ancestor_by_attribute( target_tweet, 'role', 'article', true );
                      }
                  }
                  button = get_button( target_tweet );
              }
          }
          else {
              gallery = d.querySelector( '.Gallery, .js-modal-panel' );
              target_tweet = ( gallery && w.getComputedStyle( gallery ).display != 'none' ) ? gallery.querySelector( 'div.js-stream-tweet, div.tweet, div.js-tweet' ) : null;
              button = get_button( ( gallery && gallery.classList.contains( 'js-modal-panel' ) ) ? gallery : target_tweet );
              
              if ( ( ! target_tweet ) || ( ! button ) ) {
                  target_tweet = d.querySelector( '.selected-stream-item div.js-stream-tweet, .selected-stream-item div.tweet, .is-selected-tweet div.tweet, .is-selected-tweet div.js-tweet' );
                  button = get_button( target_tweet );
              }
              if ( ( ! target_tweet ) || ( ! button ) ) {
                  target_tweet = d.querySelector( '.permalink-tweet' );
                  button = get_button( target_tweet );
              }
          }
          
          if ( ( ! target_tweet ) || ( ! button ) ) {
              return;
          }
          
          event.stopPropagation();
          event.preventDefault();
          
          button.setAttribute( 'data-event-alt-key', event.altKey ? 'yes' : 'no' );
          button.setAttribute( 'data-event-ctrl-key', event.ctrlKey ? 'yes' : 'no' );
          button.setAttribute( 'data-event-shift-key', event.shiftKey ? 'yes' : 'no' );
          button.click();
          
          return false;
      } // end of view_images_on_keypress()
      
      
      function close_overlay_on_keypress( event ) {
          if ( ! close_overlay() ) {
              return;
          }
          
          event.stopPropagation();
          event.preventDefault();
          
          return false;
      } // end of close_overlay_on_keypress()
      
      
      function check_overlay_key_event( key_code, event ) {
          var image_overlay_container = get_visible_overlay_container();
          
          if ( ! image_overlay_container ) {
              return false;
          }
          
          if ( event.ctrlKey || event.altKey ) {
              return false;
          }
          
          var is_valid_key = true;
          
          switch ( key_code ) {
              case 13 : // [Enter]
              case 32 : // [Space]
                  if ( event.shiftKey ) {
                      fire_event( image_overlay_container, 'page-up' );
                  }
                  else {
                      fire_event( image_overlay_container, 'page-down' );
                  }
                  break;
              case 74 : // [j]
                  fire_event( image_overlay_container, 'image-next' );
                  break;
              case 75 : // [k]
                  fire_event( image_overlay_container, 'image-prev' );
                  break;
              case 68 : // [d]
                  fire_event( image_overlay_container, 'download-image' );
                  break;
              case 90 : // [z]
                  fire_event( image_overlay_container, 'download-image-zip' );
                  break;
              case 67 : // [c] (ctrl+c is left to the browser above)
                  fire_event( image_overlay_container, 'copy-image' );
                  break;
              case 83 : // [s]
              case 87 : // [w] (互換性のため残す)
                  fire_event( image_overlay_container, 'toggle-image-size' );
                  break;
              case 66 : // [b]
                  fire_event( image_overlay_container, 'toggle-image-background-color' );
                  break;
              case 38 : // [↑]
                  fire_event( image_overlay_container, 'scroll-up' );
                  break;
              case 40 : // [↓]
                  fire_event( image_overlay_container, 'scroll-down' );
                  break;
              case 37 : // [←]
                  fire_event( image_overlay_container, 'scroll-left' );
                  break;
              case 39 : // [→]
                  fire_event( image_overlay_container, 'scroll-right' );
                  break;
              case 36 : // [Home]
                  fire_event( image_overlay_container, 'smooth-scroll-to-top' );
                  break;
              case 35 : // [End]
                  fire_event( image_overlay_container, 'smooth-scroll-to-bottom' );
                  break;
              default :
                  if ( 
                      ( 65 <= key_code && key_code <= 90 ) || // [A-Za-z]
                      ( 48 <= key_code && key_code <= 57 ) || // [0-9]
                      ( 188 <= key_code && key_code <= 191 ) // [,\-./<>?]
                  ) {
                      // オーバーレイ表示中は、標準のショートカットキーを無効化
                      break;
                  }
                  is_valid_key = false;
                  break;
          }
          
          if ( is_valid_key ) {
              event.stopPropagation();
              event.preventDefault();
          }
          return is_valid_key;
          
      } // end of check_overlay_key_event()
      
      
      // where a click happens: 'dm' | 'media' | 'post' | 'timeline'. each place has a switch (PLACE_*); an off place is left to x.
      // dm: /messages, /i/chat (the data-testid hints are the old client's dm markup, not checked on the real page)
      // media: a profile's /media tab and search → media (photo grids without posts around them)
      // post: a post's own page, also the one behind x's photo viewer (/user/status/id/photo/n)
      // timeline: everything else (home, lists, search, profiles, bookmarks ...)
      const PLACE_OPTION_NAMES = { dm : 'PLACE_DM', media : 'PLACE_MEDIA', post : 'PLACE_POST', timeline : 'PLACE_TIMELINE' };
      
      function get_place( element ) {
          const
              path = location.pathname,
              search = new URLSearchParams( location.search );
          
          if ( /^\/(?:messages|i\/chat)(?:\/|$)/.test( path ) || ( element && element.closest && element.closest( '[data-testid="messageEntry"], [data-testid="DmActivityContainer"]' ) ) ) {
              return 'dm';
          }
          if ( /^\/[^\/]+\/media\/?$/.test( path ) || ( /^\/search\/?$/.test( path ) && /^(?:media|image)$/.test( search.get( 'f' ) || '' ) ) ) {
              return 'media';
          }
          if ( /^\/(?:[^\/]+|i\/web)\/status\/\d+/.test( path ) ) {
              return 'post';
          }
          return 'timeline';
      } // end of get_place()
      
      
      function is_click_place_enabled( element ) {
          return OPTIONS[ PLACE_OPTION_NAMES[ get_place( element ) ] ] !== false;
      } // end of is_click_place_enabled()
      
      
      // direct messages: a post that was shared in a chat is a card with its photos, but no ".../photo/N" link and no <article>
      // around them, so the photo-link path never sees it. the card is found from the photo itself: the closest box above it
      // whose links point to exactly one post. checked on the real /i/chat (dec 2026): messages sit in an open shadow root, a
      // shared post is <a href="https://x.com/<user>/status/<id>"> around a [data-testid=post-single-media] tile with the <img>.
      function get_dm_post_photo( event ) {
          const
              // the new chat (/i/chat) is drawn in an open shadow root: event.target is its host, the real element is in composedPath()
              target = ( event.composedPath && event.composedPath()[ 0 ] ) || event.target,
              root = ( target && target.getRootNode && target.getRootNode().elementsFromPoint ) ? target.getRootNode() : d,
              point_elements = ( ( event.clientX || event.clientY ) && root.elementsFromPoint ) ? root.elementsFromPoint( event.clientX, event.clientY ) : [],
              img = ( target && target.closest && target.closest( NEW_X_PHOTO_IMG_SELECTOR ) ) || point_elements.find( ( element ) => element.matches && element.matches( NEW_X_PHOTO_IMG_SELECTOR ) );
          
          if ( ( ! img ) || img.classList.contains( SCRIPT_NAME + '_touched' ) || img.closest( '[data-twooi-click], [id^="' + SCRIPT_NAME + '_"]' ) ) {
              return null;
          }
          // elementsFromPoint() also lists what lies under an overlay (x's reaction picker, menus, popovers): the photo counts
          // only when everything stacked above it belongs to its own tile (x's click layers do), not to something drawn over it.
          if ( ! ( target && target.closest && target.closest( NEW_X_PHOTO_IMG_SELECTOR ) ) ) {
              const
                  tile = img.closest( 'a[href], [data-href], [role="link"], [data-testid="post-single-media"]' ) || img.parentElement,
                  above = point_elements.slice( 0, point_elements.indexOf( img ) );

              if ( above.some( ( element ) => ! tile.contains( element ) ) ) {
                  return null;
              }
          }
          const get_status_ids = ( container ) => {
              const found = new Map(); // post id → user
              
              [ ... container.querySelectorAll( 'a[href*="/status/"], [data-href*="/status/"]' ), ... ( container.matches( 'a[href], [data-href]' ) ? [ container ] : [] ) ].forEach( ( element ) => {
                  const match = /^\/([^\/]+)\/status\/(\d+)/.exec( new URL( element.getAttribute( 'href' ) || element.getAttribute( 'data-href' ), location.href ).pathname );
                  
                  if ( match ) {
                      found.set( match[ 2 ], match[ 1 ] );
                  }
              } );
              return found;
          };
          
          for ( let box = img.parentElement; box && ( box !== d.body ); box = box.parentElement ) {
              const ids = get_status_ids( box );
              
              if ( 1 < ids.size ) {
                  return null;
              }
              if ( ids.size == 1 ) {
                  const
                      [ [ id, user ] ] = [ ... ids ],
                      own_link = img.closest( 'a[href*="/photo/"]' ),
                      photo_match = own_link && /\/photo\/(\d+)/.exec( new URL( own_link.href, location.href ).pathname );
                  
                  return { img, box, id, user, photo_index : photo_match ? ( parseInt( photo_match[ 1 ], 10 ) - 1 ) : -1 };
              }
          }
          return null;
      } // end of get_dm_post_photo()
      
      
      function start_photo_link_fallback() {
          // safety net: a click on ".../status/ID/photo/N" that the normal path didn't handle still opens the viewer,
          // with the photo list from x's page data, else the clicked photo. if there is neither, the click goes to x as before.
          // in direct messages the same for a photo of a shared post that has no such link (see get_dm_post_photo()).
          d.addEventListener( 'click', function ( event ) {
              if ( ( ! OPTIONS.OVERRIDE_CLICK_EVENT ) || ( event.button != 0 ) || event.ctrlKey || event.metaKey || ( event.shiftKey && event.altKey ) ) {
                  return;
              }
              const
                  target = event.target,
                  photo_link = ( target && target.closest ) ? target.closest( NEW_X_PHOTO_LINK_SELECTOR ) : null;
              
              if ( ! is_click_place_enabled( target ) ) {
                  return;
              }
              if ( ( ! photo_link ) || target.closest( '[data-twooi-click], [id^="' + SCRIPT_NAME + '_"]' ) ) {
                  const dm_photo = ( ! photo_link ) && ( get_place( target ) == 'dm' ) && get_dm_post_photo( event );
                  
                  if ( dm_photo ) {
                      open_dm_post_photo( event, dm_photo );
                  }
                  return;
              }
              const match = /\/([^\/]+)\/status\/(\d+)\/photo\/(\d+)/.exec( new URL( photo_link.href, location.href ).pathname );
              
              if ( ! match ) {
                  return;
              }
              event.preventDefault();
              event.stopPropagation();
              
              const
                  tweet_url = new URL( '/' + match[ 1 ] + '/status/' + match[ 2 ], location.href ).href,
                  photo_index = parseInt( match[ 3 ], 10 ) - 1,
                  tile_img = get_img_of_photo_link_on_new_x_client( photo_link ),
                  show = ( img_urls ) => {
                      const start_img_url = img_urls[ Math.min( Math.max( photo_index, 0 ), img_urls.length - 1 ) ];
                      
                      if ( OPTIONS.DISPLAY_OVERLAY ) {
                          add_open_button.show_overlay( img_urls, tweet_url, '', start_img_url, photo_link.closest( 'article' ) || d.createElement( 'div' ), img_urls );
                      }
                      else {
                          add_open_button.open_page( [ start_img_url ], tweet_url, '' );
                      }
                  },
                  page_urls = get_photo_urls_from_relay_store( photo_link, match[ 2 ] );
              
              // order: the post on the page, the photo that was clicked, x
              if ( 0 < page_urls.length ) {
                  show( page_urls );
              }
              else if ( tile_img ) {
                  show( [ get_img_url_orig( tile_img.src ) ] );
              }
              else {
                  location.assign( photo_link.href ); // nothing to show: let x open it
              }
          }, true );
          
          function open_dm_post_photo( event, dm_photo ) {
              event.preventDefault();
              event.stopPropagation();
              
              const
                  { img, box, id, user } = dm_photo,
                  tweet_url = new URL( '/' + user + '/status/' + id, location.href ).href,
                  media_key = ( /\/media\/([^\/?.:]+)/.exec( img.src ) || [] )[ 1 ],
                  shown_urls = [ ... new Set( [ ... box.querySelectorAll( NEW_X_PHOTO_IMG_SELECTOR ) ].map( ( shown_img ) => get_img_url_orig( shown_img.src ) ) ) ],
                  react_urls = get_photo_urls_from_new_x_client( img ),
                  show = ( img_urls ) => {
                      // the clicked photo by its media key
                      let index = media_key ? img_urls.findIndex( ( url ) => url.includes( '/media/' + media_key ) ) : -1;
                      
                      if ( index < 0 ) {
                          index = ( 0 <= dm_photo.photo_index ) ? Math.min( dm_photo.photo_index, img_urls.length - 1 ) : 0;
                      }
                      if ( OPTIONS.DISPLAY_OVERLAY ) {
                          add_open_button.show_overlay( img_urls, tweet_url, '', img_urls[ index ], d.createElement( 'div' ), img_urls );
                      }
                      else {
                          add_open_button.open_page( [ img_urls[ index ] ], tweet_url, '' );
                      }
                  };
              
              show( ( 0 < react_urls.length ) ? react_urls : ( 0 < shown_urls.length ) ? shown_urls : [ get_img_url_orig( img.src ) ] );
          } // end of open_dm_post_photo()
      } // end of start_photo_link_fallback()
      
      
      function start_key_observer() {
          function is_valid( active_element ) {
              // no shortcuts while typing: any editable text, search box, text field or drop-down
              if ( ( ! active_element ) || active_element.isContentEditable || active_element.matches( 'textarea, select, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="range"], [type="color"], [type="file"], [type="image"])' ) ) {
                  return false;
              }
              return true;
          } // end of is_valid()
          
          add_event( d.body, 'keypress', function ( event ) {
              var active_element = d.activeElement;
              
              if ( ! is_valid( active_element ) ) {
                  return;
              }
              
              var key_code = event.which;
              
              switch ( key_code ) {
                  default :
                      var image_overlay_container = get_visible_overlay_container();
                      
                      if ( ! image_overlay_container ) {
                          break;
                      }
                      
                      if (
                          ( 65 <= key_code && key_code <= 90 ) || // [A-Z]
                          ( 97 <= key_code && key_code <= 122 ) || // [a-z]
                          ( 48 <= key_code && key_code <= 57 ) || // [0-9]
                          ( 44 <= key_code && key_code <= 47 ) || // [,\-./]
                          ( 60 <= key_code && key_code <= 63 ) // [<=>?]
                      ) {
                          // オーバーレイ表示中は、標準のショートカットキーを無効化
                          event.stopPropagation();
                          event.preventDefault();
                      }
                      break;
              }
          } );
          
          add_event( d.body, 'keydown', function ( event ) {
              var active_element = d.activeElement;
              
              if ( ( ! is_valid( active_element ) ) || event.ctrlKey || event.metaKey || event.altKey ) {
                  return; // ctrl / cmd / alt + key belongs to the browser and x (e.g. ctrl+v paste)
              }
              
              var key_code = event.keyCode;
              
              switch ( key_code ) {
                  case OPTIONS.KEYCODE_DISPLAY_IMAGES :
                      return view_images_on_keypress( event );
                  
                  case OPTIONS.KEYCODE_CLOSE_OVERLAY :
                      return close_overlay_on_keypress( event );
                  
                  default :
                      if ( check_overlay_key_event( key_code, event ) ) {
                          return false;
                      }
                      break;
              }
          } );
          
      } // end of start_key_observer()
      
      
      
      
      function insert_css( css_rule_text ) {
          var parent = d.querySelector( 'head' ) || d.body || d.documentElement,
              css_style = d.createElement( 'style' ),
              css_rule = d.createTextNode( css_rule_text );
          
          css_style.type = 'text/css';
          css_style.className = SCRIPT_NAME + '-css-rule';
          
          if ( css_style.styleSheet ) {
              css_style.styleSheet.cssText = css_rule.nodeValue;
          }
          else {
              css_style.appendChild( css_rule );
          }
          
          parent.appendChild( css_style );
      } // end of insert_css()
      
      
      function set_user_css() {
          var button_selector = '.' + SCRIPT_NAME + 'Button button.btn',
              css_rule_lines = [
                  button_selector + '{padding:2px 6px; font-weight:normal; min-height:16px; white-space:nowrap;}'
              ];
          
          {
              css_rule_lines.push( button_selector + '{font-size: 12px;}' );
              
              if ( is_react_twitter() ) {
                  // Match X's own action bar (font, colour, hover circle)
                  css_rule_lines.push( '.' + SCRIPT_NAME + 'Button{display:flex; align-items:center; float:none !important;}' );
                  css_rule_lines.push( button_selector + '{display:inline-flex; align-items:center; justify-content:center; gap:4px; min-width:var(--' + SCRIPT_NAME + '-box, 34px); height:var(--' + SCRIPT_NAME + '-box, 34px); min-height:var(--' + SCRIPT_NAME + '-box, 34px); margin:0 !important; padding:0 8px; border:0; border-radius:9999px; background:transparent; color:var(--' + SCRIPT_NAME + '-color, rgb(83, 100, 113)); font-family:TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size:13px; font-weight:400; line-height:16px; white-space:nowrap; cursor:pointer; transition:color .2s, background-color .2s; -webkit-font-smoothing:antialiased;}' );
                  css_rule_lines.push( button_selector + ':not(:has(.' + SCRIPT_NAME + '-label)){width:var(--' + SCRIPT_NAME + '-box, 34px); padding:0;}' );
                  css_rule_lines.push( button_selector + ' .' + SCRIPT_NAME + '-icon{width:var(--' + SCRIPT_NAME + '-size, 18.75px); height:var(--' + SCRIPT_NAME + '-size, 18.75px); flex:none; fill:currentColor;}' );
                  css_rule_lines.push( button_selector + ':hover{color:rgb(29, 155, 240); background-color:rgba(29, 155, 240, 0.1);}' );
                  css_rule_lines.push( button_selector + ':focus{outline:none;}' );
                  css_rule_lines.push( button_selector + ':focus-visible{outline:2px solid rgba(29, 155, 240, 0.6); outline-offset:-2px;}' );
                  css_rule_lines.push( 'body[data-nightmode="true"] ' + button_selector + '{color:var(--' + SCRIPT_NAME + '-color, rgb(113, 118, 123));}' );
                  css_rule_lines.push( 'body[data-nightmode="true"] ' + button_selector + ':hover{color:rgb(29, 155, 240);}' );
                  if ( is_new_x_client() ) {
                      // new client: x's own colour tokens (follow its theme and accent colour); the values above stay as fallback.
                      // ':root body' matches the specificity of the body[data-nightmode] rules above, so these win
                      css_rule_lines.push( ':root body ' + button_selector + '{color:var(--' + SCRIPT_NAME + '-color, var(--x-fg-secondary, rgb(83, 100, 113))); font-family:var(--x-font-sans, ' + FONT_FAMILY + ');}' );
                      css_rule_lines.push( ':root body ' + button_selector + ':hover{color:var(--x-fg-brand, rgb(29, 155, 240)); background-color:color-mix(in srgb, var(--x-fg-brand, rgb(29, 155, 240)) 10%, transparent);}' );
                      css_rule_lines.push( ':root body ' + button_selector + ':focus-visible{outline-color:color-mix(in srgb, var(--x-fg-brand, rgb(29, 155, 240)) 60%, transparent);}' );
                  }
              }
              else if ( is_react_page() ) {
                  css_rule_lines.push( button_selector + '{background-image: linear-gradient(rgb(255, 255, 255), rgb(245, 248, 250)); background-color: rgb(245, 248, 250); color: rgb(102, 117, 127); cursor: pointer; display: inline-block; position: relative; border-width: 1px; border-style: solid; border-color: rgb(230, 236, 240); border-radius: 4px;}' );
                  css_rule_lines.push( button_selector + ':hover {color: rgb(20, 23, 26); background-color: rgb(230, 236, 240); background-image: linear-gradient(rgb(255, 255, 255), rgb(230, 236, 240)); text-decoration: none; border-color: rgb(230, 236, 240);}' );
                  css_rule_lines.push( 'body[data-nightmode="true"] ' + button_selector + '{background-color: #182430; background-image: none; border: 1px solid #38444d; border-radius: 4px; color: #8899a6; display: inline-block;}' );
                  css_rule_lines.push( 'body[data-nightmode="true"] ' + button_selector + ':hover {color: #fff; text-decoration: none; background-color: #10171e; background-image: none; border-color: #10171e;}' );
              }
          }
          
          // Image viewer (overlay): the original compact bar, lower case, follows X's dark / light mode
          var header_selector = '#' + SCRIPT_NAME + '_image_overlay_header',
              night_header = header_selector + '[data-nightmode="true"]';
          css_rule_lines.push( header_selector + '{box-sizing:border-box; height:26px; margin:0 !important; padding:6px 0 2px !important; background:#fff !important; color:#000 !important; border-bottom:1px solid silver !important; text-transform:lowercase; overflow:hidden; white-space:nowrap; overscroll-behavior:contain;}' );
          css_rule_lines.push( night_header + '{background:#1b2836 !important; color:#fff !important; border-bottom-color:#141d26 !important;}' );
          css_rule_lines.push( header_selector + ' .help-item{user-select:none;}' );
          css_rule_lines.push( header_selector + ' .help-item:hover, ' + header_selector + ' .' + SCRIPT_NAME + '_close_overlay:hover{color:rgb(29, 155, 240) !important;}' );
          css_rule_lines.push( header_selector + ' .' + SCRIPT_NAME + '_close_overlay{color:inherit !important; text-decoration:none !important;}' );
          if ( is_new_x_client() ) {
              // new client: same compact bar in x's colours (black / white, no dim blue), hover in the accent colour
              css_rule_lines.push( night_header + '{background:var(--x-bg-primary, #000) !important; color:var(--x-fg-primary, #fff) !important; border-bottom-color:var(--x-border-normal, #2f3336) !important;}' );
              css_rule_lines.push( header_selector + ' .help-item:hover, ' + header_selector + ' .' + SCRIPT_NAME + '_close_overlay:hover{color:var(--x-fg-brand, rgb(29, 155, 240)) !important;}' );
          }
          // [c]copied / [c]copy failed: accent / red for the 1.5 s the result shows (after the hover rules, so it wins)
          css_rule_lines.push( header_selector + ' .help-copy[data-result="done"]{color:' + ( is_new_x_client() ? 'var(--x-fg-brand, rgb(29, 155, 240))' : 'rgb(29, 155, 240)' ) + ' !important;}' );
          css_rule_lines.push( header_selector + ' .help-copy[data-result="failed"]{color:rgb(244, 33, 46) !important;}' );
          // [c]copying…: amber while the photo is fetched and encoded; x's yellow on the dark bar, a darker amber that stays readable on the light one
          css_rule_lines.push( header_selector + ' .help-copy[data-result="busy"]{color:rgb(179, 128, 0) !important;}' );
          css_rule_lines.push( header_selector + '[data-nightmode="true"] .help-copy[data-result="busy"]{color:rgb(255, 212, 0) !important;}' );
          css_rule_lines.push( '#' + SCRIPT_NAME + '_image_overlay_container{overscroll-behavior:contain;}' );
          // carousel viewer (VIEWER_CAROUSEL): the photos sit side by side and the row moves with a transform only
          // (composited, no layout per frame). '!important' wins over the inline sizes the size modes set.
          var carousel_selector = '#' + SCRIPT_NAME + '_image_overlay_container.' + SCRIPT_NAME + '_carousel';
          css_rule_lines.push( carousel_selector + '{overflow:hidden !important; overflow:clip !important;}' );
          css_rule_lines.push( carousel_selector + ' > .' + SCRIPT_NAME + '_image_overlay_image_container{display:flex; height:100% !important; transform:translate3d(calc(var(--' + SCRIPT_NAME + '-index, 0) * -100% + var(--' + SCRIPT_NAME + '-drag, 0px)), 0, 0); transition:transform .3s cubic-bezier(.22, .61, .36, 1); will-change:transform; touch-action:pan-y pinch-zoom; user-select:none;}' );
          css_rule_lines.push( carousel_selector + ' > .' + SCRIPT_NAME + '_image_overlay_image_container.no-transition{transition:none;}' );
          css_rule_lines.push( carousel_selector + ' .image-link-container{flex:0 0 100%; box-sizing:border-box; width:100% !important; height:100% !important; min-height:0 !important; margin:0 !important; padding:0 !important; overflow:auto; overscroll-behavior:contain; display:flex; flex-direction:column;}' );
          // auto margins centre the photo and, unlike align/justify centring, never cut off one taller than the window
          css_rule_lines.push( carousel_selector + ' .image-link{flex:none; margin:auto 0;}' );
          // sizes that can be wider than the window: start at the left edge when wider, so all of the photo can be scrolled to
          css_rule_lines.push( carousel_selector + ':is([data-image-size="full"], [data-image-size="fit-height"]) .image-link{width:max-content; margin:auto;}' );
          css_rule_lines.push( '@media (prefers-reduced-motion: reduce){' + carousel_selector + ' > .' + SCRIPT_NAME + '_image_overlay_image_container{transition:none;}}' );
          css_rule_lines.push( '#' + SCRIPT_NAME + '_image_overlay_loading{text-transform:lowercase;}' );
          
          to_array( d.querySelectorAll( 'style.' + SCRIPT_NAME + '-css-rule' ) ).forEach( function ( old_style_css_rull ) {
              old_style_css_rull.parentNode.removeChild( old_style_css_rull );
          } );
          
          insert_css( css_rule_lines.join( '\n' ) );
      
      } // end of set_user_css()
      
      
      function main() {
          // 適用する CSS を挿入
          set_user_css();
          
          // 新規に挿入されるツイートの監視開始
          start_mutation_observer();
          
          // 最初に表示されているすべてのツイートをチェック
          if ( is_valid_url() ) {
              update_display_mode();
              check_tweets( d.body );
          }
          
          // キー入力の監視開始
          start_key_observer();
          
          // photo links the normal path didn't wire up (e.g. after x changed its page)
          start_photo_link_fallback();
          
          // マウスの監視開始
          
      } // end of main()
      
      main();
      
  } // end of initialize()

  initialize( user_options );

    } // end of viewer()
  })());

  // ── drag: photo carousels can be dragged with the mouse ──────────────────
  // works with the photo viewer on or off; a plain click stays with whoever handles it, the viewer or x.
  // start_carousel_drag() below is twOpenOriginalImage's code (there it is a setting of the viewer), unchanged except for
  // its class name and the check for the standalone script: a fix in one goes to the other as it is. the sync marker for
  // both is the one in viewer.js.
  // only the new layout has these carousels; on the old one the selector finds nothing.
  defineModule((() => {
    return {
      id: 'drag',
      name: 'drag photo carousels',
      hint: 'swipe a row of photos with the mouse (new layout only)',
      defaults: {},
      fields: [],
      // until 0.4.7 this was a setting of the viewer: whoever had switched it off there stays without it
      startsOff: () => GM_getValue('viewer', {}).CAROUSEL_DRAG === false,
      standalone: () => !!document.querySelector('#twOpenOriginalImage_touched:not([data-xtweaks])') && 'twOpenOriginalImage',
      start() {
        GM_addStyle('html.xt-drag-active, html.xt-drag-active * { cursor: grabbing !important; user-select: none !important; }');
        start_carousel_drag(window, document);
      },
    };

      // the standalone twOpenOriginalImage drags carousels itself. its page flag may also be our own viewer's, which marks it
      function standalone_runs() {
          return !! document.querySelector( '#twOpenOriginalImage_touched:not([data-xtweaks])' );
      } // end of standalone_runs()

      function start_carousel_drag( w, d ) {
          // new x layout: drag a multi-photo carousel with the mouse like scrolling a page (touch already swipes).
          // the carousel follows the mouse 1:1. with x's scroll snap, letting go eases straight to the photo nearest to
          // where the fling would land, in one motion that starts at the fling's speed; without snap a fling glides on,
          // slows down and stays where it stops.
          // with prefers-reduced-motion there is no glide and no easing: it snaps at once.
          // a move of DRAG_THRESHOLD px or less is a click and still opens the viewer; a real drag swallows the click.
          // a press on a gliding carousel grabs it at once (no threshold, no click), and a new fling adds to the old speed,
          // so quick repeated flicks keep it moving instead of stopping and jumping on every press.
          // delegated listeners on the document, no observer.
          const
              CAROUSEL_SCROLLER_SELECTOR = ':is([class~="group/carousel"], [class~="group/slides"]) .overflow-x-auto',
              DRAG_THRESHOLD = 6,
              VELOCITY_WINDOW = 80, // ms of mouse movement that set the fling speed
              MAX_VELOCITY = 4, // px per ms
              FRICTION = 0.92, // speed kept per 16 ms frame
              GLIDE_MS = 16 / ( 1 - FRICTION ), // how far a fling would glide: speed times this
              SETTLE_MS = 250, // shortest ease to a photo
              MAX_EASE_MS = 500; // longest ease to a photo

          let glide = null; // { scroller, velocity, frame } while a fling glides or the carousel eases to a photo
          const snapping = new WeakMap(); // scroller -> whether x snaps it to photos (read while x's own style is in place)

          function release_scroller( scroller ) {
              scroller.style.scrollSnapType = '';
              scroller.style.scrollBehavior = '';
          } // end of release_scroller()

          function stop_glide( release ) {
              const stopped = glide;

              if ( stopped ) {
                  w.cancelAnimationFrame( stopped.frame );
                  glide = null;
                  if ( release ) {
                      release_scroller( stopped.scroller ); // x's snap takes over again
                  }
              }
              return stopped;
          } // end of stop_glide()

          function snap_positions( scroller ) {
              // the scroll positions x's scroll snap can rest on, worked out from the slides' geometry,
              // so snap never has to be switched on mid-motion to find out (that painted a one-frame jump)
              const
                  style = getComputedStyle( scroller ),
                  rect = scroller.getBoundingClientRect(),
                  left = rect.left + ( parseFloat( style.scrollPaddingLeft ) || 0 ),
                  right = rect.right - ( parseFloat( style.scrollPaddingRight ) || 0 ),
                  max = scroller.scrollWidth - scroller.clientWidth,
                  positions = [];

              for ( const slide of scroller.querySelectorAll( ':scope > *, :scope > * > *' ) ) {
                  const align = getComputedStyle( slide ).scrollSnapAlign.split( ' ' ).pop(); // the inline axis

                  if ( ( ! align ) || ( align == 'none' ) ) {
                      continue;
                  }
                  const
                      box = slide.getBoundingClientRect(),
                      offset = ( align == 'center' ) ? ( box.left + box.right ) / 2 - ( left + right ) / 2 : ( align == 'end' ) ? box.right - right : box.left - left;

                  positions.push( Math.max( 0, Math.min( max, scroller.scrollLeft + offset ) ) );
              }
              return positions;
          } // end of snap_positions()

          function ease_to( scroller, from, to, speed ) {
              // one ease out from where it is to where it rests, starting at the speed it had (px per ms), never faster
              const distance = to - from;

              if ( ( Math.abs( distance ) < 0.5 ) || w.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
                  scroller.scrollLeft = to;
                  glide = null;
                  release_scroller( scroller ); // already on the photo: x's snap has nothing to move
                  return;
              }
              const
                  duration = ( Math.abs( speed ) < 0.05 ) ? SETTLE_MS : Math.max( SETTLE_MS, Math.min( MAX_EASE_MS, 3 * Math.abs( distance ) / Math.abs( speed ) ) ), // at rest: a short ease
                  current = { scroller, velocity : 0, frame : 0 },
                  start_time = performance.now(),
                  step = ( time ) => {
                      const t = Math.min( 1, Math.max( 0, time - start_time ) / duration );

                      scroller.scrollLeft = from + distance * ( 1 - Math.pow( 1 - t, 3 ) ); // ease out
                      current.velocity = - 3 * distance * Math.pow( 1 - t, 2 ) / duration; // mouse direction, for a grab
                      if ( 1 <= t ) {
                          glide = null;
                          release_scroller( scroller );
                          return;
                      }
                      current.frame = w.requestAnimationFrame( step );
                  };
              scroller.style.scrollSnapType = 'none';
              scroller.style.scrollBehavior = 'auto';
              glide = current;
              current.frame = w.requestAnimationFrame( step );
          } // end of ease_to()

          function glide_without_snap( scroller, velocity ) {
              // no snap: glide on and slow down. the position is kept as a float here, reading scrollLeft back
              // would round it to whole pixels and turn the end of the slowdown into a 1 px per frame crawl
              const
                  max = scroller.scrollWidth - scroller.clientWidth,
                  current = { scroller, velocity, frame : 0 };

              let position = scroller.scrollLeft,
                  previous_time = null;

              const step = ( time ) => {
                  if ( previous_time !== null ) {
                      const dt = Math.min( 50, time - previous_time );

                      position -= current.velocity * dt;
                      current.velocity *= Math.pow( FRICTION, dt / 16 );
                      if ( ( position <= 0 ) || ( max <= position ) ) {
                          position = Math.max( 0, Math.min( max, position ) );
                          current.velocity = 0; // hit an end
                      }
                      scroller.scrollLeft = position;
                  }
                  previous_time = time;
                  if ( Math.abs( current.velocity ) < 0.02 ) {
                      glide = null;
                      release_scroller( scroller );
                      return;
                  }
                  current.frame = w.requestAnimationFrame( step );
              };
              glide = current;
              current.frame = w.requestAnimationFrame( step );
          } // end of glide_without_snap()

          function let_go( scroller, velocity ) {
              // velocity: px per ms in the mouse's direction, 0 when the mouse rested before it was let go
              if ( ! snapping.get( scroller ) ) {
                  if ( velocity && ( ! w.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) ) {
                      glide_without_snap( scroller, velocity );
                  }
                  else {
                      release_scroller( scroller );
                  }
                  return;
              }
              // with snap: go straight to the photo nearest to where the fling would have glided to
              const
                  from = scroller.scrollLeft,
                  landing = from - velocity * GLIDE_MS,
                  positions = snap_positions( scroller );

              if ( ! positions.length ) {
                  release_scroller( scroller );
                  return;
              }
              const to = positions.reduce( ( best, position ) => ( Math.abs( position - landing ) < Math.abs( best - landing ) ) ? position : best );

              ease_to( scroller, from, to, velocity );
          } // end of let_go()

          d.addEventListener( 'mousedown', function ( event ) {
              const stopped = stop_glide( false );

              if ( standalone_runs() || ( event.button != 0 ) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ) {
                  if ( stopped ) {
                      release_scroller( stopped.scroller );
                  }
                  return;
              }
              const
                  target = event.target,
                  scroller = ( target && target.closest ) ? target.closest( CAROUSEL_SCROLLER_SELECTOR ) : null;

              if ( stopped && ( stopped.scroller !== scroller ) ) {
                  release_scroller( stopped.scroller );
              }
              if ( ( ! scroller ) || ( scroller.scrollWidth <= scroller.clientWidth + 1 ) ) {
                  return;
              }
              event.preventDefault(); // no native link/image drag, no text selection

              if ( ! scroller.style.scrollSnapType ) {
                  snapping.set( scroller, getComputedStyle( scroller ).scrollSnapType.split( ' ' ).indexOf( 'none' ) < 0 );
              }
              const
                  grabbed = ( stopped && ( stopped.scroller === scroller ) ) ? stopped : null, // pressed while it glided
                  start_x = event.clientX,
                  start_scroll = scroller.scrollLeft,
                  samples = [ [ event.timeStamp, event.clientX ] ];

              let dragging = false;

              function begin_drag() {
                  dragging = true;
                  // x's scroll snap would pull the carousel back to a photo, smooth scrolling would lag behind the mouse.
                  // both are off while dragging and gliding, and handed back once it rests on a photo.
                  scroller.style.scrollSnapType = 'none';
                  scroller.style.scrollBehavior = 'auto';
                  d.documentElement.classList.add( 'xt-drag-active' );
              } // end of begin_drag()

              function on_move( event ) {
                  const dx = event.clientX - start_x;

                  if ( ! dragging ) {
                      if ( Math.abs( dx ) <= DRAG_THRESHOLD ) {
                          return;
                      }
                      begin_drag();
                  }
                  scroller.scrollLeft = start_scroll - dx;
                  samples.push( [ event.timeStamp, event.clientX ] );
                  while ( ( 2 < samples.length ) && ( VELOCITY_WINDOW < event.timeStamp - samples[ 0 ][ 0 ] ) ) {
                      samples.shift();
                  }
              } // end of on_move()

              function on_up( event ) {
                  w.removeEventListener( 'mousemove', on_move, true );
                  w.removeEventListener( 'mouseup', on_up, true );

                  if ( ! dragging ) {
                      if ( grabbed ) {
                          let_go( scroller, 0 ); // a click on a gliding carousel stops it there (on a photo with snap)
                      }
                      return;
                  }
                  d.documentElement.classList.remove( 'xt-drag-active' );

                  // the click that ends a drag is not a photo click
                  const swallow_click = ( event ) => {
                      event.preventDefault();
                      event.stopPropagation();
                      event.stopImmediatePropagation();
                  };
                  w.addEventListener( 'click', swallow_click, { capture : true, once : true } );
                  setTimeout( () => w.removeEventListener( 'click', swallow_click, true ), 0 );

                  // fling: the speed of the last moves, unless the mouse rested before it was let go
                  const
                      first = samples[ 0 ],
                      last = samples[ samples.length - 1 ];

                  let velocity = 0;

                  if ( ( first !== last ) && ( event.timeStamp - last[ 0 ] <= VELOCITY_WINDOW ) ) {
                      velocity = ( last[ 1 ] - first[ 1 ] ) / Math.max( 1, last[ 0 ] - first[ 0 ] );
                      if ( grabbed && ( 0 < velocity * grabbed.velocity ) ) {
                          velocity += grabbed.velocity; // flicked again the same way: keep the speed it had
                      }
                      velocity = Math.max( -MAX_VELOCITY, Math.min( MAX_VELOCITY, velocity ) );
                  }
                  let_go( scroller, velocity );
              } // end of on_up()

              if ( grabbed ) {
                  begin_drag();
              }
              w.addEventListener( 'mousemove', on_move, true );
              w.addEventListener( 'mouseup', on_up, true );
          }, true );

          // a wheel or trackpad scroll takes over from a glide
          d.addEventListener( 'wheel', () => {
              stop_glide( true );
          }, { capture : true, passive : true } );
      } // end of start_carousel_drag()
  })());

  // ── volume: the mouse wheel over a video's volume control changes the volume ─
  // like youtube's volume slider: one wheel notch = one step, up louder, down quieter; the step is a setting (1–10 %).
  // x's own slider only knows 5 % steps (an <input type=range> with step 0.05; checked live 2026-12-20: a value set from
  // outside or a widened step attribute is ignored, its arrow keys always move 5 %). so:
  // - 5 and 10 %: the step goes through x's slider (arrow keys on it), so x's slider, its mute button and the volume x
  //   keeps for the next video agree.
  // - 1–4 %: the step sets the video's volume itself; the module keeps that volume, writes it to x's saved volume
  //   (localStorage `x-video:volume`, read on the next load) and puts it back on every video x starts with its own value.
  //   a change made on x's own controls (pointer or keys on them in the last 1.5 s) becomes the kept volume. going up on
  //   a muted video unmutes it through x's mute button, so x's button doesn't stay on "unmute".
  // x-web's slider is mounted next to the mute button while the pointer is over that button; the old layout has the same
  // <input type=range> (checked live 2026-12-20); a [role=slider] there counts too. the seek bar is a [role=slider] too, told apart by its time
  // value ("00:21"). the page doesn't scroll while the pointer is over the volume control; anywhere else the wheel scrolls
  // as usual.
  // sound while scrolling (off by default): x autoplays timeline videos muted; the playing video closest to the middle of
  // the screen is unmuted, every other one muted. a video muted by hand stays muted, also when x builds it anew.
  // even out loudness (off by default): a video with sound runs through a web audio compressor, so loud ones get quieter
  // and quiet ones louder.
  defineModule((() => {
    const VOLUME = 'input[type="range"], [role="slider"]:not([aria-valuetext*=":"])';
    // a touchpad sends many small wheel events: one step per this many pixels, a mouse notch is one step
    const NOTCH = 100;

    return {
      id: 'volume',
      name: 'video sound',
      hint: 'volume by mouse wheel, sound while scrolling, even loudness',
      defaults: { step: '5', sound: false, even: false },
      fields: [
        ['mouse wheel', [
          ['step', 'volume step per scroll', [['1', '1%'], ['2', '2%'], ['3', '3%'], ['4', '4%'], ['5', '5%'], ['10', '10%']], 'over a video\'s volume button or slider'],
        ]],
        ['playback', [
          ['sound', 'sound while scrolling', 'switch', 'plays the video on screen with sound, one at a time; starts after your first click or key on the page'],
          ['even', 'even out loudness', 'switch', 'makes loud videos quieter and quiet ones louder; starts after your first click or key on the page'],
        ]],
      ],
      start,
    };

    function start(settings) {
      // the volume control the pointer is over: x's volume slider together with the mute button next to it
      const sliderAt = (el) => {
        for (let box = el, i = 0; box && box !== document.body && i < 8; box = box.parentElement, i++) {
          const found = box.querySelectorAll(VOLUME);
          if (found.length > 1) return null;
          if (!found.length) continue;
          // the slider's control: its closest box that also holds a button (the mute button); the video around it is not
          let area = found[0].parentElement;
          while (area && area !== document.body && !area.querySelector('button, [role="button"]')) area = area.parentElement;
          return area?.contains(el) ? found[0] : null;
        }
        return null;
      };
      let rest = 0;
      // the volume kept for 1–4 % steps (0–1), null until the wheel set one
      let kept = null;
      // when the pointer or a key was last on x's own volume control, and when the module last set a volume itself
      let touched = 0;
      let ours = 0;
      const videoOf = (slider) => {
        // the video sits 13 levels above the slider on the old layout (checked live 2026-12-20): walk up to the first box
        // that holds one
        for (let box = slider.parentElement; box && box !== document.body; box = box.parentElement) {
          const video = box.querySelector('video');
          if (video) return video;
        }
        return null;
      };
      const apply = (video, volume) => {
        ours = performance.now();
        video.volume = volume;
      };
      const fine = (slider, up, steps, step) => {
        const video = videoOf(slider);
        if (!video) return;
        if (video.muted) {
          if (!up) return;
          // x's mute button sits next to the slider; clicking it keeps x's own mute state in step
          let area = slider.parentElement;
          while (area && area !== document.body && !area.querySelector('button, [role="button"]')) area = area.parentElement;
          const mute = area?.querySelector('button, [role="button"]');
          if (mute) mute.click();
          if (video.muted) video.muted = false;
        }
        const now = Math.round(video.volume * 100);
        const volume = Math.min(100, Math.max(0, now + (up ? 1 : -1) * step * steps)) / 100;
        if (volume === video.volume) return;
        kept = volume;
        apply(video, volume);
        try { localStorage.setItem('x-video:volume', String(volume)); } catch { /* storage full or blocked */ }
      };
      let dragging = false; // a drag can go on long after its pointerdown
      for (const type of ['pointerdown', 'keydown']) {
        document.addEventListener(type, (e) => {
          const target = e.composedPath?.()[0] || e.target;
          const onSlider = target instanceof Element && !!sliderAt(target);
          if (type === 'pointerdown') dragging = onSlider;
          if (onSlider) touched = performance.now();
        }, true);
      }
      for (const type of ['pointerup', 'pointercancel']) {
        document.addEventListener(type, () => {
          if (dragging) touched = performance.now();
          dragging = false;
        }, true);
      }
      // x sets its own (5 %) volume on each video it starts: the kept one goes back on; a change on x's controls is kept
      const keep = (e) => {
        const video = e.target;
        if (kept === null || !(video instanceof HTMLVideoElement) || video.volume === kept) return;
        const t = performance.now();
        if (t - ours < 50) return;
        if (e.type === 'volumechange' && (dragging || t - touched < 1500)) kept = video.volume;
        else apply(video, kept);
      };
      document.addEventListener('play', keep, true);
      document.addEventListener('volumechange', keep, true);

      document.addEventListener('wheel', (e) => {
        if (!e.deltaY || e.ctrlKey || e.shiftKey) return;
        const target = e.composedPath?.()[0] || e.target;
        const slider = target instanceof Element && sliderAt(target);
        if (!slider || slider.disabled) return;
        e.preventDefault();
        // a mouse notch (a line, a page, or a big pixel jump) is one step, and notches chrome merges into one event
        // are as many steps; small touchpad pixels add up to one
        // firefox counts a notch as 3 lines
        const px = e.deltaMode === 1 ? e.deltaY / 3 * NOTCH : e.deltaMode ? e.deltaY * NOTCH : e.deltaY;
        let steps = 1;
        if (Math.abs(px) >= NOTCH / 2) {
          rest = 0;
          steps = Math.max(1, Math.floor(Math.abs(px) / NOTCH));
        } else {
          if (Math.sign(px) !== Math.sign(rest)) rest = 0;
          rest += px;
          if (Math.abs(rest) < NOTCH) return;
          rest = 0;
        }
        const step = Number(settings.step) || 5;
        if (step % 5) return fine(slider, px < 0, steps, step);
        const key = px < 0 ? 'ArrowUp' : 'ArrowDown';
        // x's slider reads its value once per tick: two keys in one tick move it once (checked live 2026-12-20), so each
        // key after the first waits a microtask
        (async () => {
          for (let i = 0; i < steps * step / 5; i++) {
            if (i) await Promise.resolve();
            slider.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
          }
        })();
      }, { passive: false, capture: true });
      const sound = soundWhileScrolling(settings);
      const even = evenLoudness(settings);
      // the step is read on every wheel
      return { refresh: () => { sound(); even(); } };
    }

    // returns what applies a changed setting
    function evenLoudness(settings) {
      // a video can be handed to web audio only once and never taken back: its nodes stay with it, switched off the sound
      // goes straight through
      const chains = new WeakMap();
      const routed = new Set(); // weak refs, to rewire them when the setting changes
      let ctx = null;

      // the video's own volume comes before the compressor (checked live 2026-12-31): undone in front of it and put back
      // behind it, so the volume doesn't change how much is evened out
      const level = (video, chain) => {
        const volume = Math.max(video.volume, 0.01);
        chain.before.gain.value = 1 / volume;
        chain.after.gain.value = volume;
      };
      const wire = (video, chain) => {
        chain.source.disconnect();
        level(video, chain);
        chain.source.connect(settings.even ? chain.before : ctx.destination);
      };
      const route = (video) => {
        // only x's blob: videos: one straight from another host has no sound in web audio
        if (video.muted || video.paused || chains.has(video) || !video.currentSrc.startsWith('blob:')) return;
        const chain = { source: ctx.createMediaElementSource(video), before: ctx.createGain(), after: ctx.createGain() };
        // the browser's compressor also raises its output, which lifts quiet videos
        const comp = new DynamicsCompressorNode(ctx, { threshold: -35, knee: 20, ratio: 8, attack: 0.005, release: 0.25 });
        chain.before.connect(comp).connect(chain.after).connect(ctx.destination);
        chains.set(video, chain);
        routed.add(new WeakRef(video));
        wire(video, chain);
      };
      const update = async () => {
        if (!settings.even || !(navigator.userActivation?.hasBeenActive ?? true)) return;
        ctx ||= new AudioContext();
        // a video on a context that isn't running would be silent
        if (ctx.state !== 'running') await ctx.resume().catch(() => {});
        if (ctx.state === 'running' && settings.even) document.querySelectorAll('video').forEach(route);
      };
      for (const type of ['playing', 'volumechange']) {
        document.addEventListener(type, (e) => {
          const chain = chains.get(e.target);
          if (chain) level(e.target, chain);
          else if (settings.even) update();
        }, true);
      }
      for (const type of ['pointerup', 'keyup']) document.addEventListener(type, () => { if (settings.even && ctx?.state !== 'running') update(); }, true);
      return () => {
        for (const ref of routed) {
          const video = ref.deref();
          if (video) wire(video, chains.get(video));
          else routed.delete(ref);
        }
        update();
      };
    }

    // returns what applies a changed setting
    function soundWhileScrolling(settings) {
      // what the module last set `muted` to, to tell its own changes from x's and the user's
      const set = new WeakMap();
      // videos muted by hand: x builds a video anew when it scrolls back, its poster stays the same
      const byHand = new Set();
      const idOf = (video) => video.poster || video;
      let current = null; // the video the module gave sound
      let chosen = null; // the one the user unmuted by hand: it goes before the one in the middle
      let pressed = null; // when and where the last click or key was: { t, x, y }
      let active = false;
      let timer = 0;

      const mute = (video, muted) => {
        set.set(video, muted);
        if (video.muted !== muted) video.muted = muted;
      };
      // gifs are videos without sound
      const plays = (video) => !video.paused && !video.ended && !/\/tweet_video\//.test(video.currentSrc);
      const distance = (video) => {
        const r = video.getBoundingClientRect();
        if (!r.width || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return Infinity;
        return Math.abs((r.top + r.bottom) / 2 - innerHeight / 2);
      };
      const update = () => {
        if (!settings.sound) {
          if (current) mute(current, true);
          current = chosen = null;
          return;
        }
        // browsers pause a video that is unmuted before the first click or key on the page
        if (!(navigator.userActivation ? navigator.userActivation.hasBeenActive : active)) return;
        let best = null;
        let least = Infinity;
        const playing = [...document.querySelectorAll('video')].filter(plays);
        for (const video of playing) {
          if (byHand.has(idOf(video))) continue;
          const d = distance(video);
          if (d === Infinity) continue;
          if (video === chosen) { best = video; break; }
          if (d < least) { best = video; least = d; }
        }
        for (const video of playing) if (video !== best) mute(video, true);
        if (current && current !== best) mute(current, true);
        current = best;
        if (!best) return;
        mute(best, false);
        if (best.paused) { // blocked after all: play on without sound
          mute(best, true);
          current = null;
          best.play().catch(() => {});
        }
      };
      const soon = () => { timer ||= setTimeout(() => { timer = 0; update(); }, 100); };

      // was the last click or key on this video's player?
      const pressedOn = (video) => {
        if (!pressed || performance.now() - pressed.t > 1000) return false;
        const r = video.getBoundingClientRect();
        const { x, y } = pressed;
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      };
      for (const type of ['pointerdown', 'pointerup', 'keydown']) {
        document.addEventListener(type, (e) => {
          active = true;
          const el = e.composedPath?.()[0] || e.target;
          if (type !== 'keydown') pressed = { t: performance.now(), x: e.clientX, y: e.clientY };
          else if (el instanceof Element) {
            // a key works on the focused control: its place stands for the pointer's
            const r = el.getBoundingClientRect();
            pressed = { t: performance.now(), x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
          }
          if (settings.sound) soon();
        }, true);
      }
      document.addEventListener('volumechange', (e) => {
        const video = e.target;
        if (!settings.sound || !(video instanceof HTMLVideoElement) || set.get(video) === video.muted) return;
        set.set(video, video.muted);
        if (pressedOn(video)) {
          if (video.muted) {
            byHand.add(idOf(video));
            if (chosen === video) chosen = null;
          } else {
            byHand.delete(idOf(video));
            chosen = video;
          }
        }
        soon();
      }, true);
      for (const type of ['playing', 'pause', 'ended']) document.addEventListener(type, () => { if (settings.sound) soon(); }, true);
      addEventListener('scroll', () => { if (settings.sound) soon(); }, { passive: true, capture: true });
      return update;
    }
  })());

  // ── filter: hides ads, suggestions, reposts, verified replies, labelled posts and words ─
  // no single script. hides in the dom only, from data x already loaded: no requests, nothing is taken out of x's
  // responses, no action on the account. rule for every filter: missing or unknown data means the post stays visible.
  // where the data comes from (new layout checked live 2026-12-22, the old one from public source code only):
  // - new layout: x's own relay store on the page, found through the react fiber of the post (like save's fallback).
  //   the store always has what is on screen, so there is nothing to capture or to keep.
  // - old layout: graphql responses over xhr, kept as small records in a bounded map.
  // how rows hide: x's list measures its rows and closes the gap by itself. on the new layout a row keeps 1px; j / k
  // would stop on hidden posts, so they lose x's data-navigation-stop until they are shown again.
  defineModule((() => {
    const DEFAULTS = { ads: false, suggested: false, reposts: false, verified: false, labels: false, words: false, list: '', look: 'gone' };
    const FILTERS = ['ads', 'suggested', 'reposts', 'verified', 'labels', 'words'];
    // scripts written without spaces between words: there a word matches anywhere in the text
    const UNSPACED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmr}\p{scx=Mymr}]/u;

    return {
      id: 'filter',
      name: 'hide posts',
      hint: 'ads, suggestions, reposts, blue-check replies, words',
      // it starts with every filter off: on, but hiding nothing, is worth saying
      summary(settings) {
        const on = { ads: 'ads', suggested: 'suggestions', reposts: 'reposts', verified: 'blue-check replies', labels: 'ai and paid posts', words: 'words' };
        const hides = FILTERS.filter((key) => settings[key] && (key !== 'words' || settings.list.trim())).map((key) => on[key]);
        return hides.length ? `hides ${hides.join(', ')}` : 'hides nothing yet, open to choose';
      },
      defaults: DEFAULTS,
      fields: [
        ['what to hide', [
          ['ads', 'ads', 'switch'],
          ['suggested', 'suggestions', 'switch', 'who to follow, discover more, premium offers (new layout only)'],
          ['reposts', 'reposts', 'switch'],
          ['verified', 'replies from blue-check accounts', 'switch', 'except people you follow and the original poster'],
          ['labels', 'ai-generated and paid partnership', 'switch', 'posts x labels as one of them (new layout only)'],
          ['words', 'posts with these words', 'switch', 'in the text, name or handle'],
          ['list', 'words', 'text:spoiler, @handle, /regex/', 'separated by commas'],
        ]],
        ['hidden posts', [
          ['look', 'in place of a hidden post', [['gone', 'nothing'], ['line', 'one line with the reason']], 'only on your screen; never the opened post, what it replies to, or your own'],
        ]],
      ],
      sync: (inputs) => { inputs.list.disabled = !inputs.words.checked; },
      helper(key, input) {
        if (key !== 'list') return;
        const note = h('div', { className: 'xt-example', role: 'status' });
        input.addEventListener('input', () => {
          const { bad } = parseWords(input.value);
          note.textContent = bad.length ? `not a valid regex, ignored: ${bad.join(', ')}` : '';
          note.hidden = !bad.length;
        });
        return note;
      },
      start,
    };

    /** the word list as [{ name, test: RegExp }], and the entries that are no valid regex */
    function parseWords(list) {
      const rules = [];
      const bad = [];
      // a regex may hold commas, so it ends at its closing slash and not at the next comma
      for (const [, source, flags, word] of String(list).matchAll(/\s*(?:\/((?:\\.|[^\\/])+)\/([a-z]*)\s*(?=,|$)|([^,]+))/gi)) {
        const name = (word ?? `/${source}/${flags}`).trim();
        if (!name) continue;
        try {
          if (name[0] === '/' && !source) throw new SyntaxError('no closing slash');
          // without flags of its own a regex ignores case; g and y would make test() remember its last position
          const test = source ? new RegExp(source, flags ? flags.replace(/[gy]/g, '') : 'i') : wordTest(name);
          if (test.test('')) throw new SyntaxError('matches everything');
          rules.push({ name, test });
        } catch {
          bad.push(name);
        }
      }
      return { rules, bad };
    }

    /** a plain word matches whole words only: "cat" is not in "category" */
    function wordTest(word) {
      const text = word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+');
      return new RegExp(UNSPACED.test(word) ? text : `(?<![\\p{L}\\p{N}_])${text}(?![\\p{L}\\p{N}_])`, 'iu');
    }

    function start(settings) {
      const page = unsafeWindow;
      const ROW = 'li[data-index], [data-testid="cellInnerDiv"]';
      // lists the viewer made or that are addressed to them
      const SKIP = /^\/(?:notifications|messages|i\/(?:bookmarks|history|chat))(?:\/|$)|^\/\w+\/likes\/?$/;
      const oldLayout = () => !!document.getElementById('react-root');

      /** a map that forgets its oldest entries */
      class Bounded extends Map {
        constructor(max) {
          super();
          this.max = max;
        }
        set(key, value) {
          super.delete(key);
          super.set(key, value);
          if (this.size > this.max) super.delete(this.keys().next().value);
          return this;
        }
      }

      // ── post data: one reader for both layouts ───────────────────────────────
      /** the page's relay environment, new layout */
      let env = null;
      /** the relay store's records of this pass, null on the old layout */
      let records = null;

      /** a value deep in a graphql object; linked relay records ({ __ref }) are followed */
      const link = (v) => (v?.__ref ? records?.get(v.__ref) : v);
      const get = (o, ...path) => path.reduce((v, key) => link(v?.[key]), link(o));

      const fiberOf = (el) => {
        for (const key in el) if (key.startsWith('__reactFiber$')) return el[key];
        return null;
      };

      function findEnv(el) {
        for (let fiber = fiberOf(el), depth = 0; fiber && depth < 800; fiber = fiber.return, depth++) {
          const p = fiber.memoizedProps;
          const found = p && [p, p.value, p.environment, p.value?.environment].find((c) => typeof c?.getStore === 'function');
          if (found) return found;
        }
        return null;
      }

      /** the relay store as it is now, new layout */
      function readStore(rows) {
        env ??= findEnv(rows.find((row) => row.firstElementChild)?.firstElementChild);
        records = env?.getStore().getSource() ?? null;
      }

      function readUser(user) {
        if (!user) return null;
        return {
          id: user.rest_id,
          handle: get(user, 'core', 'screen_name') ?? get(user, 'legacy', 'screen_name'),
          name: get(user, 'core', 'name') ?? get(user, 'legacy', 'name') ?? '',
          // businesses (gold) and governments (grey) have a verified type of their own and are no blue checks
          blue: (get(user, 'verification', 'is_blue_verified') ?? user.is_blue_verified) === true
            && !(get(user, 'verification', 'verified_type') ?? get(user, 'legacy', 'verified_type')),
          following: get(user, 'relationship_perspectives', 'following') ?? get(user, 'legacy', 'following'),
          hasBlue: typeof (get(user, 'verification', 'is_blue_verified') ?? user.is_blue_verified) === 'boolean',
        };
      }

      /** what the filters need to know about a post; `original` is the reposted post of a repost */
      function readPost(raw) {
        const t = get(raw, 'tweet') ?? link(raw);
        if (!t?.rest_id) return null;
        const reposted = get(t, 'legacy', 'retweeted_status_results') ?? get(t, 'legacy', 'retweeted_status_result');
        const note = get(t, 'note_tweet', 'note_tweet_results', 'result', 'text');
        const from = get(t, 'details', 'display_text_range') ?? get(t, 'legacy', 'display_text_range');
        const full = get(t, 'details', 'full_text') ?? get(t, 'legacy', 'full_text');
        return {
          id: t.rest_id,
          user: readUser(get(t, 'core', 'user_results', 'result')),
          // short links are random letters, and the names a reply starts with are not shown
          text: (note ?? (full ?? '').slice(from?.[0] || 0)).replace(/https:\/\/t\.co\/\w+/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
          hasText: typeof full === 'string',
          replyTo: get(t, 'reply_to_results', 'rest_id') ?? get(t, 'legacy', 'in_reply_to_status_id_str'),
          root: get(t, 'legacy', 'conversation_id_str'),
          ai: get(t, 'content_disclosure', 'ai_generated_disclosure', 'has_ai_generated_media') === true,
          paid: get(t, 'content_disclosure', 'advertising_disclosure', 'is_paid_promotion') === true,
          repost: !!reposted,
          original: reposted ? get(reposted, 'result') : null,
        };
      }

      // ── old layout: capture graphql over xhr ─────────────────────────────────
      /** post id → readPost() */
      const captured = new Bounded(3000);
      /** post id → handles that reposted it */
      const reposters = new Bounded(1000);

      function walk(o) {
        if (!o || typeof o !== 'object') return;
        if (o.__typename === 'Tweet' && o.rest_id) {
          const post = readPost(o);
          const by = post.user?.handle?.toLowerCase();
          const id = post.original && (post.original.tweet ?? post.original).rest_id;
          if (id && by) reposters.set(id, new Set(reposters.get(id)).add(by));
          post.original = null;
          captured.set(post.id, post);
        }
        for (const key in o) walk(o[key]);
      }

      let hooked = false;
      function hookXhr() {
        if (hooked) return;
        hooked = true;
        const open = page.XMLHttpRequest.prototype.open;
        const patched = function (method, url) {
          if (/\/graphql\/[^/]+\/\w+/.test(String(url))) {
            // registered before x's own handler, so the data is there when x draws the posts
            this.addEventListener('readystatechange', () => {
              if (this.readyState !== 4 || !active || !oldLayout()) return;
              try {
                walk(this.responseType === 'json' ? this.response : JSON.parse(this.responseText));
              } catch {}
            });
          }
          return open.apply(this, arguments);
        };
        page.XMLHttpRequest.prototype.open = typeof exportFunction === 'function' ? exportFunction(patched, page) : patched;
      }

      // ── rows and their posts ─────────────────────────────────────────────────
      /** the posts of a row; x-web nests quoted posts (and sometimes the post itself) in an outer article */
      const articlesOf = (row) => [...row.querySelectorAll('article')].filter((a) => !a.parentElement.closest('article'));

      /** the list entry (TimelineTweet) a post was drawn from, new layout: it knows ads and reposts */
      function entryOf(article, row) {
        for (let fiber = fiberOf(article), depth = 0; fiber && fiber.stateNode !== row && depth < 200; fiber = fiber.return, depth++) {
          const p = fiber.memoizedProps;
          for (const ref of [p?.timelineTweet?.__id, p?.item?.__id]) {
            let record = ref && records.get(ref);
            if (record?.__typename === 'TimelineTimelineItem') record = get(record, 'content');
            if (record?.__typename === 'TimelineTweet') return record;
          }
        }
        return null;
      }

      /** { id, post, by, ad }: the post an article shows, who reposted it, whether it's an ad; null when x's data is missing */
      function readArticle(article, row) {
        if (records) {
          const entry = entryOf(article, row);
          const own = entry && readPost(get(entry, 'tweet_results', 'result'));
          if (!own) return null;
          const promo = get(entry, 'promoted_metadata');
          // "earned" and preroll posts carry ad data but x doesn't show them as ads
          const ad = !!promo && String(promo.disclosure_type).toLowerCase() !== 'earned' && promo.remove_promoted_attribution_for_preroll !== true;
          return { id: own.id, post: own.repost ? readPost(own.original) : own, by: own.repost ? own.user : null, ad };
        }
        const time = [...article.querySelectorAll('a[href*="/status/"]')].find((a) => a.querySelector('time'));
        const post = captured.get(/\/status\/(\d+)/.exec(time?.getAttribute('href'))?.[1]);
        if (!post) return null;
        // the line above a repost links the reposter; pins and topics link nobody who reposted it
        const social = article.querySelector('[data-testid="socialContext"]');
        const handle = /^\/(\w+)$/.exec((social?.closest('a[href]') ?? social?.querySelector('a[href]'))?.getAttribute('href'))?.[1];
        const by = handle && reposters.get(post.id)?.has(handle.toLowerCase()) ? { handle, name: '' } : null;
        return { id: post.id, post, by, ad: !!article.closest('[data-testid="placementTracking"]') };
      }

      /** who to follow, discover more, premium offers: rows x puts in between, new layout. told apart by x's own row key */
      const isSuggestion = (row, articles) => /^(?:who-to-follow|tweetdetailrelatedtweets)-/.test(row.dataset.key || '')
        || (!articles.length && !!row.querySelector('a[href^="/i/premium"]'));

      // ── who and where ────────────────────────────────────────────────────────
      let viewer = null;
      function findViewer() {
        if (records) return readUser(get(records.get('client:root:viewer'), 'user_results', 'result'));
        const link = document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href');
        const handle = /^\/(\w+)$/.exec(link)?.[1];
        return handle ? { handle } : null;
      }
      const same = (a, b) => !!a && !!b && ((!!a.id && a.id === b.id) || (!!a.handle && a.handle.toLowerCase() === b.handle?.toLowerCase()));

      const lookup = (id) => (id ? (records ? readPost(records.get(btoa(`Tweet:${id}`))) : captured.get(id)) ?? null : null);

      /** the ids a post replies to, nearest first, as far as they are loaded */
      function* ancestors(post) {
        for (let id = post?.replyTo, n = 0; id && n < 100; id = lookup(id)?.replyTo, n++) yield id;
      }

      /** the opened post and what must stay with it */
      let thread = null;
      /** posts drawn above the opened one on this page, so also those whose chain of replies has a gap */
      const above = new Set();
      function readThread() {
        const id = /^\/\w+\/status\/(\d+)/.exec(location.pathname)?.[1];
        if (!id) return null;
        const post = lookup(id);
        return { id, post, keep: new Set([id, post?.root, ...ancestors(post)]), root: lookup(post?.root)?.user };
      }

      // ── the verdict ──────────────────────────────────────────────────────────
      let rules = [];
      /** list post id (a repost has its own on the new layout) → the matching word or '' */
      const wordHits = new Bounded(2000);
      function wordIn({ id, post, by }) {
        if (!wordHits.has(id)) {
          const text = [post.text, post.user.name, `@${post.user.handle}`, by && by.name, by && `@${by.handle}`].filter(Boolean).join('\n');
          wordHits.set(id, rules.find(({ test }) => test.test(text))?.name ?? '');
        }
        return wordHits.get(id);
      }

      /** a reply below the opened post from a blue check who is neither followed nor the original poster */
      function isVerifiedReply(post) {
        if (!thread?.post || !thread.root || !post.user.blue || post.user.following !== false) return false;
        if (same(post.user, thread.root) || same(post.user, thread.post.user)) return false;
        for (const id of ancestors(post)) if (id === thread.id) return true;
        return false;
      }

      /** why a post is hidden, or null */
      function reasonFor(info, suggested) {
        const { post, by, ad } = info || {};
        if (!post?.user?.handle || same(post.user, viewer) || same(by, viewer)) return null;
        if (thread && (thread.keep.has(post.id) || above.has(post.id))) return null;
        if (settings.ads && ad) return 'ad';
        if (settings.suggested && suggested) return 'suggestion';
        if (settings.reposts && by && !/^\/\w+\/reposts\/?$/.test(location.pathname)) return 'repost';
        if (settings.verified && isVerifiedReply(post)) return 'reply from a blue check';
        if (settings.labels && records && post.ai) return 'ai-generated';
        if (settings.labels && records && post.paid) return 'paid partnership';
        const word = settings.words && rules.length && wordIn(info);
        return word ? `word ${word}` : null;
      }

      // ── hiding ───────────────────────────────────────────────────────────────
      const MARK = 'data-xt-filter';
      const STOP = 'data-navigation-stop';
      /** posts and rows the viewer asked to see */
      const shown = new Bounded(1000);
      /** row → how many rows above it are hidden without a visible one in between */
      const runs = new Bounded(2000);
      // x loads more posts while the list is short. when nearly everything is hidden it would load without end, so after
      // this many hidden rows in a row the next ones take up a line each until the list is long enough
      const MAX_RUN = 20;

      function restore(el) {
        el.removeAttribute(MARK);
        el.querySelector(':scope > .xt-filter-line')?.remove();
        for (const stop of el.querySelectorAll('[data-xt-filter-stop]')) {
          stop.removeAttribute('data-xt-filter-stop');
          stop.setAttribute(STOP, '');
        }
      }

      function hide(el, look, reason, keys) {
        if (el.getAttribute(MARK) !== look) el.setAttribute(MARK, look);
        for (const stop of el.querySelectorAll(`[${STOP}]`)) {
          stop.removeAttribute(STOP);
          stop.setAttribute('data-xt-filter-stop', '');
        }
        let line = el.querySelector(':scope > .xt-filter-line');
        if (look !== 'line') return line?.remove();
        if (!line) {
          line = h('div', { className: 'xt-filter-line' }, h('span'), h('button', { type: 'button', textContent: 'show' }));
          // a click must not reach the post's own handler, which would open it
          line.addEventListener('click', (e) => e.stopPropagation());
          el.append(line);
        }
        const text = `hidden: ${reason} · `;
        if (line.firstChild.textContent !== text) line.firstChild.textContent = text;
        line.lastChild.onclick = () => {
          for (const key of keys) shown.set(key, true);
          restore(el);
          el.querySelector(`[${STOP}]`)?.focus({ preventScroll: true });
        };
      }

      const place = (row) => (row.dataset.index ? Number(row.dataset.index) : Number(/translateY\(([\d.]+)px/.exec(row.style.transform)?.[1] ?? NaN));
      const rowKeys = new WeakMap();
      function runAbove(row) {
        const at = place(row);
        let nearest = null;
        let best = -Infinity;
        for (const other of row.parentElement.children) {
          const y = place(other);
          if (other !== row && y < at && y > best && rowKeys.has(other)) [nearest, best] = [other, y];
        }
        return nearest ? runs.get(rowKeys.get(nearest)) ?? 0 : null;
      }

      /** the largest element in the row that holds this post and no other */
      function unitOf(article, articles, row) {
        let el = article;
        while (el.parentElement !== row && !articles.some((a) => a !== article && el.parentElement.contains(a))) el = el.parentElement;
        return el;
      }

      function judge(row, articles, infos) {
        const suggested = !oldLayout() && isSuggestion(row, articles);
        const marks = new Map();
        const hits = infos.map((info) => {
          const reason = reasonFor(info, suggested);
          return reason && !shown.has(info.id) ? reason : null;
        });
        const key = row.dataset.key || infos[0]?.id;
        const whole = articles.length ? hits.every(Boolean) : suggested && settings.suggested && !!viewer && !shown.has(key);
        if (key && (articles.length || whole)) {
          const run = whole ? (runAbove(row) ?? (runs.get(key) || 1) - 1) + 1 : 0;
          runs.set(key, run);
          rowKeys.set(row, key);
          if (whole) {
            const reason = articles.length ? [...new Set(hits)].join(', ') : 'suggestion';
            marks.set(row, [run > MAX_RUN ? 'line' : settings.look, reason, articles.length ? infos.map((i) => i.id) : [key]]);
          }
        }
        if (!whole) hits.forEach((reason, i) => reason && marks.set(unitOf(articles[i], articles, row), [settings.look, reason, [infos[i].id]]));
        for (const el of [row, ...row.querySelectorAll(`[${MARK}]`)]) if (el.hasAttribute(MARK) && !marks.has(el)) restore(el);
        for (const [el, args] of marks) hide(el, ...args);
      }

      // ── passes: only the rows the dom changed in ─────────────────────────────
      let active = false;
      let path = '';
      /** the row of the opened post */
      let opened = null;
      /** rows whose posts have no data yet, e.g. drawn by the server before x's code took over: looked at again for a while */
      const waiting = new Map();
      let timer = 0;

      function pass(rows) {
        // not at the start: the script runs before the page has a head
        if (active && settings.suggested && !sidebar.isConnected) document.head?.append(sidebar);
        if (!active || SKIP.test(location.pathname)) return;
        if (location.pathname !== path) {
          path = location.pathname;
          above.clear();
          opened = null;
          rows = document.querySelectorAll(ROW);
        }
        rows = [...rows].filter((row) => row.isConnected);
        if (!rows.length) return;
        try {
          if (!oldLayout()) readStore(rows);
          viewer = (records || oldLayout()) ? findViewer() ?? viewer : null;
          thread = readThread();
          let read = rows.map((row) => {
            const articles = articlesOf(row);
            return { row, articles, infos: viewer ? articles.map((a) => readArticle(a, row)) : [] };
          });
          for (const { row, articles, infos } of read) {
            if (viewer && infos.every(Boolean)) waiting.delete(row);
            else if (articles.length && !waiting.has(row)) waiting.set(row, 0);
          }
          if (waiting.size) timer ||= setTimeout(retry, 250);
          if (!viewer) return;
          if (thread) {
            const found = read.find(({ infos }) => infos.some((info) => info?.post?.id === thread.id))?.row;
            if (found && found !== opened) {
              opened = found;
              // rows drawn before the opened one may have been judged without it
              read = [...document.querySelectorAll(ROW)].map((row) => {
                const articles = articlesOf(row);
                return { row, articles, infos: articles.map((a) => readArticle(a, row)) };
              });
            }
            if (opened?.isConnected) {
              for (const { row, infos } of read) if (place(row) < place(opened)) for (const info of infos) if (info?.post) above.add(info.post.id);
            }
          }
          read.sort((a, b) => place(a.row) - place(b.row));
          for (const { row, articles, infos } of read) judge(row, articles, infos);
        } catch (err) {
          // x changed something: show everything rather than hide the wrong posts
          console.error(LOG, 'filter: stopped, reload x to try again', err);
          stop();
        }
      }

      function retry() {
        timer = 0;
        const rows = [];
        for (const [row, tries] of waiting) {
          if (row.isConnected && tries < 40) (waiting.set(row, tries + 1), rows.push(row));
          else waiting.delete(row);
        }
        pass(rows);
      }

      const observer = new MutationObserver((mutations) => {
        const rows = new Set();
        for (const { target, addedNodes } of mutations) {
          const row = target.nodeType === 1 && target.closest(ROW);
          if (row) rows.add(row);
          else for (const node of addedNodes) if (node.nodeType === 1) (node.matches(ROW) && rows.add(node), node.querySelectorAll(ROW).forEach((r) => rows.add(r)));
        }
        // right here and not in a frame of its own: before x's list measures the rows and before they are painted
        if (rows.size || location.pathname !== path) pass(rows);
      });

      /** x's side column, new layout: whole cards, by css alone */
      const sidebar = h('style', { textContent: `
        aside section:has([data-who-to-follow]), aside section:has(a[href^="/i/premium"]) { display: none !important; }` });

      function stop() {
        active = false;
        observer.disconnect();
        sidebar.remove();
        clearTimeout(timer);
        timer = 0;
        waiting.clear();
        for (const el of document.querySelectorAll(`[${MARK}]`)) restore(el);
      }

      function apply() {
        const parsed = parseWords(settings.list);
        rules = parsed.rules;
        wordHits.clear();
        runs.clear();
        if (!FILTERS.some((key) => settings[key])) return active && stop();
        if (!settings.suggested) sidebar.remove();
        if (!active) {
          active = true;
          if (!hooked && oldLayout()) toast('Reload x to filter the posts already loaded');
          hookXhr();
          observer.observe(document, { childList: true, subtree: true });
        }
        pass(document.querySelectorAll(ROW));
      }

      GM_addStyle(`
        [${MARK}] > :not(.xt-filter-line) { display: none !important; }
        li[${MARK}="gone"] { height: 1px; overflow: hidden; overflow-anchor: none; }
        .xt-filter-line { padding: 8px 16px; border-bottom: 1px solid var(--x-border-normal, rgba(127, 127, 127, .25)); color: var(--x-fg-secondary, rgb(113, 118, 123));
          font: 13px/20px var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif); overflow-wrap: anywhere; }
        .xt-filter-line button { all: unset; cursor: pointer; }
        .xt-filter-line button:hover, .xt-filter-line button:focus-visible { text-decoration: underline; }
      `);

      // ── self-check: is x's data still where the filters read it, new layout ───
      // a post may lack data, so one post that has it is enough. fields most posts don't have (ads, reposts, labels) can't
      // be checked: a renamed one looks like a post without it
      const POST = `:is(${ROW}) article:not(article article):has(a[href*="/status/"])`;
      const onHome = () => /^\/home\/?$/.test(location.pathname);
      /** the posts on the page as the filters read them; null in place of a post without data */
      function readPage() {
        const rows = [...document.querySelectorAll(ROW)];
        readStore(rows);
        return [...document.querySelectorAll(POST)].map((a) => {
          const post = records && readArticle(a, a.closest(ROW))?.post;
          return post?.user?.handle ? post : null;
        });
      }
      /** a spot's answer from the page's posts; an error in x's internals must not stop the other spots */
      const inData = (test, here = () => true) => () => {
        try {
          return here() ? test(readPage()) : null;
        } catch {
          return null;
        }
      };
      /** null with fewer than three posts to tell from */
      const some = (posts, has) => (posts.length < 3 ? null : posts.some(has));
      const dataSpots = () => [
        ['data of the posts not found', POST, () => inData((posts) => posts.some(Boolean))() ?? false],
        // logged-out visitors see post pages too, but no home feed
        ['your account not found in x\'s data', POST, inData((posts) => (posts.some(Boolean) ? !!findViewer()?.handle : null), onHome)],
        settings.words && ['text of the posts not found', POST, inData((posts) => some(posts.filter(Boolean), (post) => post.hasText))],
        settings.verified && ['blue checks or follows not found', POST, inData((posts) => {
          const me = findViewer();
          if (!me) return null;
          const others = posts.filter((post) => post && !same(post.user, me));
          return some(others, ({ user }) => user.hasBlue && typeof user.following === 'boolean');
        }, () => !onHome())],
      ].filter(Boolean);

      apply();
      // the word list saves with every key: wait until typing stops, or half a word hides posts
      let typing;
      let list = settings.list;
      return {
        refresh() {
          clearTimeout(typing);
          const wait = settings.list !== list ? 600 : 0;
          list = settings.list;
          typing = setTimeout(apply, wait);
        },
        spots: () => (active ? [['rows of the post list not found', 'article:has(a[href*="/status/"])',
          () => !!document.querySelector(`:is(${ROW}) article`)], ...(oldLayout() ? [] : dataSpots())] : []),
      };
    }
  })());

  // ── start ────────────────────────────────────────────────────────────────
  GM_addStyle(CORE_CSS);
  // photo pages (pbs.twimg.com) only run the modules that work there, and have no settings
  if (!IMAGE_PAGE) {
    GM_registerMenuCommand('settings', openSettings);
    navSettings(APP.name, APP.icon, openSettings);
  }
  startModules();
  if (!IMAGE_PAGE) watchSpots();
})();
