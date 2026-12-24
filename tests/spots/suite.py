"""Release checks for the self-check of xtweaks (watchSpots in src/core.js).

Runs the userscript in headless Chromium on a simulated post list (fixture.html), for the x-web layout (?layout=new) and
the old one (?layout=old), with the spots the modules need in place or renamed (?break=…). The page's clock is
playwright's, so a minute passes at once. The userscript manager's GM_* functions are stand-ins; no real x traffic.
Build first: node build.js

    pip install -r tests/requirements.txt && python -m playwright install chromium
    python tests/spots/suite.py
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
  const store = JSON.parse(new URLSearchParams(location.search).get('store') || '{}');
  if (new URLSearchParams(location.search).has('standalone')) window.xembedLoaded = window.xsaveLoaded = true;
  window.GM_info = { script: { version: 'TEST' } };
  window.unsafeWindow = window;
  window.GM_getValue = (k, d) => store[k] ?? d;
  window.GM_setValue = (k, v) => { store[k] = v; };
  window.GM_registerMenuCommand = () => {};
  window.GM_setClipboard = () => {};
  window.GM_xmlhttpRequest = (o) => { fetch('/__gm?' + o.url); };
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
})();"""

# a filter is on, so the filter module has something to look for
FILTER = {'filter': {'words': True, 'list': 'nothing here matches'}}
LINES = {
    'like': 'save: no download button on posts with photos',
    'share': 'embed: share button not found',
    'photo': 'viewer: photo links not found',
    'row': 'filter: rows of the post list not found',
}

def line(part, layout):
    return f'[xtweaks] TEST: {LINES[part]} ({layout} layout). x may have changed its page'

async def page(b, layout, query='', path='/home', store=FILTER):
    """the fixture right after loading: (page, the script's lines, requests since loading, page errors)"""
    ctx = await b.new_context(viewport={'width': 1000, 'height': 700})
    html = (BASE / 'fixture.html').read_text(encoding='utf-8')
    async def x(r): await r.fulfill(body=html, content_type='text/html')
    async def img(r): await r.fulfill(body='<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', content_type='image/svg+xml')
    await ctx.route('https://x.com/**', x)
    await ctx.route('https://pbs.twimg.com/**', img)
    # before the userscript, or its timer runs on the real clock
    await ctx.clock.install()
    await ctx.add_init_script(SHIMS)
    await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    lines, requests, errs = [], [], []
    pg.on('console', lambda m: '[xtweaks]' in m.text and m.type in ('warning', 'error') and lines.append(m.text))
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(f'https://x.com{path}?layout={layout}&store={urllib.parse.quote(json.dumps(store))}{query}')
    pg.on('request', lambda r: requests.append(r.url))
    return pg, lines, requests, errs

async def layout_checks(b, layout):
    async def after(query='', seconds=60, **kw):
        pg, lines, requests, errs = await page(b, layout, query, **kw)
        await pg.clock.run_for(seconds * 1000)
        await pg.context.close()
        return lines, requests, errs

    lines, requests, errs = await after()
    check(f'S1 {layout}: a page the script knows: no line in a minute', lines == [], lines)
    check(f'S2 {layout}: no request, no page error', requests == [] and errs == [], (requests, errs))
    for part in LINES:
        lines, requests, errs = await after(f'&break={part}')
        check(f'S3 {layout}: {part} renamed: exactly one line, for the module that needs it', lines == [line(part, layout)], lines)
        check(f'S4 {layout}: {part} renamed: no request, no page error', requests == [] and errs == [], (requests, errs))
    every = '&break=' + ','.join(LINES)
    lines, *_ = await after(every)
    check(f'S5 {layout}: everything renamed: one line per module', sorted(lines) == sorted(line(p, layout) for p in LINES), lines)
    check(f'S6 {layout}: the lines hold nothing about the posts', lines and not any(t in ' '.join(lines) for t in ('someone', 'secret', 'status', '100')), lines)
    lines, *_ = await after(every, path='/someone/status/1000')
    check(f'S7 {layout}: also on a post page', len(lines) == len(LINES), lines)
    for path in ('/notifications', '/someone/media', '/someone', '/i/bookmarks', '/someone/status/1000/photo/1'):
        lines, *_ = await after(every, path=path)
        check(f'S8 {layout}: not on {path}', lines == [], lines)

    lines, *_ = await after(every + '&posts=0')
    check(f'S9 {layout}: a page without posts: no line', lines == [], lines)
    lines, *_ = await after(every + '&posts=2')
    check(f'S10 {layout}: two posts are too few to tell: no line', lines == [], lines)
    for kind in ('quote', 'video', 'ad', 'article'):
        lines, *_ = await after(f'&photos={kind}')
        check(f'S11 {layout}: {kind} images have no photo link: no line', lines == [], lines)

    # loading: no posts for a while, then posts whose parts come late
    pg, lines, *_ = await page(b, layout, '&posts=0')
    await pg.clock.run_for(30000)
    await pg.evaluate("b => window.__render(b)", ','.join(LINES))
    await pg.clock.run_for(11000)
    await pg.evaluate("window.__render()")
    await pg.clock.run_for(60000)
    check(f'S12 {layout}: a slow page that is complete in the end: no line', lines == [], lines)
    # once found, a spot is not looked for again
    await pg.evaluate("b => window.__render(b)", ','.join(LINES))
    await pg.clock.run_for(60000)
    check(f'S13 {layout}: a spot found once is settled until the next load', lines == [], lines)
    await pg.context.close()

    pg, lines, *_ = await page(b, layout, every)
    await pg.evaluate("Object.defineProperty(document, 'hidden', { get: () => window.__hidden ?? true })")
    await pg.clock.run_for(60000)
    hidden = list(lines)
    await pg.evaluate("window.__hidden = false")
    await pg.clock.run_for(60000)
    check(f'S14 {layout}: nothing while the tab is hidden, the lines once it shows', hidden == [] and len(lines) == len(LINES), (hidden, lines))
    await pg.context.close()

    for part, module in (('like', 'save'), ('share', 'embed'), ('photo', 'viewer'), ('row', 'filter')):
        lines, *_ = await after(every, store={**FILTER, 'modules': {module: False}})
        check(f'S15 {layout}: {module} switched off: no line for it, the others stay', sorted(lines) == sorted(line(p, layout) for p in LINES if p != part), lines)
    lines, *_ = await after(every, store={'embed': {'shareMenu': False}})
    check(f'S16 {layout}: no filter on, copy link and button off: no line for them', sorted(lines) == sorted(line(p, layout) for p in ('like', 'photo')), lines)
    lines, *_ = await after(every + '&standalone=1')
    check(f'S17 {layout}: the single scripts do the work: only the filter has a line', lines == [line('row', layout)], lines)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        await asyncio.gather(*(layout_checks(b, layout) for layout in ('new', 'old')))
        await b.close()
    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
