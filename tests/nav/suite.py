"""Release checks for the settings entry in x's More menu (src/core.js).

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
NAME, PANEL, OTHER_NAME = 'xtweaks', '.xt-overlay', 'xshadow'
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
  window.GM_download = () => {};
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
})();"""

# another 13c37 script on the page, in a version from before the move: answers the menu event with a row without an icon
OTHER = r"""document.addEventListener('13c37:settings-menu', () => {
  const menu = document.querySelector('[data-13c37-menu]');
  if (!menu) return;
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = '__OTHER__';
  b.onclick = () => { menu.remove(); window.__other = (window.__other || 0) + 1; };
  menu.append(b);
});""".replace('__OTHER__', OTHER_NAME)

MORE, ENTRY, LIST, XMENU = 'nav button[aria-haspopup]', '[data-x-menu] [data-13c37-settings]', '[data-13c37-menu]', '[data-x-menu]'

async def setup(p, query, other=False):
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
    await pg.goto(f'https://x.com/home?{query}')
    await pg.wait_for_selector(MORE, timeout=3000)
    return b, pg, st

async def more(pg):
    await pg.click(MORE)
    await pg.wait_for_selector(ENTRY, timeout=3000)

async def scripts(pg):
    await more(pg)
    await pg.click(ENTRY)
    await pg.wait_for_timeout(300)   # x's menu is gone by then

async def has(pg, *selectors):
    return [await pg.evaluate("(s) => !!document.querySelector(s)", s) for s in selectors]

ROWS = "() => [...document.querySelectorAll('[data-x-menu] [role=menuitem]')].filter((r) => r.offsetHeight).map((r) => r.textContent.trim())"
X_ROWS = ['Lists', 'Create your Space', 'Scripts', 'Settings and privacy']
FOCUS = "() => document.activeElement.textContent.trim()"

