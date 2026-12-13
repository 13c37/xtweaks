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
  const close = () => {
    overlay.remove();
    theme.disconnect();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener(PANEL_EVENT, onOtherPanel);
  };
  const onOtherPanel = () => announcing || close();
  const save = () => {
    let reload = false;
    let apply = false;
    for (const mod of MODULES) {
      const { '': on, ...fields } = inputs[mod.id];
      const settings = store[mod.id];
      const before = JSON.stringify(settings);
      for (const [key, input] of Object.entries(fields)) settings[key] = mod.clean ? mod.clean(key, value(input)) : value(input);
      GM_setValue(mod.id, { ...settings });
      if (on.checked !== isOn(mod)) reload = true;
      enabled[mod.id] = on.checked;
      if (running[mod.id]?.refresh) running[mod.id].refresh();
      else if (running[mod.id] && JSON.stringify(settings) !== before) apply = true;
    }
    GM_setValue('modules', { ...enabled });
    close();
    if (reload) toast('Reload x to switch tweaks on or off');
    else if (apply) toast('Reload x to apply the changes');
  };
  const onKey = (e) => e.key === 'Escape' && (e.stopPropagation(), close());
  const button = (textContent, className, onclick) => h('button', { type: 'button', textContent, className, onclick });

  const overlay = h('div', { className: 'xt-overlay', onclick: (e) => { if (e.target === overlay) close(); } },
    h('div', { className: `xt-panel${isDark() ? ' xt-dark' : ''}`, role: 'dialog', ariaLabel: 'xtweaks settings' },
      // laid out like x's own dialogs: close on the left, title, the main action on the right
      h('header', {},
        h('button', { type: 'button', className: 'xt-x', ariaLabel: 'close', title: 'close', onclick: close }),
        h('h2', { textContent: 'xtweaks' }),
        button('save', 'xt-primary', save)),
      h('main', {}, ...MODULES.map(section)),
      h('footer', {},
        h('span', { className: 'xt-meta' }, `v${GM_info.script.version} · `,
          h('a', { href: 'https://github.com/13c37/xtweaks', target: '_blank', rel: 'noopener', textContent: 'github', title: 'xtweaks on github' })),
        button('reset to defaults', 'xt-link xt-reset', () => fill((mod) => mod.defaults, () => true)))));
  // follow x's theme while the panel is open: new x sets <html data-theme>, old x the body background
  const theme = new MutationObserver(() => overlay.firstChild.classList.toggle('xt-dark', isDark()));
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  theme.observe(document.body, { attributes: true, attributeFilter: ['style'] });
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
  .xt-panel header, .xt-panel footer { position: sticky; z-index: 1; display: flex; align-items: center; gap: 12px;
    background: color-mix(in srgb, var(--bg) 85%, transparent); backdrop-filter: blur(12px); }
  .xt-panel header { top: 0; height: 53px; padding: 0 16px 0 12px; }
  .xt-panel footer { bottom: 0; padding: 12px 20px; }
  .xt-panel h2 { margin: 0; font-size: 20px; font-weight: 800; }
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
  .xt-help { padding: 0 0 8px; }
  .xt-field:has(:disabled) .xt-help { opacity: .5; pointer-events: none; }
  .xt-example { margin-bottom: 8px; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
  .xt-tokens { display: flex; flex-wrap: wrap; gap: 6px; }
  .xt-panel .xt-token { padding: 3px 10px; border: 1px solid var(--line); border-radius: 9999px; color: var(--fg); font-size: 13px; }
  .xt-panel .xt-token:hover { border-color: var(--accent); color: var(--accent); }
  .xt-panel footer .xt-reset { margin-left: auto; color: #f4212e !important; }
  .xt-meta { color: var(--muted); font-size: 14px; }
  .xt-panel .xt-meta a { color: inherit; text-decoration: none; }
  .xt-panel .xt-meta a:hover { text-decoration: underline; }
  /* round icon button, the cross drawn in css: no svg markup for x's trusted types */
  .xt-panel .xt-x { position: relative; flex: none; width: 36px; height: 36px; border-radius: 50%; transition: background-color .2s; }
  .xt-panel .xt-x:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); }
  .xt-x::before, .xt-x::after { content: ""; position: absolute; top: 17px; left: 9px; width: 18px; height: 2px; border-radius: 1px;
    background: var(--fg); transform: rotate(45deg); }
  .xt-x::after { transform: rotate(-45deg); }
  .xt-primary { margin-left: auto; padding: 8px 16px; border-radius: 9999px; font-weight: 700 !important;
    background: var(--fg) !important; color: var(--bg) !important; }
`;
