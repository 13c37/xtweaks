"""Release checks for the volume module of xtweaks.

Runs the userscript in headless Chromium on a simulated x.com page with one video (fixture.html), for the x-web
layout (?layout=new) and the old one (?layout=old). The userscript manager's GM_* functions are stand-ins; no real
x traffic. Build first: node build.js

    pip install -r tests/requirements.txt && python -m playwright install chromium
    python tests/volume/suite.py
"""
import asyncio, json, os, sys, urllib.parse
from pathlib import Path
from playwright.async_api import async_playwright

BASE = Path(__file__).resolve().parent
SCRIPT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else BASE.parent.parent / 'xtweaks.user.js'
R = []

def check(name, ok, info=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  [' + str(info) + ']') if info != '' else ''), flush=True)

SHIMS = r"""(() => {
  const Q = new URLSearchParams(location.search);
  if (Q.get('mods') && localStorage.getItem('gm:modules') === null) localStorage.setItem('gm:modules', Q.get('mods'));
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

async def setup(p, layout, query=''):
    b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1000, 'height': 700})
    st = {'errs': []}
    html = (BASE / 'fixture.html').read_text(encoding='utf-8')
    async def x(r): await r.fulfill(body=html, content_type='text/html')
    await ctx.route('https://x.com/**', x)
    await ctx.add_init_script(SHIMS)
    await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: st['errs'].append(str(e)))
    await pg.goto(f'https://x.com/home?layout={layout}{query}')
    await pg.evaluate("document.getElementById('player').scrollIntoView({block: 'center'})")
    await pg.wait_for_timeout(200)
    return b, pg, st

async def wheel(pg, sel, dy, times=1):
    """wheel over the middle of sel; returns (arrow keys x's slider got, how far the page scrolled)"""
    await pg.evaluate("window.__keys = []; window.__y = scrollY")
    box = await pg.locator(sel).bounding_box()
    await pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    for _ in range(times):
        await pg.mouse.wheel(0, dy)
    await pg.wait_for_timeout(250)
    return await pg.evaluate("[window.__keys, scrollY - window.__y]")

async def main():
    async with async_playwright() as p:
        for layout in ('new', 'old'):
            b, pg, st = await setup(p, layout)
            keys, moved = await wheel(pg, '#mute', -100)
            check(f'V1 {layout}: wheel up over the mute button turns x\'s slider up one step, the page stays', keys == ['ArrowUp'] and moved == 0, (keys, moved))
            keys, moved = await wheel(pg, '#vol', 100, 2)
            check(f'V2 {layout}: two notches down over the slider: two steps down', keys == ['ArrowDown', 'ArrowDown'] and moved == 0, (keys, moved))
            keys, moved = await wheel(pg, '#seek', 100)
            check(f'V3 {layout}: the seek bar is left to x, the page scrolls', keys == [] and moved > 0, (keys, moved))
            await pg.evaluate("document.getElementById('player').scrollIntoView({block: 'center'})")
            keys, moved = await wheel(pg, 'video', 100)
            check(f'V4 {layout}: over the video itself the page scrolls', keys == [] and moved > 0, (keys, moved))
            await pg.evaluate("document.getElementById('player').scrollIntoView({block: 'center'})")
            keys, moved = await wheel(pg, '#play', 100)
            check(f'V5 {layout}: over another player button the page scrolls', keys == [] and moved > 0, (keys, moved))
            await pg.evaluate("document.getElementById('player').scrollIntoView({block: 'center'})")
            keys, moved = await wheel(pg, '#mute', -30, 4)
            check(f'V6 {layout}: small touchpad deltas add up to one step', keys == ['ArrowUp'] and moved == 0, (keys, moved))
            keys, moved = await wheel(pg, '#mute', -300)
            check(f'V6b {layout}: three notches chrome merged into one event: three steps', keys == ['ArrowUp'] * 3 and moved == 0, (keys, moved))
            # rule 9: an x layer over the control gets the wheel, not the slider below it
            await pg.evaluate("document.getElementById('layer').style.display = 'block'")
            keys, moved = await wheel(pg, '#mute', -100)
            check(f'V7 {layout}: with an x layer on top the slider below gets nothing', keys == [], (keys, moved))
            check(f'V8 {layout}: no page errors', not st['errs'], st['errs'][:2])
            await b.close()

        b, pg, st = await setup(p, 'new', '&mods=' + urllib.parse.quote(json.dumps({'volume': False})))
        keys, moved = await wheel(pg, '#mute', 100)
        check('V9 switched off: the wheel scrolls the page as without the script', keys == [] and moved > 0, (keys, moved))
        await b.close()

    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
