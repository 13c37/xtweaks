"""Release checks for xtweaks.

Runs the userscript in headless Chromium on simulated x.com pages for the old layout (fixture.html) and the
x-web layout (fixture_new.html). The userscript manager's GM_* functions and the clipboard are stand-ins that
record what the script writes; no real x traffic. Build first: node build.js

    pip install -r tests/requirements.txt && python -m playwright install chromium
    python tests/embed/suite.py                # tests ../xtweaks.user.js
    python tests/embed/suite.py path/to/other.user.js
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

def fx(user, id, extra='', domain='vxtwitter.com'): return f'https://{domain}/{user}/status/{id}{extra}'

def gif(id): return f'https://gifconvert.vxtwitter.com/tweet_video/{id}.avif?name=orig'

# runs before the userscript, at document start: stand-ins for the userscript manager and the clipboard
SHIMS = r"""(() => {
  const Q = new URLSearchParams(location.search);
  window.__clip = []; window.__menu = []; window.__opened = 0;
  if (Q.get('cfg') && localStorage.getItem('gm:embed') === null) localStorage.setItem('gm:embed', Q.get('cfg'));
  if (Q.get('mods') && localStorage.getItem('gm:modules') === null) localStorage.setItem('gm:modules', Q.get('mods'));
  if (Q.has('xembed')) window.xembedLoaded = true;  // the standalone xembed ran first
  window.GM_info = { script: { version: 'TEST' } };
  window.unsafeWindow = window;
  window.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); };
  window.GM_setValue = (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v));
  window.GM_registerMenuCommand = (name, fn) => window.__menu.push({ name, fn });
  window.GM_setClipboard = (text) => window.__clip.push(['gm', text]);
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
  navigator.clipboard.writeText = (text) => { window.__clip.push(['x', text]); return Promise.resolve(); };
  document.addEventListener('13c37:settings-open', () => window.__opened++);
})();"""

def cfg(**kw): return '?cfg=' + urllib.parse.quote(json.dumps(kw))

async def setup(p, layout='old', path='/home', query='', copies=1):
    b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1280, 'height': 900})
    st = {'errs': []}
    html = (BASE / ('fixture.html' if layout == 'old' else 'fixture_new.html')).read_text(encoding='utf-8')
    async def x(r): await r.fulfill(body=html, content_type='text/html')
    await ctx.route('https://x.com/**', x)
    await ctx.add_init_script(SHIMS)
    for _ in range(copies):
        await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: st['errs'].append(str(e)))
    await goto(pg, 'https://x.com' + path + query)
    return b, pg, st

async def goto(pg, url):
    await pg.goto(url)
    await pg.wait_for_function('window.__ready === true')
    await pg.wait_for_timeout(200)

async def ev(pg, js, arg=None): return await pg.evaluate(js, arg)
async def clip(pg): return await ev(pg, 'window.__clip.splice(0)')
async def xtoast(pg): return await ev(pg, 'window.__xtoast')
async def toast(pg): return await ev(pg, "() => document.querySelector('.xt-toast')?.textContent ?? null")
async def menu_open(pg): return await ev(pg, "() => !!document.querySelector('[role=menu]')")

SHARE = {'old': 'button[aria-label="Share post"]', 'new': '[data-engagement-action="share"]'}

async def share(pg, layout, scope):
    await pg.click(f'{scope} {SHARE[layout]}')
    await pg.wait_for_timeout(150)

async def item_text(pg):
    return await ev(pg, "() => document.querySelector('[role=menuitem][data-xt-embed]')?.textContent.trim() ?? null")

async def buttons(pg):
    """[post id, label, sits right after the share button's slot, icon size, hit area, colour]"""
    return await ev(pg, """() => [...document.querySelectorAll('.xt-embed-btn')].map((b) => {
        const prev = b.previousElementSibling;
        const share = prev && (prev.matches('[data-engagement-action=share], [aria-label="Share post"]') ? prev
          : prev.querySelector('[data-engagement-action=share], [aria-label="Share post"]'));
        return [b.closest('article')?.id.slice(1) ?? 'viewer', b.title, !!share,
                Math.round(b.querySelector('svg').getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height),
                getComputedStyle(b).color];
    })""")

# ── layouts ──────────────────────────────────────────────────────────────────
async def layout_checks(p, layout):
    T = 'N' if layout == 'new' else 'O'
    b, pg, st = await setup(p, layout)
    await share(pg, layout, '#t1001')
    got = await item_text(pg)
    check(f'{T}1 share menu: copy link is relabelled', got == 'Copy embed link', got)
    await pg.click('[role=menuitem][data-xt-embed]'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check(f"{T}2 share menu: copies the embed link instead of x's, x's own handler doesn't run",
          got == [['gm', fx('nasa', '1001')]] and await xtoast(pg) == 0, got)
    check(f'{T}3 share menu: closed after copying', not await menu_open(pg))
    got = await toast(pg)
    check(f'{T}4 toast names the domain', got == 'Copied vxtwitter.com link', got)

    await share(pg, layout, '#t1002')
    await pg.click('[role=menuitem][data-xt-embed]'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check(f'{T}5 a post with a quote copies the outer post', got == [['gm', fx('alice', '1002')]], got)

    await share(pg, layout, '#t1001')
    await pg.focus('[role=menuitem][data-xt-embed]'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check(f'{T}6 share menu: enter on the item copies', got == [['gm', fx('nasa', '1001')]] and not await menu_open(pg), got)

    focus = '#t1001' if layout == 'old' else '[data-href="/nasa/status/1001"]'
    await pg.focus(focus); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check(f'{T}7 ctrl+c on a focused post copies its embed link', got == [['gm', fx('nasa', '1001')]], got)
    quote = '#t1002 [role=link]' if layout == 'old' else '[data-href="/bob/status/1003"]'
    await pg.focus(quote); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check(f'{T}8 ctrl+c on a focused quote copies the outer post', got == [['gm', fx('alice', '1002')]], got)
    await ev(pg, "() => getSelection().selectAllChildren(document.querySelector('#t1001 [data-testid=tweetText], #t1001 p'))")
    await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check(f'{T}9 ctrl+c with text selected is left alone', got == [], got)
    await ev(pg, '() => getSelection().removeAllRanges()')
    await pg.focus(focus); await pg.keyboard.press('Control+Shift+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check(f'{T}9b ctrl+shift+c is left to the browser', got == [], got)
    # a reply box inside the post, as a plain field and as the rich text box x writes posts in
    for field in ("document.createElement('textarea')", "Object.assign(document.createElement('div'), { contentEditable: 'true' })"):
        await ev(pg, "() => { const f = " + field + "; f.id = 'field'; document.querySelector('#t1001').append(f); f.focus(); }")
        focused = await ev(pg, "() => document.activeElement.id")
        await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        check(f"{T}9c ctrl+c while typing copies nothing ({'textarea' if 'textarea' in field else 'rich text box'})", focused == 'field' and got == [], (focused, got))
        await ev(pg, "() => document.getElementById('field').remove()")
    if layout == 'old':
        # a promoted post has no date link of its own; the photo in its quote links to the quoted post
        await ev(pg, """() => { const t = document.querySelector('#t1002'); t.querySelector('time').parentElement.remove();
            t.querySelector('[role=link]').insertAdjacentHTML('beforeend', '<a href="/bob/status/1003/photo/1">photo</a>'); }""")
        await pg.focus('#t1002'); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        check('O9d a post without a link of its own is never taken for the one it quotes', got == [], got)

    got = await ev(pg, "() => document.querySelectorAll('.xt-embed-btn').length")
    check(f'{T}10 no copy button by default', got == 0, got)
    check(f'{T}11 no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    # x's own copy link in a language the script can't read: the clipboard fallback rewrites it
    b, pg, st = await setup(p, layout, query='?lang=fi')
    await share(pg, layout, '#t1001')
    found = await item_text(pg)
    await pg.click('#copy'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check(f"{T}12 unknown menu: x's copy link still ends up as the embed link, without its tracking parameters",
          found is None and got == [['x', fx('nasa', '1001')]], (found, got))
    check(f'{T}13 unknown menu: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    b, pg, st = await setup(p, layout, query=cfg(button=True))
    await pg.wait_for_timeout(400)  # the button's colour transition
    got = await buttons(pg)
    size, box, colour = (22, 38, 'rgb(113, 118, 123)') if layout == 'new' else (20, 36, 'rgb(83, 100, 113)')
    want = [[i, 'Copy embed link', True, size, box, colour] for i in ('1001', '1002', '1004')[:3 if layout == 'new' else 2]]
    if layout == 'new':
        got_bar = await ev(pg, "() => [...document.querySelectorAll('article:not(.outer)')].filter((a) => a.querySelector('.bar')).map((a) => [a.id, a.querySelector('.bar').getAttribute('role'), a.querySelectorAll('.bar > .xt-embed-btn').length])")
        check("N14b button: also on a post without any reply, repost or like, whose bar has no role", got_bar == [['t1001', None, 1], ['t1002', 'group', 1], ['t1004', 'group', 1]], got_bar)
    want_buttons = want
    check(f"{T}14 button: one per post, right after share, none on quotes, x's icon size and colour", got == want, got)
    await pg.click('#t1002 .xt-embed-btn'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    state = await ev(pg, "() => document.querySelector('#t1002 .xt-embed-btn').dataset.state")
    check(f'{T}15 button: copies and shows done', got == [['gm', fx('alice', '1002')]] and state == 'done', (got, state))
    await pg.wait_for_timeout(2200)
    state = await ev(pg, "() => document.querySelector('#t1002 .xt-embed-btn').dataset.state")
    check(f'{T}16 button: back to idle after 2 s', state == 'idle', state)
    check(f'{T}17 button: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    b, pg, st = await setup(p, layout, query=cfg(shareMenu=False, ctrlC=False, toast=False))
    await share(pg, layout, '#t1001')
    found = await item_text(pg)
    await pg.click('#copy'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    await pg.focus(focus); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got += await clip(pg)
    want = 'https://x.com/nasa/status/1001' + ('?s=20' if layout == 'old' else '?s=46&t=abc')
    check(f"{T}18 share menu and ctrl+c off: x's copy link works as before", found is None and got == [['x', want]] and await xtoast(pg) == 1, (found, got))
    check(f'{T}19 toast off: no toast', await toast(pg) is None)
    await b.close()

    if layout == 'new':
        b, pg, st = await setup(p, layout, query=cfg(button=True) + '&outer=1')
        await pg.wait_for_timeout(400)
        got = await buttons(pg)
        check('N14c button: a group around the posts is never taken for a bar', got == want_buttons, got)
        await b.close()

async def viewer(p):
    for query, extra, tag in (('', '/photo/2', 'V1 photo viewer: copies the post with /photo/2'),
                              (cfg(photo=False), '', 'V2 photo viewer, photo number off: the post without /photo/n')):
        b, pg, st = await setup(p, 'new', '/nasa/status/1001/photo/2', query)
        await share(pg, 'new', '[role=dialog]')
        await pg.click('[role=menuitem][data-xt-embed]'); await pg.wait_for_timeout(150)
        got = await clip(pg)
        check(tag, got == [['gm', fx('nasa', '1001', extra)]], got)
        if not query:
            await pg.focus('[role=dialog] [data-engagement-action=like] button'); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
            got = await clip(pg)
            check('V3 photo viewer: ctrl+c copies the photo link', got == [['gm', fx('nasa', '1001', '/photo/2')]], got)
            check('V4 photo viewer: no page errors', not st['errs'], st['errs'][:2])
        await b.close()

    b, pg, st = await setup(p, 'new', '/nasa/status/1001/photo/2', cfg(button=True))
    got = [x[:3] for x in await buttons(pg) if x[0] == 'viewer']
    await pg.click('[role=dialog] .xt-embed-btn'); await pg.wait_for_timeout(100)
    copied = await clip(pg)
    check('V4b photo viewer: one button after share, copies the photo link', got == [['viewer', 'Copy embed link', True]] and copied == [['gm', fx('nasa', '1001', '/photo/2')]], (got, copied))
    await b.close()

    # /mediaviewer: same dialog, another address; no per-route list in the script
    b, pg, st = await setup(p, 'new', '/nasa/status/1001/mediaviewer')
    await pg.focus('[role=dialog] [data-engagement-action=like] button'); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check('V5 media viewer on /mediaviewer: ctrl+c copies the post from the address', got == [['gm', fx('nasa', '1001')]], got)
    check('V6 media viewer: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def rules(p):
    # shared x ui rules (xtweaks docs/x-ui-rules.md)
    b, pg, st = await setup(p, 'new', '/nasa', cfg(button=True))
    await share(pg, 'new', '#profile')
    found = await item_text(pg)
    await pg.click('#copy'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check("R1 profile share: no post behind it, x's copy link is left alone",
          found is None and got == [['x', 'https://x.com/nasa?s=46&t=abc']] and await xtoast(pg) == 1, (found, got))
    got = await ev(pg, "() => !!document.querySelector('#profile .xt-embed-btn, #profile + .xt-embed-btn')")
    check('R2 profile share: no copy button', not got)
    check('R3 profile: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    for tag, other in (('R4', 'xt-save-btn'), ('R4b', 'xsave-btn')):
        b, pg, st = await setup(p, 'new', query=cfg(button=True) + '&xsave=' + other)
        got = await ev(pg, """(other) => [...document.querySelectorAll('[role=group]')].map((g) => {
            const b = g.querySelector('.xt-embed-btn');
            return !!b && b.previousElementSibling?.matches('.' + other) && b.previousElementSibling.previousElementSibling.contains(g.querySelector('[data-engagement-action=share]'));
        })""", other)
        check(f'{tag} button order: share, download (.{other}), copy embed', got and all(got), got)
        check(f'{tag} button order: no page errors', not st['errs'], st['errs'][:2])
        await b.close()

    b, pg, st = await setup(p, 'new', query=cfg(button=True) + '&bare=1')
    await share(pg, 'new', '#bare')
    await pg.click('[role=menuitem][data-xt-embed]'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check('R6 a post wrapper without an article: the share menu copies its post', got == [['gm', fx('dave', '1005')]], got)
    await pg.click('#bare .xt-embed-btn'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check('R7 a post wrapper without an article: the button copies its post', got == [['gm', fx('dave', '1005')]], got)
    check('R8 bare wrapper: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    # rule 9: x's own layers work exactly as without the script
    b, pg, st = await setup(p, 'new', '/nasa/status/1001', '?likes=1')
    await pg.focus('#follow'); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check('R9 a dialog that is no media viewer (likes list) on a status page keeps ctrl+c', got == [], got)
    await pg.focus('[data-href="/nasa/status/1001"]'); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check('R10 a focused post under an open x dialog keeps ctrl+c', got == [], got)
    await b.close()
    for layout in ('new', 'old'):
        b, pg, st = await setup(p, layout)
        await share(pg, layout, '#t1001')
        focus = '#t1002' if layout == 'old' else '[data-href="/alice/status/1002"]'
        await pg.focus(focus); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        check(f'R11 {layout}: a focused post under an open x menu keeps ctrl+c', got == [], got)
        check(f'R12 {layout}: no page errors', not st['errs'], st['errs'][:2])
        await b.close()

async def domains(p):
    cases = ((cfg(domain='o.fixupx.com'), 'o.fixupx.com', 'D1 preset domain'),
             (cfg(domain='custom', custom='g.fixupx.com'), 'g.fixupx.com', 'D2 custom domain'),
             (cfg(domain='custom', custom='not a host'), 'vxtwitter.com', 'D3 an invalid custom domain falls back to vxtwitter.com'),
             (cfg(domain='retired.example'), 'vxtwitter.com', 'D4 a saved preset that was taken out of the list falls back to vxtwitter.com'))
    for query, domain, tag in cases:
        b, pg, st = await setup(p, 'old', query=query)
        await pg.focus('#t1001'); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        check(tag, got == [['gm', fx('nasa', '1001', domain=domain)]], got)
        await b.close()

async def gifs(p):
    for layout in ('new', 'old'):
        T = 'G' if layout == 'new' else 'GO'
        b, pg, st = await setup(p, layout, query='?gif=1')
        stars = """() => [...document.querySelectorAll('.xt-embed-gif')].map((b) => {
            const badge = b.previousElementSibling, r = b.getBoundingClientRect(), g = badge?.getBoundingClientRect();
            if (!badge) return [b.closest('.player').id, b.title, 'no badge'];
            return [b.closest('.player').id, b.title, badge.textContent.trim(), Math.round(r.width), Math.round(r.height), Math.round(r.top - g.top), r.left > g.right - 1, getComputedStyle(b).backgroundColor === getComputedStyle(badge).backgroundColor];
        })"""
        got = await ev(pg, stars)
        want = [[i, 'Copy GIF link', 'GIF', 24, 24, 0, True, True] for i in ('g1', 'g2')]
        check(f"{T}1 star: right after the badge of every gif, also in a quote, none on a video, x's badge size and colour", got == want, got)
        await pg.click('#g1 .xt-embed-gif'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        state = await ev(pg, "() => [document.querySelector('#g1 .xt-embed-gif').dataset.state, window.__nav]")
        check(f'{T}2 star: copies the gif link, shows done, the click never reaches the post', got == [['gm', gif('HaPJ_SLX-A1')]] and state == ['done', 0], (got, state))
        check(f'{T}3 star: toast', await toast(pg) == 'Copied GIF link', await toast(pg))
        await pg.click('#g2 .xt-embed-gif'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        check(f'{T}4 star: a quoted gif copies its own link; read from the poster while the video has no address', got == [['gm', gif('HaQuoted_2')]], got)
        await ev(pg, "() => { const v = document.querySelector('#g1 video'); v.setAttribute('src', 'https://video.twimg.com/tweet_video/Reused3.mp4'); v.poster = 'https://pbs.twimg.com/tweet_video_thumb/Reused3?format=jpg'; }")
        await pg.click('#g1 .xt-embed-gif'); await pg.wait_for_timeout(100)
        got = await clip(pg)
        check(f'{T}5 star: x reuses the player for another gif: the new link', got == [['gm', gif('Reused3')]], got)
        await ev(pg, "() => { const g = document.querySelector('#g1 .badge'); const n = g.cloneNode(true); g.remove(); document.querySelector('#g1 .row').append(n); }"); await pg.wait_for_timeout(100)
        got = [x[:3] for x in await ev(pg, stars) if x[0] == 'g1']
        check(f'{T}6 star: x redraws the badge: still one star, after it', got == [['g1', 'Copy GIF link', 'GIF']], got)
        await ev(pg, "() => { const v = document.querySelector('#g1 video'); v.setAttribute('src', 'blob:x'); v.poster = ''; document.querySelector('#g1 .row').append('') }"); await pg.wait_for_timeout(100)
        got = [x[0] for x in await ev(pg, stars)]
        check(f'{T}7 star: gone when the player shows no gif any more', got == ['g2'], got)
        check(f'{T}8 star: no page errors', not st['errs'], st['errs'][:2])
        await b.close()

        b, pg, st = await setup(p, layout, query=cfg(gif=False) + '&gif=1')
        got = await ev(pg, stars)
        check(f'{T}9 star switched off: none', got == [], got)
        await b.close()

# ── settings ─────────────────────────────────────────────────────────────────
async def settings(p):
    b, pg, st = await setup(p, 'new')
    panel = """() => { const o = document.querySelector('.xt-overlay'); if (!o) return null;
        const v = Object.fromEntries([...o.querySelectorAll('[data-key^=embed]')].map((i) => [i.dataset.key.replace(/^embed\\.?/, '') || 'on', i.type === 'checkbox' ? i.checked : i.value]));
        return { ...v, dark: o.firstElementChild.classList.contains('xt-dark'), version: o.querySelector('.xt-version').textContent,
                 scheme: getComputedStyle(o.firstElementChild).colorScheme }; }"""
    async def open_panel():
        await ev(pg, "() => window.__menu.find((m) => m.name === 'settings').fn()")
        return await ev(pg, panel)
    names = await ev(pg, '() => window.__menu.map((m) => m.name)')
    check('S1 settings: one menu command, "settings"', names == ['settings'], names)
    got = await open_panel()
    defaults = {'domain': 'vxtwitter.com', 'custom': '', 'photo': True, 'shareMenu': True, 'button': False, 'gif': True, 'ctrlC': True, 'toast': True}
    check('S2 settings: shows the defaults', got and {k: got[k] for k in defaults} == defaults, got)
    check("S3 settings: dark like x's dark theme, version shown", got and got['dark'] and got['scheme'] == 'dark' and got['version'] == 'vTEST', got)
    got = await ev(pg, """() => { const r = document.querySelector('.xt-panel').getBoundingClientRect(), h = document.querySelector('.xt-panel header').getBoundingClientRect();
        return { centred: Math.abs(r.left + r.width / 2 - innerWidth / 2) < 2 && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 2,
                 header: h.height > 30 && h.top >= r.top, custom: document.querySelector('.xt-overlay input[type=text]').disabled }; }""")
    check("S14 settings: centred with its header, page styles for [role=dialog] don't leak in; custom domain off until picked", got == {'centred': True, 'header': True, 'custom': True}, got)
    check('S4 settings: announces itself on the shared 13c37:settings-open event', await ev(pg, 'window.__opened') == 1)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(50)
    check('S5 settings: esc closes', await ev(pg, panel) is None)
    await open_panel()
    await ev(pg, "() => document.dispatchEvent(new CustomEvent('13c37:settings-open'))")
    check("S6 settings: another script's panel closes this one", await ev(pg, panel) is None)
    await open_panel()
    await pg.select_option('.xt-overlay select', 'custom')
    check('S15 settings: picking custom enables the custom domain', await ev(pg, "() => !document.querySelector('.xt-overlay input[type=text]').disabled"))
    await pg.fill('.xt-overlay input[type=text]', ' https://D.FixupX.com/foo ')
    await pg.click('.xt-overlay .xt-row:has-text("copy button") input')
    await pg.wait_for_timeout(100)
    stored = await ev(pg, "() => JSON.parse(localStorage.getItem('gm:embed'))")
    saved = {**defaults, 'domain': 'custom', 'custom': 'd.fixupx.com', 'button': True}
    check('S7 settings: changes save as they are made, the custom domain cleaned', stored == saved, stored)
    await pg.click('.xt-overlay .xt-x'); await pg.wait_for_timeout(50)
    got = await ev(pg, "() => document.querySelectorAll('.xt-embed-btn').length")
    check('S8 settings: the copy button appears right after saving', got == 3, got)
    await pg.click('#t1001 .xt-embed-btn'); await pg.wait_for_timeout(100)
    got = await clip(pg)
    check('S9 settings: the new domain is used', got == [['gm', fx('nasa', '1001', domain='d.fixupx.com')]], got)
    await goto(pg, 'https://x.com/home')
    got = await open_panel()
    check('S10 settings: kept after a reload', got and {k: got[k] for k in saved} == saved, got)
    await pg.click('.xt-overlay .xt-reset')
    first = [await ev(pg, "() => document.querySelector('.xt-reset').textContent"), await ev(pg, "() => JSON.parse(localStorage.getItem('gm:embed'))")]
    await pg.click('.xt-overlay .xt-reset')
    got = await ev(pg, panel)
    stored = await ev(pg, "() => JSON.parse(localStorage.getItem('gm:embed'))")
    check('S11 settings: reset asks once more, then refills the form and stores the defaults',
          first == ['click again to reset', saved] and {k: got[k] for k in defaults} == defaults and stored == defaults, (first, got, stored))
    await pg.click('.xt-overlay .xt-x'); await pg.wait_for_timeout(50)
    await goto(pg, 'https://x.com/home?light=1')
    got = await open_panel()
    check("S12 settings: light like x's light theme", got and got['dark'] is False, got)
    await ev(pg, "() => { delete document.documentElement.dataset.theme; document.body.style.backgroundColor = 'rgb(0, 0, 0)' }"); await pg.wait_for_timeout(100)
    got = await ev(pg, panel)
    check("S12b settings: follows the old layout's body background to dark while open", got and got['dark'] is True, got)
    check('S13 settings: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def second_copy(p):
    b, pg, st = await setup(p, 'new', query=cfg(button=True), copies=2)
    menu = await ev(pg, '() => window.__menu.length')
    got = await ev(pg, "() => document.querySelectorAll('.xt-embed-btn').length")
    await share(pg, 'new', '#t1001')
    await pg.click('[role=menuitem][data-xt-embed]'); await pg.wait_for_timeout(150)
    copied = await clip(pg)
    check('C1 a second copy of the script stays inactive', menu == 1 and got == 3 and copied == [['gm', fx('nasa', '1001')]], (menu, got, copied))
    check('C2 second copy: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

# ── modules ──────────────────────────────────────────────────────────────────
async def modules(p):
    b, pg, st = await setup(p, 'new')
    await ev(pg, "() => window.__menu.find((m) => m.name === 'settings').fn()")
    got = await ev(pg, "() => [...document.querySelectorAll('.xt-head [data-key]')].map((i) => [i.dataset.key, i.checked])")
    check('M1 settings: one switch per tweak, on by default', got == [['embed', True], ['save', True], ['viewer', True], ['drag', True], ['volume', True], ['filter', True]], got)
    await pg.click('.xt-head:has-text("embed links") input')
    got = await ev(pg, "() => [...document.querySelectorAll('[data-key^=\"embed.\"]')].every((i) => i.disabled)")
    check("M2 settings: a tweak switched off greys out its settings", got)
    await pg.wait_for_timeout(100)
    stored = await ev(pg, "() => JSON.parse(localStorage.getItem('gm:modules'))")
    await pg.click('.xt-overlay .xt-x'); await pg.wait_for_timeout(100)
    check('M3 settings: the switch is stored at once and closing asks for a reload', stored == {'embed': False, 'save': True, 'viewer': True, 'drag': True, 'volume': True, 'filter': True} and await toast(pg) == 'Reload x to switch tweaks on or off', (stored, await toast(pg)))
    await goto(pg, 'https://x.com/home')
    await share(pg, 'new', '#t1001')
    found = await item_text(pg)
    await pg.click('#copy'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check("M4 embed switched off: x's copy link works as before", found is None and got == [['x', 'https://x.com/nasa/status/1001?s=46&t=abc']], (found, got))
    check('M5 switches: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    b, pg, st = await setup(p, 'new', query='?xembed')
    await share(pg, 'new', '#t1001')
    found = await item_text(pg)
    await pg.click('#copy'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    await ev(pg, "() => window.__menu.find((m) => m.name === 'settings').fn()")
    panel = await ev(pg, "() => !!document.querySelector('.xt-overlay')")
    check('M6 the standalone xembed running too: embed links stay off here, so nothing is copied twice',
          found is None and got == [['x', 'https://x.com/nasa/status/1001?s=46&t=abc']] and panel, (found, got, panel))
    check('M7 with the standalone xembed: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    # another tab saves while this one is open: change the storage behind the script's back
    b, pg, st = await setup(p, 'new')
    await ev(pg, """() => {
        localStorage.setItem('gm:embed', JSON.stringify({ domain: 'fixupx.com', photo: false }));
        localStorage.setItem('gm:modules', JSON.stringify({ volume: false })); }""")
    await ev(pg, "() => window.__menu.find((m) => m.name === 'settings').fn()")
    got = await ev(pg, "() => ['embed.domain', 'embed.photo', 'volume'].map((k) => { const i = document.querySelector(`[data-key='${k}']`); return i.type === 'checkbox' ? i.checked : i.value; })")
    check('M8 saved in another tab: the panel opens with those values', got == ['fixupx.com', False, False], got)
    await pg.click('[data-key="embed.ctrlC"]'); await pg.wait_for_timeout(100)
    stored = await ev(pg, "() => ['embed', 'modules'].map((k) => JSON.parse(localStorage.getItem('gm:' + k)))")
    check('M9 saved in another tab: a change here keeps them', [stored[0]['domain'], stored[0]['photo'], stored[1]['volume']] == ['fixupx.com', False, False], stored)
    await pg.click('.xt-overlay .xt-x'); await pg.wait_for_timeout(100)
    check('M10 saved in another tab: a tweak switched off there asks for a reload here', await toast(pg) == 'Reload x to switch tweaks on or off', await toast(pg))
    await share(pg, 'new', '#t1001')
    await pg.click('[role=menuitem][data-xt-embed]'); await pg.wait_for_timeout(150)
    got = await clip(pg)
    check('M11 saved in another tab: copied links use the new domain', 'fixupx.com/nasa/status/1001' in str(got), got)
    check('M12 saved in another tab: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def row(pg, pid):
    """an action row: [smallest distance from a count to the next icon, width of share, width of the script's button, how far the last icon sticks out]"""
    return await ev(pg, """(id) => {
        const bar = document.querySelector(`#t${id} .side`);
        const icons = [...bar.querySelectorAll('svg')].map((s) => s.getBoundingClientRect());
        const text = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
        const gaps = [...bar.querySelectorAll('.n')].map((n) => { const t = text(n); return Math.min(...icons.filter((i) => i.right > t.right).map((i) => i.left - t.right)); });
        const width = (s) => Math.round(bar.querySelector(s).getBoundingClientRect().width);
        return [Math.round(Math.min(...gaps)), width('.share'), width('.xt-embed-btn'), Math.max(0, Math.round(icons.at(-1).right - bar.getBoundingClientRect().right))];
    }""", pid)

# ── the narrow row beside an open photo ──────────────────────────────────────
async def narrow(p):
    b, pg, st = await setup(p, 'new', query=cfg(button=True))
    pid = '1002'
    await ev(pg, "(id) => __side(id, ['377', '216', '4.5K', '1.5K'])", pid)
    # with a second added button, as when both tweaks (or both single scripts) are on
    await ev(pg, "(id) => document.querySelector(`#t${id} .side`).insertAdjacentHTML('beforeend', '<div class=\"other\" style=\"flex:none;width:26px\"><svg style=\"width:20px;height:20px\"></svg></div>')", pid); await pg.wait_for_timeout(200)
    got = await row(pg, pid)
    check('W1 beside an open photo, with two added buttons: no count runs into the next icon', got[0] >= 5 and got[3] == 0, got)
    await ev(pg, "(id) => document.querySelectorAll(`#t${id} .n`).forEach((n) => { n.textContent = '12.3K'; })", pid); await pg.wait_for_timeout(200)
    got = await row(pg, pid)
    check('W2 beside an open photo: five-character counts fit too', got[0] >= 0 and got[3] == 0, got)
    await ev(pg, "(id) => { document.querySelector('.other').remove(); document.getElementById(`t${id}`).style.width = '600px'; }", pid); await pg.wait_for_timeout(200)
    got = await row(pg, pid)
    check("W3 a wide row keeps x's own spacing, also when it was narrow before", got[1:3] == [40, 40], got)
    await ev(pg, "(id) => { document.getElementById(`t${id}`).style.width = '318px'; }", pid); await pg.wait_for_timeout(200)
    got = await row(pg, pid)
    check('W4 a wide row that gets narrow closes up', got[0] >= 0 and got[1] < 40, got)
    # x takes share away: the button goes, and the row is x's own again
    await ev(pg, "(id) => document.querySelector(`#t${id} .share`).removeAttribute('data-engagement-action')", pid)
    await ev(pg, "(id) => { const s = document.querySelector(`#t${id} .share`); s.removeAttribute('aria-label'); s.after(document.createElement('i')); }", pid); await pg.wait_for_timeout(300)
    got = await ev(pg, "(id) => { const bar = document.querySelector(`#t${id} .side`); return [!!bar.querySelector('.xt-embed-btn'), getComputedStyle(bar.querySelector('.cell')).flexGrow]; }", pid)
    check("W5 without the copy button the row is x's own again", got == [False, '1'], got)
    check('W6 no page errors', not st['errs'], st['errs'])
    await b.close()

    b, pg, st = await setup(p, 'old', query=cfg(button=True))
    before = await ev(pg, "() => document.querySelector('.xt-embed-btn').getBoundingClientRect().width")
    await ev(pg, "() => { const bar = document.querySelector('.xt-embed-btn').parentElement; bar.style.width = '318px'; }"); await pg.wait_for_timeout(200)
    got = await ev(pg, "() => document.querySelector('.xt-embed-btn').getBoundingClientRect().width")
    check("W7 old layout: a narrow row keeps the button at x's size", got == before == 36, [before, got])
    await b.close()

async def main():
    async with async_playwright() as p:
        await layout_checks(p, 'new')
        await layout_checks(p, 'old')
        for part in (viewer, narrow, rules, domains, gifs, settings, modules, second_copy):
            await part(p)
    failed = [n for n, ok in R if not ok]
    print(f'\n{len(R) - len(failed)}/{len(R)} passed' + (''.join('\n  FAIL ' + n for n in failed)))
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')  # arrows and ellipses in check names on a windows console
    asyncio.run(main())
