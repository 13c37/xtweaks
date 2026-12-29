"""Release checks for the self-check of xtweaks (watchSpots in src/core.js).

Runs the userscript in headless Chromium on a simulated post list (fixture.html), for the x-web layout (?layout=new) and
the old one (?layout=old), with the spots the modules need in place or renamed (?break=…). The page's clock is
playwright's, so a minute passes at once. The userscript manager's GM_* functions are stand-ins; no real x traffic.
Build first: node build.js
Without an argument it also builds the single scripts (xsave, xembed) and checks what the core does differently in them.

    pip install -r tests/requirements.txt && python -m playwright install chromium
    python tests/spots/suite.py
"""
import asyncio, json, os, subprocess, sys, tempfile, urllib.parse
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
  window.__store = store;
  window.GM_registerMenuCommand = (name, fn) => { window.__menu = fn; };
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

# x-web's data behind the posts: what is renamed → the filter's line
NO_DATA = 'filter: data of the posts not found'
DATA = {
    'fiber': NO_DATA, 'store': NO_DATA, 'entry': NO_DATA, 'author': NO_DATA,
    'viewer': "filter: your account not found in x's data",
    'text': 'filter: text of the posts not found',
}
REPLIES = {'filter': {'verified': True}}
POST_PAGE = '/someone/status/1000'

def line(part, layout):
    return f'[xtweaks] TEST: {(LINES | DATA).get(part, part)} ({layout} layout). x may have changed its page'

async def page(b, layout, query='', path='/home', store=FILTER, script=SCRIPT, tag='[xtweaks]'):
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
    await ctx.add_init_script(path=script)
    pg = await ctx.new_page()
    lines, requests, errs = [], [], []
    pg.on('console', lambda m: tag in m.text and m.type in ('warning', 'error') and lines.append(m.text))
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

async def data_checks(b):
    async def after(query='', **kw):
        pg, lines, requests, errs = await page(b, 'new', query, **kw)
        await pg.clock.run_for(60000)
        await pg.context.close()
        return lines, requests, errs

    for part in DATA:
        lines, requests, errs = await after(f'&break={part}')
        check(f'D1 {part} renamed in x\'s data: exactly one line', lines == [line(part, 'new')], lines)
        check(f'D2 {part} renamed: no request, no page error', requests == [] and errs == [], (requests, errs))
    lines, *_ = await after('&nodata=5')
    check('D3 no post has data: one line', lines == [line('entry', 'new')], lines)
    lines, *_ = await after('&nodata=4')
    check('D4 four of five posts have no data: no line', lines == [], lines)
    lines, *_ = await after('&nodata=2&posts=2')
    check('D5 two posts without data are too few to tell: no line', lines == [], lines)
    lines, *_ = await after('&nodata=3&break=text')
    check('D6 two posts with data are too few to tell about their text: no line', lines == [], lines)
    lines, *_ = await after('&break=text&notes=1')
    check('D7 long posts have a text of their own: a renamed post text still gets its line', lines == [line('text', 'new')], lines)
    lines, *_ = await after('&break=text', store={'filter': {'ads': True}})
    check('D8 word filter off: no line about text', lines == [], lines)
    for part in ('entry', 'text', 'viewer'):
        lines, *_ = await after(f'&break={part}', store={'filter': {}})
        check(f'D9 no filter on, {part} renamed: no line', lines == [], lines)

    lines, *_ = await after('&loggedout=1', path=POST_PAGE)
    check('D10 logged out on a post page: no line', lines == [], lines)
    for part in ('blue', 'follow'):
        lines, *_ = await after(f'&break={part}', store=REPLIES, path=POST_PAGE)
        check(f'D11 {part} renamed on a post page: one line', lines == [line('filter: blue checks or follows not found', 'new')], lines)
        lines, *_ = await after(f'&break={part}', path=POST_PAGE)
        check(f'D12 {part} renamed, blue-check filter off: no line', lines == [], lines)
        lines, *_ = await after(f'&break={part}', store=REPLIES)
        check(f'D13 {part} renamed on the home feed, where that filter does nothing: no line', lines == [], lines)
    lines, *_ = await after(store=REPLIES, path=POST_PAGE)
    check('D14 a post page with everything in place: no line', lines == [], lines)
    lines, *_ = await after('&mine=1', store=REPLIES, path=POST_PAGE)
    check('D15 only your own posts, which have no follow data: no line', lines == [], lines)

    # x's internals throw once the filter itself has given up looking (10 s): its line, and the other modules are still checked
    pg, lines, *_ = await page(b, 'new', '&break=like,store')
    await pg.clock.run_for(12000)
    await pg.evaluate("document.querySelectorAll('li > div').forEach((e) => Object.defineProperty(e, '__reactFiber$x', { get() { throw new Error('changed'); } }))")
    await pg.clock.run_for(60000)
    check('D16 an error in x\'s data stops no other check', sorted(lines) == sorted([line('like', 'new'), line('entry', 'new')]), lines)
    await pg.context.close()

    # data that comes late, then a page that changes
    pg, lines, *_ = await page(b, 'new', '&break=entry')
    await pg.clock.run_for(11000)
    await pg.evaluate("window.__render()")
    await pg.clock.run_for(60000)
    check('D17 data that comes late: no line', lines == [], lines)
    await pg.context.close()

