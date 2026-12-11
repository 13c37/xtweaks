// ==UserScript==
// @name         xtweaks
// @namespace    https://github.com/13c37/xtweaks
// @version      0.1.0
// @description  Small tweaks for x.com in one script, each with its own switch: embed links that show the post in Discord and Telegram (fixupx, fxtwitter, vxtwitter, …). Works on the old and the new x-web layout.
// @author       13c37
// @license      MIT
// @homepageURL  https://github.com/13c37/xtweaks
// @supportURL   https://github.com/13c37/xtweaks/issues
// @downloadURL  https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @updateURL    https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @exclude      https://x.com/i/flow/*
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @sandbox      JavaScript
// @inject-into  page
// @run-at       document-start
// @noframes
// ==/UserScript==

// built from src/ by build.js, edit the sources there

(() => {
  'use strict';

  // ── core: modules, settings, settings panel, toast ─────────────────────────
  // every tweak is a module (src/modules/*.js) that registers itself with defineModule().
  // the core loads each module's settings, starts the switched-on ones (each on its own, so one
  // broken module can't take the others down) and builds one settings panel for all of them.

  // a second copy (installed twice, or in two managers) would run every tweak twice
  // (a flag on the page's window: at document-start there is no <html> element yet)
  if (unsafeWindow.xtweaksLoaded) return;
  unsafeWindow.xtweaksLoaded = true;

  const LOG = '[xtweaks]';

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
   * @property {(settings: object) => ({ refresh?: () => void } | void)} start  runs once, if switched on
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
        ...rows.map(([key, label, kind, hint]) => row(control(mod.id, key, kind), label, hint)))));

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
        }
      }
      sync();
    };
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener(PANEL_EVENT, onOtherPanel);
    };
    const onOtherPanel = () => announcing || close();
    const save = () => {
      let reload = false;
      for (const mod of MODULES) {
        const { '': on, ...fields } = inputs[mod.id];
        const settings = store[mod.id];
        for (const [key, input] of Object.entries(fields)) settings[key] = mod.clean ? mod.clean(key, value(input)) : value(input);
        GM_setValue(mod.id, { ...settings });
        if (on.checked !== isOn(mod)) reload = true;
        enabled[mod.id] = on.checked;
        running[mod.id]?.refresh?.();
      }
      GM_setValue('modules', { ...enabled });
      close();
      if (reload) toast('Reload x to switch tweaks on or off');
    };
    const onKey = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
    const button = (textContent, className, onclick) => h('button', { type: 'button', textContent, className, onclick });

    const overlay = h('div', { className: 'xt-overlay', onclick: (e) => { if (e.target === overlay) close(); } },
      h('div', { className: `xt-panel${isDark() ? ' xt-dark' : ''}`, role: 'dialog', ariaLabel: 'xtweaks settings' },
        h('header', {},
          h('h2', { textContent: 'xtweaks' }),
          h('span', { textContent: `v${GM_info.script.version}` }),
          button('×', 'xt-x', close)),
        h('main', {}, ...MODULES.map(section)),
        h('footer', {},
          button('reset to defaults', 'xt-link', () => fill((mod) => mod.defaults, () => true)),
          h('a', { href: 'https://github.com/13c37/xtweaks', target: '_blank', rel: 'noopener', textContent: 'github', className: 'xt-link' }),
          button('save', 'xt-primary', save),
          button('close', 'xt-secondary', close))));
    overlay.addEventListener('change', sync);
    fill((mod) => store[mod.id], isOn);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener(PANEL_EVENT, onOtherPanel);
    document.body.append(overlay);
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
      box-sizing: border-box; width: min(560px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto;
      background: var(--bg); color: var(--fg); border-radius: 16px; box-shadow: 0 8px 28px rgba(0, 0, 0, .25); }
    .xt-panel.xt-dark { color-scheme: dark; --bg: #000; --fg: #e7e9ea; --muted: #71767b; --line: #333639; box-shadow: 0 0 0 1px #333639, 0 8px 28px rgba(0, 0, 0, .5); }
    .xt-panel * { box-sizing: border-box; font: inherit; color: inherit; }
    .xt-panel header, .xt-panel footer { position: sticky; z-index: 1; display: flex; align-items: center; gap: 12px; padding: 14px 20px; background: var(--bg); }
    .xt-panel header { top: 0; border-bottom: 1px solid var(--line); }
    .xt-panel footer { bottom: 0; border-top: 1px solid var(--line); }
    .xt-panel h2 { margin: 0; font-size: 20px; font-weight: 800; }
    .xt-panel header span { color: var(--muted); font-size: 13px; }
    .xt-panel main { padding: 0 20px; }
    .xt-module { padding: 8px 0 12px; }
    .xt-module + .xt-module { border-top: 1px solid var(--line); }
    .xt-head > span { font-size: 17px; font-weight: 800; }
    .xt-head small { font-weight: 400; }
    .xt-panel h3 { margin: 10px 0 2px; color: var(--muted); font-size: 13px; font-weight: 700; }
    .xt-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 8px 0; cursor: pointer; }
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
    .xt-panel footer a { margin-right: auto; }
    .xt-x { margin-left: auto; font-size: 26px !important; line-height: 1 !important; padding: 0 4px; }
    .xt-primary, .xt-secondary { padding: 8px 20px; border-radius: 9999px; font-weight: 700 !important; }
    .xt-primary { background: var(--fg) !important; color: var(--bg) !important; }
    .xt-secondary { border: 1px solid var(--line) !important; }
  `;

  // ── embed: copy link copies an embed link (fixupx, fxtwitter, vxtwitter, …) ─
  // same feature as the standalone xembed (github.com/13c37/xembed), whose docs/how-it-works.md explains it.
  defineModule((() => {
    const DOMAINS = [
      ['fixupx.com', 'fixupx.com (fxembed)'],
      ['fxtwitter.com', 'fxtwitter.com (fxembed)'],
      ['vxtwitter.com', 'vxtwitter.com'],
      ['custom', 'custom…'],
    ];
    const DEFAULTS = { domain: 'fixupx.com', custom: '', shareMenu: true, button: false, ctrlC: true, toast: true, photo: true };

    /** "fixupx.com" from "https://FixupX.com/foo"; '' if it doesn't look like a host name */
    function cleanDomain(value) {
      const host = String(value || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0];
      return /^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host) ? host : '';
    }

    return {
      id: 'embed',
      name: 'embed links',
      hint: 'copy link copies a link that shows the post in discord and telegram',
      defaults: DEFAULTS,
      fields: [
        ['link', [
          ['domain', 'embed domain', DOMAINS],
          ['custom', 'custom domain', 'text:d.fixupx.com', 'used when embed domain is custom, e.g. g.fixupx.com (gallery) or d.fixupx.com (media only)'],
          ['photo', 'keep the photo number', 'switch', 'from the photo viewer, link /photo/2 instead of the whole post'],
        ]],
        ['copy with', [
          ['shareMenu', 'share menu: copy link', 'switch', 'turns x\'s copy link into copy embed link'],
          ['button', 'copy button next to share', 'switch'],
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
      start,
    };

    function start(settings) {
      // the standalone xembed in the same browser: the first one to run does the work, the other stays inactive
      if (unsafeWindow.xembedLoaded) return console.info(LOG, 'embed: the standalone xembed is running, embed links stay off here');
      unsafeWindow.xembedLoaded = true;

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

      /** the post behind a control: its article, or the page url in x's photo / video viewer */
      const postAt = (el) => postOf(el.closest('article'));

      function embedLink(post) {
        const photo = settings.photo && post.photo ? `/photo/${post.photo}` : '';
        return `https://${domain()}/${post.user}/status/${post.id}${photo}`;
      }

      // ── copy ───────────────────────────────────────────────────────────────
      async function copy(post) {
        if (!post) return false;
        const link = embedLink(post);
        try {
          if (typeof GM_setClipboard === 'function') GM_setClipboard(link, 'text');
          else await navigator.clipboard.writeText(link);
          notify(`Copied ${domain()} link`);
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
        item.dataset.xtEmbed = '';
        item.xtEmbedPost = postAt(share);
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
        idle: [null, 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2'],
        done: ['Copied', 'M5 12.5l4.5 4.5L19 7'],
        fail: ['Copy failed', 'M7 7l10 10M17 7 7 17'],
      };

      function setState(btn, state) {
        const [fixed, d] = ICONS[state];
        const label = fixed ?? 'Copy embed link';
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
        const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'xt-embed-btn' });
        btn.append(svg);
        btn.addEventListener('click', onButton);
        setState(btn, 'idle');
        return btn;
      }

      async function onButton(e) {
        e.preventDefault();
        e.stopPropagation();
        const btn = e.currentTarget;
        const ok = await copy(postAt(btn));
        setState(btn, ok ? 'done' : 'fail');
        clearTimeout(btn.xtTimer);
        btn.xtTimer = setTimeout(() => setState(btn, 'idle'), 2000);
      }

      /** copy icon size, hit area and colour from x's share icon */
      function matchNative(btn, share) {
        const icon = share.querySelector('svg');
        const size = icon?.getBoundingClientRect().width;
        if (!size) return;
        const box = share.getBoundingClientRect();
        btn.style.setProperty('--xt-size', `${size}px`);
        if (box.height > size) btn.style.setProperty('--xt-box', `${box.height}px`);
        btn.style.setProperty('--xt-color', getComputedStyle(icon).color);
        btn.dataset.styled = '';
      }

      function processBar(bar) {
        let btn = bar.querySelector(':scope > .xt-embed-btn');
        if (!settings.button) return btn?.remove();
        const share = [...bar.querySelectorAll('button, [role="button"]')].find(isShare);
        if (!share) return;
        if (!btn) {
          btn = createButton();
          // right after share, before anything other scripts appended (xsave stays last)
          const slot = [...bar.children].find((c) => c.contains(share));
          slot ? slot.after(btn) : bar.append(btn);
        }
        if (!('styled' in btn.dataset)) matchNative(btn, share);
      }

      // ── ctrl + c on a focused post ─────────────────────────────────────────
      document.addEventListener('keydown', (e) => {
        if (!settings.ctrlC || e.code !== 'KeyC' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
        const el = document.activeElement;
        if (!el || el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)) return;
        if (String(getSelection()) !== '') return;
        // old layout focuses the article, x-web its [data-href] wrapper; x's photo / video viewer has neither.
        // a focused quoted post copies the post that quotes it, like the share menu does
        const base = el.closest(QUOTE)?.parentElement || el;
        const article = base.querySelector(':scope > article') || base.closest('article');
        const post = article ? postOf(article) : el.closest('[role="dialog"]') && /\/(photo|video)\/\d/.test(location.pathname) && parse(location.pathname);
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
          const bar = like.closest('[role="group"]');
          if (bar) bars.add(bar);
        }
        for (const bar of bars) processBar(bar);
      }

      new MutationObserver(queueScan).observe(document, { childList: true, subtree: true, characterData: true });

      GM_addStyle(`
        .xt-embed-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; align-self: center;
          width: var(--xt-box, 34.75px); height: var(--xt-box, 34.75px); border-radius: 9999px;
          color: var(--xt-color, rgb(113, 118, 123)); cursor: pointer; flex: none;
          transition: color .2s, background-color .2s; }
        .xt-embed-btn:hover, .xt-embed-btn:focus-visible { color: rgb(29, 155, 240); background-color: rgba(29, 155, 240, .1); }
        .xt-embed-btn svg { width: var(--xt-size, 18.75px); height: var(--xt-size, 18.75px); fill: none; stroke: currentColor;
          stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
        .xt-embed-btn[data-state="done"] { color: rgb(0, 186, 124); }
        .xt-embed-btn[data-state="fail"] { color: rgb(244, 33, 46); }
      `);

      return { refresh: queueScan };
    }
  })());

  // ── start ────────────────────────────────────────────────────────────────
  GM_addStyle(CORE_CSS);
  GM_registerMenuCommand('settings', openSettings);
  startModules();
})();