async def main():
    async with async_playwright() as p:
        for layout in ('new', 'old'):
            b, pg, st = await setup(p, f'layout={layout}')
            await more(pg)
            got = await pg.evaluate("""() => {
              const e = document.querySelector('[data-x-menu] [data-13c37-settings]'), x = document.querySelector('[data-x-menu] a[href="/settings"]');
              const all = [e, ...e.querySelectorAll('*')];
              return { nav: document.querySelectorAll('nav [data-13c37-settings]').length, role: e.getAttribute('role'),
                kept: all.filter((el) => el.id || el.dataset.testid || el.hasAttribute('href') || el.dataset.icon).length,
                icon: e.querySelector('svg path').getAttribute('d') !== x.querySelector('svg path').getAttribute('d'), x: x.textContent.trim() };
            }""")
            rows = await pg.evaluate(ROWS)
            check(f'N1 {layout}: one "Scripts" row in x\'s More menu, right above settings, with its own icon and no link; none in the nav',
                  rows == X_ROWS and got == {'nav': 0, 'role': 'menuitem', 'kept': 0, 'icon': True, 'x': 'Settings and privacy'}, [rows, got])
            await pg.evaluate("renderRows()")
            await pg.wait_for_timeout(100)
            rows = await pg.evaluate(ROWS)
            check(f'N2 {layout}: x renders its rows again: the entry comes back, once', rows == X_ROWS, rows)
            await pg.click(ENTRY)
            await pg.wait_for_timeout(300)
            got = [*await has(pg, PANEL, LIST, XMENU), await pg.evaluate("window.__nav")]
            check(f'N3 {layout}: only this script on the page: a click closes x\'s menu and opens the panel at once, x goes nowhere', got == [True, False, False, []], got)
            got = await pg.evaluate("(s) => document.querySelector(s).contains(document.activeElement)", PANEL)
            check(f'N4 {layout}: the panel has the focus after x gave it back to More', got)
            await pg.keyboard.press('Escape')
            await more(pg)
            rows = await pg.evaluate(ROWS)
            check(f'N5 {layout}: More opened again: the entry is there, once', rows == X_ROWS, rows)
            await pg.click('[data-x-menu] a[href="/settings"]')
            check(f'N6 {layout}: x\'s own settings row still works', await pg.evaluate("window.__nav") == ['/settings'])
            check(f'N7 {layout}: no page errors', not st['errs'], st['errs'][:2])
            await b.close()

            b, pg, st = await setup(p, f'layout={layout}', other=True)
            await more(pg)
            box = await pg.evaluate("(({ left, bottom }) => ({ left, bottom }))(document.querySelector('[data-x-menu]').getBoundingClientRect())")
            await pg.click(ENTRY)
            await pg.wait_for_timeout(300)
            got = await pg.evaluate("""([name, box]) => {
              const m = document.querySelector('[data-13c37-menu]'), at = m && m.getBoundingClientRect();
              const rows = m && [...m.querySelectorAll('[role=menuitem]')];
              const text = (r) => { const range = document.createRange(); range.selectNodeContents(r.lastChild); return Math.round(range.getBoundingClientRect().left); };
              return m && { rows: rows.map((r) => r.textContent), corner: Math.abs(at.left - box.left) < 1 && Math.abs(at.bottom - box.bottom) < 1,
                icon: !!rows.find((r) => r.textContent === name).querySelector('svg path'), aligned: new Set(rows.map(text)).size === 1 };
            }""", [NAME, box])
            check(f'N8 {layout}: two scripts: the list opens where x\'s menu was, in order, labels in line with and without an icon',
                  got == {'rows': sorted([NAME, OTHER_NAME]), 'corner': True, 'icon': True, 'aligned': True} and await has(pg, PANEL, XMENU) == [False, False], got)
            at = [await pg.evaluate(FOCUS)]
            for key in ('ArrowDown', 'ArrowDown', 'ArrowUp'):
                await pg.keyboard.press(key)
                at.append(await pg.evaluate(FOCUS))
            first, last = sorted([NAME, OTHER_NAME])
            check(f'N9 {layout}: the list has the focus and the arrow keys walk it', at == [first, last, first, last], at)
            await pg.click(f'{LIST} >> text={NAME}')
            await pg.wait_for_timeout(100)
            got = await has(pg, PANEL, LIST)
            check(f'N10 {layout}: the {NAME} row opens its panel and closes the list', got == [True, False], got)
            await pg.keyboard.press('Escape')
            await scripts(pg)
            await pg.keyboard.press('Escape')
            m1 = await has(pg, LIST)
            await scripts(pg)
            await pg.mouse.click(700, 600)
            m2 = await has(pg, LIST)
            check(f'N11 {layout}: esc and a click elsewhere close the list', m1 + m2 == [False, False], m1 + m2)
            await scripts(pg)
            await pg.click(f'{LIST} >> text={OTHER_NAME}')
            got = [await pg.evaluate("window.__other"), *await has(pg, PANEL)]
            check(f'N12 {layout}: the other script\'s row is its own', got == [1, False], got)

            await more(pg)
            at = []
            for key in ('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowDown'):
                await pg.keyboard.press(key)
                at.append(await pg.evaluate(FOCUS))
            await pg.keyboard.press('Enter')
            await pg.wait_for_timeout(300)
            got = await has(pg, LIST, XMENU)
            lists, space, entry, settings = X_ROWS
            check(f'N13 {layout}: arrow keys walk x\'s menu with the entry in place, enter opens it',
                  at == [lists, space, entry, settings, entry, space, entry] and got == [True, False], [at, got])
            check(f'N14 {layout}: no page errors', not st['errs'], st['errs'][:2])
            await b.close()

        # a script from before the move is installed too and keeps adding its entry to the nav
        b, pg, st = await setup(p, 'layout=new&older=1')
        await more(pg)
        got = [await pg.evaluate("getComputedStyle(document.querySelector('nav [data-13c37-settings]')).display"), await pg.evaluate(ROWS)]
        check('N15 an older script\'s entry in the nav is hidden, the one in More is there', got == ['none', X_ROWS], got)
        await b.close()

    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