# single script → its module's spot, that spot's line, a text field of its panel, a stored value for it
SINGLES = {
    'xsave': ('like', 'save: no download button on posts with photos', 'save.filename', {'filename': '{id}'}),
    'xembed': ('share', 'embed: share button not found', 'embed.custom', {'domain': 'custom', 'custom': 'example.com'}),
}

async def single_checks(b, name, folder):
    part, text, field, saved = SINGLES[name]
    script = Path(folder) / f'{name}.user.js'
    subprocess.run(['node', str(BASE.parent.parent / 'build.js'), name, str(script)], check=True, stdout=subprocess.DEVNULL)
    kw = {'script': script, 'tag': f'[{name}]', 'store': {'settings': saved}}
    for layout in ('new', 'old'):
        for query, want in (('', []), (f'&break={part}', [f'[{name}] TEST: {text} ({layout} layout). x may have changed its page'])):
            pg, lines, requests, errs = await page(b, layout, query, **kw)
            await pg.clock.run_for(60000)
            check(f'G1 {name} {layout}: {part + " renamed: its own line" if query else "nothing renamed: no line"}', lines == want and requests == [] and errs == [], (lines, requests, errs))
            await pg.context.close()

        # users' settings live under `settings`: read from there, saved there, and nothing else is stored
        pg, _, _, errs = await page(b, layout, **kw)
        await pg.evaluate('window.__menu()')
        el = pg.locator(f'[data-key="{field}"]')
        key = field.split('.')[1]
        check(f'G2 {name} {layout}: the panel shows the stored settings', await el.input_value() == saved[key], await el.input_value())
        check(f'G3 {name} {layout}: its own class names, no module switch', await pg.evaluate(
            "n => [!!document.querySelector(`.${n}-panel`), !!document.querySelector(`.${n}-head, [class^='xt-']`)]", name) == [True, False])
        await el.fill('new.example')
        await pg.clock.run_for(2000)
        got = await pg.evaluate('window.__store')
        check(f'G4 {name} {layout}: a change is saved under the same key, nothing else is stored', list(got) == ['settings'] and got['settings'][key] == 'new.example' and errs == [], (got, errs))
        await pg.context.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        with tempfile.TemporaryDirectory() as folder:
            singles = [] if len(sys.argv) > 1 else [single_checks(b, name, folder) for name in SINGLES]
            await asyncio.gather(*(layout_checks(b, layout) for layout in ('new', 'old')), data_checks(b), *singles)
        await b.close()
    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
