"""Release checks for the settings entry in x's left nav (src/core.js).

Runs the userscript in headless Chromium on a simulated x.com nav (fixture.html), for the x-web layout (?layout=new)
and the old one (?layout=old). The userscript manager's GM_* functions are stand-ins; no real x traffic.
Build first: node build.js

    python tests/nav/suite.py
"""
import asyncio, os, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = Path(__file__).resolve().parent
SCRIPT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else BASE.parent.parent / 'xtweaks.user.js'
R = []

def check(name, ok, info=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  [' + str(info) + ']') if info != '' else ''), flush=True)

SHIMS = r"""(() => {
  window.GM_info = { script: { version: 'TEST' } };
  window.unsafeWindow = window;
  window.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); };
  window.GM_setValue = (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v));
  window.GM_registerMenuCommand = () => {};
  window.GM_setClipboard = () => {};
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
})();"""

# another 13c37 script on the page: answers the menu event with its own row, like each single script does
OTHER = r"""document.addEventListener('13c37:settings-menu', () => {
  const menu = document.querySelector('[data-13c37-menu]');
  if (!menu) return;
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = 'xshadow';
  b.onclick = () => { menu.remove(); window.__other = (window.__other || 0) + 1; };
  menu.append(b);
});"""

async def setup(p, layout, other=False):
    b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1000, 'height': 700})
    st = {'errs': []}
    html = (BASE / 'fixture.html').read_text(encoding='utf-8')
    async def x(r): await r.fulfill(body=html, content_type='text/html')
    await ctx.route('https://x.com/**', x)
    await ctx.add_init_script(SHIMS)
    if other:
        await ctx.add_init_script(OTHER)
    await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: st['errs'].append(str(e)))
    await pg.goto(f'https://x.com/home?layout={layout}')
    await pg.wait_for_selector('[data-13c37-settings]', state='attached', timeout=3000)
    return b, pg, st

ENTRY = '[data-13c37-settings]'

async def main():
    async with async_playwright() as p:
        for layout in ('new', 'old'):
            b, pg, st = await setup(p, layout)
            got = await pg.evaluate("""() => {
              const e = document.querySelector('[data-13c37-settings]'), more = e.nextElementSibling;
              return { n: document.querySelectorAll('[data-13c37-settings]').length, next: more.getAttribute('aria-label'),
                label: e.getAttribute('aria-label'), text: e.textContent.trim(), tag: e.tagName,
                icon: e.querySelector('svg path').getAttribute('d').length > 100, popup: e.hasAttribute('aria-haspopup'),
                ids: e.querySelectorAll('[id]').length + e.hasAttribute('id') + e.querySelectorAll('[data-testid]').length + e.hasAttribute('data-testid'),
                moreText: more.textContent.trim() };
            }""")
            check(f'N1 {layout}: one "Scripts" entry right above x\'s More, a copy of it with a gear',
                  got['n'] == 1 and got['next'] == 'More menu items' and got['label'] == 'Scripts' and got['text'] == 'Scripts'
                  and got['tag'] == 'BUTTON' and got['icon'] and not got['popup'] and got['ids'] == 0 and got['moreText'] == 'More', got)
            await pg.click(ENTRY)
            await pg.wait_for_timeout(100)
            got = await pg.evaluate("[!!document.querySelector('.xt-overlay'), !!document.querySelector('[data-13c37-menu]'), window.__more]")
            check(f'N2 {layout}: only xtweaks on the page: a click opens its panel at once, x\'s More stays shut', got == [True, False, 0], got)
            await pg.keyboard.press('Escape')
            await pg.evaluate("renderNav()")
            await pg.wait_for_timeout(150)
            got = await pg.evaluate("[document.querySelectorAll('[data-13c37-settings]').length, document.querySelector('[data-13c37-settings]')?.nextElementSibling?.getAttribute('aria-label')]")
            check(f'N3 {layout}: x renders its nav again: the entry comes back, once', got == [1, 'More menu items'], got)
            check(f'N4 {layout}: no page errors', not st['errs'], st['errs'][:2])
            await b.close()

            b, pg, st = await setup(p, layout, other=True)
            await pg.click(ENTRY)
            await pg.wait_for_timeout(100)
            got = await pg.evaluate("""() => {
              const m = document.querySelector('[data-13c37-menu]');
              return m && { rows: [...m.querySelectorAll('[role=menuitem]')].map((r) => r.textContent), panel: !!document.querySelector('.xt-overlay'),
                above: m.getBoundingClientRect().bottom <= document.querySelector('[data-13c37-settings]').getBoundingClientRect().top };
            }""")
            check(f'N5 {layout}: two scripts: a click opens a menu above the entry with both, in order', got == {'rows': ['xshadow', 'xtweaks'], 'panel': False, 'above': True}, got)
            await pg.click('[data-13c37-menu] >> text=xtweaks')
            await pg.wait_for_timeout(100)
            got = await pg.evaluate("[!!document.querySelector('.xt-overlay'), !!document.querySelector('[data-13c37-menu]')]")
            check(f'N6 {layout}: the xtweaks row opens its panel and closes the menu', got == [True, False], got)
            await pg.keyboard.press('Escape')
            await pg.click(ENTRY)
            await pg.wait_for_timeout(50)
            await pg.keyboard.press('Escape')
            m1 = await pg.evaluate("!!document.querySelector('[data-13c37-menu]')")
            await pg.click(ENTRY)
            await pg.wait_for_timeout(50)
            await pg.mouse.click(700, 600)
            m2 = await pg.evaluate("!!document.querySelector('[data-13c37-menu]')")
            await pg.click(ENTRY)
            await pg.wait_for_timeout(50)
            await pg.click(ENTRY)
            m3 = await pg.evaluate("!!document.querySelector('[data-13c37-menu]')")
            check(f'N7 {layout}: esc, a click elsewhere and the entry again close the menu', [m1, m2, m3] == [False, False, False], [m1, m2, m3])
            await pg.click(ENTRY)
            await pg.click('[data-13c37-menu] >> text=xshadow')
            check(f'N8 {layout}: the other script\'s row is its own', await pg.evaluate("[window.__other, !!document.querySelector('.xt-overlay')]") == [1, False])
            check(f'N9 {layout}: no page errors', not st['errs'], st['errs'][:2])
            await b.close()

        # another script of the set added the entry first: no second one
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        ctx = await b.new_context()
        html = (BASE / 'fixture.html').read_text(encoding='utf-8').replace(
            'setTimeout(renderNav, 100);',
            "setTimeout(() => { renderNav(); const e = document.createElement('button'); e.setAttribute('data-13c37-settings', ''); e.textContent = 'Scripts'; document.querySelector('nav button').before(e); }, 100);")
        async def x(r): await r.fulfill(body=html, content_type='text/html')
        await ctx.route('https://x.com/**', x)
        await ctx.add_init_script(SHIMS)
        await ctx.add_init_script(path=SCRIPT)
        pg = await ctx.new_page()
        await pg.goto('https://x.com/home?layout=new')
        await pg.wait_for_timeout(400)
        check('N10 another script\'s entry is used, not doubled', await pg.evaluate("document.querySelectorAll('[data-13c37-settings]').length") == 1)
        await b.close()

    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
