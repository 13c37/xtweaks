"""Release checks for the save module of xtweaks (download button), ported from the standalone xsave.

Runs the userscript in headless Chromium on simulated x.com pages for the old layout (fixture.html) and the
x-web layout (fixture_new.html). x's graphql responses, photos and videos are served locally;
the userscript manager's GM_* functions are stand-ins that record what the script asks for. Build first: node build.js

    pip install -r tests/requirements.txt && python -m playwright install chromium
    python tests/save/suite.py           # tests ../../xtweaks.user.js
    python tests/save/suite.py path/to/other.user.js
"""
import asyncio, base64, json, os, re, sys, urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError

BASE = Path(__file__).resolve().parent
SCRIPT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else BASE.parent.parent / 'xtweaks.user.js'
CLIP = (BASE / 'clip.mp4').read_bytes()  # 64x48, 20 fps, 2 s, vp9 (chromium without h264)
EPOCH = 1288834974657                    # twitter snowflake epoch, ms
CORS = {'access-control-allow-origin': '*'}
R = []

def check(name, ok, info=''):
    R.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (('  [' + str(info) + ']') if info != '' else ''), flush=True)

# ── test data ────────────────────────────────────────────────────────────────
def photo(key, fmt='jpg'): return {'type': 'photo', 'key': key, 'fmt': fmt}
def video(key): return {'type': 'video', 'key': key}
def gif(key): return {'type': 'gif', 'key': key}

P = {}
def post(name, user, media, date='2026-11-30', layouts=('old', 'new'), source='timeline', **extra):
    """source: where the script can learn the post from: timeline / late (graphql), ssr, embed (api only), none."""
    ms = int(datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp() * 1000)
    P[name] = {'id': str(((ms - EPOCH) << 22) + len(P) + 1), 'user': user, 'media': media, 'date': date,
               'layouts': list(layouts), 'source': source, **extra}
    return P[name]

post('nasa', 'nasa', [photo('nasa1')], nested=True)
post('spacex', 'spacex', [photo('sx1'), photo('sx2'), photo('sx3', 'png'), photo('sx4')], date='2026-12-01')
post('vic', 'vic', [video('vic1')])
post('gifs', 'gifs', [gif('gif1')])
post('alice', 'alice', [photo('al1'), photo('al2')], quote=post('bob', 'bob', [video('bob1')], layouts=()))
post('text', 'text', [])
post('late', 'late', [photo('late1')], source='late', late=True)
post('emb', 'emb', [photo('emb1')], source='none')
EMB = {**P['emb'], 'media': [photo('emb1'), photo('emb2')]}  # what x's relay store has: one more photo than the page shows
post('dom', 'dom', [photo('dom1')], source='none')
post('gone', 'gone', [video('gone1')], source='none')
post('ssr', 'ssr', [photo('ssr1'), photo('ssr2')], layouts=('new',), source='ssr')
post('badgif', 'badgif', [gif('broken')])
post('mixed', 'mixed', [photo('mix1')], layouts=('new',), quote=post('mixq', 'mixq', [video('mixq1')], layouts=()), missed=True)  # only its quote is captured
post('twice', 'twice', [photo('tw1')], quote=post('twiceq', 'twiceq', [photo('tw1')], layouts=()))  # quotes a post with the same photo

LABELS = {'nasa': 'Download image', 'spacex': 'Download 4 images', 'vic': 'Download video', 'gifs': 'Download GIF',
          'alice': 'Download 2 images + 1 video', 'emb': 'Download media', 'dom': 'Download media',
          'gone': 'Download media', 'badgif': 'Download GIF', 'twice': 'Download image'}
NEW_LABELS = {**LABELS, 'ssr': 'Download 2 images', 'mixed': 'Download video'}

def orig(key, fmt='jpg'): return f'https://pbs.twimg.com/media/{key}?format={fmt}&name=orig'
def video_base(key): return f'https://video.twimg.com/ext_tw_video/{key}/pu/vid'
def best_video(key): return video_base(key) + '/1280x720/c.mp4'
def gif_url(key): return f'https://video.twimg.com/tweet_video/{key}.mp4'
def name(p, n, ext): return f"{P[p]['user']}-{P[p]['id']}-{n}.{ext}"
def dl(url, file): return {'url': url, 'name': file}

def media_item(m):
    k = m['key']
    if m['type'] == 'photo':
        return {'type': 'photo', 'media_url_https': f"https://pbs.twimg.com/media/{k}.{m['fmt']}"}
    if m['type'] == 'gif':
        return {'type': 'animated_gif', 'media_url_https': f'https://pbs.twimg.com/tweet_video_thumb/{k}.jpg',
                'video_info': {'variants': [{'bitrate': 0, 'content_type': 'video/mp4', 'url': gif_url(k)}]}}
    v = video_base(k)
    return {'type': 'video', 'media_url_https': f'https://pbs.twimg.com/ext_tw_video_thumb/{k}.jpg',
            'video_info': {'variants': [{'content_type': 'application/x-mpegURL', 'url': v + '/pl/x.m3u8'},
                                        {'bitrate': 256000, 'content_type': 'video/mp4', 'url': v + '/320x180/a.mp4'},
                                        {'bitrate': 2176000, 'content_type': 'video/mp4', 'url': best_video(k)},
                                        {'bitrate': 832000, 'content_type': 'video/mp4', 'url': v + '/640x360/b.mp4'}]}}

def legacy_tweet(p):
    """old client: screen name under user.legacy, media under legacy.extended_entities"""
    t = {'__typename': 'Tweet', 'rest_id': p['id'], 'legacy': {'full_text': 'post <b>' + p['id'] + '</b>'},
         'core': {'user_results': {'result': {'__typename': 'User', 'legacy': {'screen_name': p['user']}}}}}
    if p['media']: t['legacy']['extended_entities'] = {'media': [media_item(m) for m in p['media']]}
    if p.get('quote'):
        t['legacy']['quoted_status_id_str'] = p['quote']['id']
        t['quoted_status_result'] = {'result': legacy_tweet(p['quote'])}
    return t

def xweb_tweet(p):
    """x-web: screen name under user.core, media under media_entities2"""
    t = {'__typename': 'Tweet', 'rest_id': p['id'], 'text': 'post <b>' + p['id'] + '</b>',
         'core': {'user_results': {'result': {'__typename': 'User', 'core': {'screen_name': p['user']}}}},
         'media_entities2': [media_item(m) for m in p['media']]}
    if p.get('quote'): t['quoted_tweet_results'] = {'result': xweb_tweet(p['quote'])}
    return t

def timeline(layout, source):
    shape = legacy_tweet if layout == 'old' else xweb_tweet
    entries = [{'entryId': f"tweet-{p['id']}", 'content': {'itemContent': {'tweet_results': {'result': shape(p['quote'] if p.get('missed') else p)}}}}
               for p in P.values() if p['source'] == source and layout in p['layouts']]
    return {'data': {'timeline': {'instructions': [{'type': 'TimelineAddEntries', 'entries': entries}]}}}

def ssr_script():
    """x-web streams graphql results into inline scripts as kind:"Result.Ok",value:"<json string>" and removes them"""
    literal = json.dumps(json.dumps(timeline('new', 'ssr'))).replace('<', '\\x3c')
    return f'<script>(self.__x = self.__x || []).push({{kind:"Result.Ok",value:{literal}}}); document.currentScript.remove();</script>'

def posts_json():
    keep = ('id', 'user', 'media')
    return [{**{k: p[k] for k in keep}, 'layouts': p['layouts'], 'late': p.get('late', False), 'nested': p.get('nested', False),
             'quote': {k: p['quote'][k] for k in keep} if p.get('quote') else None} for p in P.values() if p['layouts']]

# ── harness ──────────────────────────────────────────────────────────────────
# runs before the userscript, at document start: stand-ins for the userscript manager
SHIMS = r"""(() => {
  const Q = new URLSearchParams(location.search);
  window.__dl = []; window.__saved = []; window.__menu = []; window.__opened = 0;
  if (Q.get('cfg') && localStorage.getItem('gm:save') === null) localStorage.setItem('gm:save', Q.get('cfg'));
  if (Q.get('mods') && localStorage.getItem('gm:modules') === null) localStorage.setItem('gm:modules', Q.get('mods'));
  if (Q.has('xsave')) window.xsaveLoaded = true;  // the standalone xsave ran first
  window.unsafeWindow = window;
  window.GM_setClipboard = () => {};
  window.GM_info = { script: { version: 'TEST' } };
  window.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); };
  window.GM_setValue = (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v));
  window.GM_registerMenuCommand = (name, fn) => window.__menu.push({ name, fn });
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
  window.GM_download = (o) => {
    window.__dl.push({ url: o.url, name: o.name });
    setTimeout(() => (Q.get('gmfail') ? o.onerror({ error: 'not_whitelisted' }) : o.onload()), 300);
  };
  // the fetch fallback saves through <a download>.click(): record it instead of downloading
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download) return void window.__saved.push({ name: this.download, href: this.href });
    return click.call(this);
  };
  document.addEventListener('13c37:settings-open', () => window.__opened++);
})();"""

async def setup(p, layout='old', query='', copies=1):
    b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1280, 'height': 900})
    st = {'errs': [], 'gql': [], 'syn': []}
    html = (BASE / ('fixture.html' if layout == 'old' else 'fixture_new.html')).read_text(encoding='utf-8')
    html = html.replace('<!--ssr-->', ssr_script() if layout == 'new' else '')
    async def x(r):
        path = urllib.parse.urlparse(r.request.url).path
        if path == '/__test/posts.json':
            return await r.fulfill(json=posts_json())
        m = re.match(r'/i/api/graphql/\w+/(\w+)', path)
        if m:
            st['gql'].append(m[1])
            if layout == 'old':
                await asyncio.sleep(0.3)  # the old client draws posts first; the data arrives frames later, with no dom change after it
            return await r.fulfill(json=timeline(layout, 'late' if m[1] == 'TweetDetail' else 'timeline'))
        await r.fulfill(body=html, content_type='text/html')
    async def pbs(r): await r.fulfill(body=b'\xff\xd8\xff\xd9', content_type='image/jpeg', headers=CORS)
    async def vid(r):
        u = r.request.url
        if 'broken' in u: return await r.fulfill(status=404, body='', headers=CORS)
        await r.fulfill(body=CLIP if '/tweet_video/' in u else b'mp4', content_type='video/mp4', headers=CORS)
    async def syn(r):
        st['syn'].append(r.request.url)
        await r.fulfill(status=403, json={'error': 'Forbidden.'})
    await ctx.route('https://x.com/**', x)
    await ctx.route('https://pbs.twimg.com/**', pbs)
    await ctx.route('https://video.twimg.com/**', vid)
    await ctx.route('https://cdn.syndication.twimg.com/**', syn)
    await ctx.add_init_script(SHIMS)
    for _ in range(copies):
        await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: st['errs'].append(str(e)))
    await goto(pg, 'https://x.com/home' + query)
    return b, pg, st

async def goto(pg, url):
    await pg.goto(url)
    await pg.wait_for_function('window.__ready === true')
    await pg.wait_for_timeout(300)

async def ev(pg, js, arg=None): return await pg.evaluate(js, arg)

async def buttons(pg):
    """post id → [hover label, state, hidden, sits right after share in an action bar marked data-xt-save]"""
    got = await ev(pg, """() => [...document.querySelectorAll('.xt-save-btn')].map((b) => {
        const bar = b.parentElement;
        const share = b.previousElementSibling?.querySelector('[data-engagement-action=share], [aria-label="Share post"]');
        return [b.closest('article')?.id.slice(1) ?? 'viewer', b.title, b.dataset.state, b.hidden,
                bar.getAttribute('role') === 'group' && !!share && 'xtSave' in bar.dataset];
    })""")
    return got

def by_post(got): return {i: rest for i, *rest in got}
def want(labels, **over): return {P[n]['id']: over.get(n, [label, 'idle', False, True]) for n, label in labels.items()}

async def click(pg, p): await pg.click(f"#t{P[p]['id']} .xt-save-btn")
async def btn(pg, p, prop): return await ev(pg, f"() => document.querySelector('#t{P[p]['id']} .xt-save-btn')?.{prop}")

async def settle(pg, p, t=8000):
    """state of a post's button once it left loading"""
    try:
        await pg.wait_for_function(f"() => document.querySelector('#t{P[p]['id']} .xt-save-btn').dataset.state !== 'loading'", timeout=t)
    except PlaywrightTimeoutError:
        pass
    return await btn(pg, p, 'dataset.state')

async def downloads(pg):
    got = await ev(pg, '() => window.__dl.splice(0)')
    return got

async def blob_bytes(pg, href):
    b64 = await ev(pg, """async (href) => {
        const bytes = new Uint8Array(await (await fetch(href)).arrayBuffer());
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
    }""", href)
    return base64.b64decode(b64)

def gif_frames(data):
    """(frames, delays in 1/100 s) of a gif, walking its blocks"""
    if data[:6] != b'GIF89a': return 0, []
    i, frames, delays = 13, 0, []
    if data[10] & 0x80: i += 3 * (2 << (data[10] & 7))
    def skip_sub_blocks(i):
        while data[i]: i += data[i] + 1
        return i + 1
    while i < len(data) and data[i] != 0x3b:
        if data[i] == 0x21:
            if data[i + 1] == 0xf9: delays.append(data[i + 4] | data[i + 5] << 8)
            i = skip_sub_blocks(i + 2)
        elif data[i] == 0x2c:
            flags = data[i + 9]
            i += 10 + (3 * (2 << (flags & 7)) if flags & 0x80 else 0)
            i = skip_sub_blocks(i + 1)
            frames += 1
        else:
            return frames, delays + ['bad block at %d' % i]
    return frames, delays

def cfg(**options): return '?cfg=' + urllib.parse.quote(json.dumps(options))

# ── checks ───────────────────────────────────────────────────────────────────
async def old_layout(p):
    b, pg, st = await setup(p, 'old')
    got = by_post(await buttons(pg))
    check('A1 old layout: one button per post with media, last in its action bar', got == want(LABELS), got)
    check('A2 old layout: no button on a post without media', P['text']['id'] not in got)
    look = await ev(pg, f"""() => {{ const b = document.querySelector('#t{P['nasa']['id']} .xt-save-btn');
        return [getComputedStyle(b.querySelector('svg')).width, getComputedStyle(b).height, getComputedStyle(b).color]; }}""")
    check("A3 old layout: icon size, hit area and colour copied from x's icons", look == ['20px', '36px', 'rgb(83, 100, 113)'], look)

    await click(pg, 'nasa')
    loading = await btn(pg, 'nasa', 'title')
    state = await settle(pg, 'nasa')
    done = await btn(pg, 'nasa', 'title')
    check('A4 old layout: button shows loading, then done', loading == 'Downloading…' and state == 'done' and done == 'Downloaded', (loading, state, done))
    got = await downloads(pg)
    check('A5 old layout: photo in original size, default file name', got == [dl(orig('nasa1'), name('nasa', 1, 'jpg'))], got)

    await click(pg, 'spacex'); await settle(pg, 'spacex')
    got = await downloads(pg)
    check('A6 old layout: every photo of a post, png keeps its extension',
          got == [dl(orig('sx1'), name('spacex', 1, 'jpg')), dl(orig('sx2'), name('spacex', 2, 'jpg')),
                  dl(orig('sx3', 'png'), name('spacex', 3, 'png')), dl(orig('sx4'), name('spacex', 4, 'jpg'))], got)
    await click(pg, 'vic'); await settle(pg, 'vic')
    got = await downloads(pg)
    check('A7 old layout: video in the highest-bitrate mp4', got == [dl(best_video('vic1'), name('vic', 1, 'mp4'))], got)
    await click(pg, 'alice'); await settle(pg, 'alice')
    got = await downloads(pg)
    check('A8 old layout: own photos, then the quoted video named after its author',
          got == [dl(orig('al1'), name('alice', 1, 'jpg')), dl(orig('al2'), name('alice', 2, 'jpg')),
                  dl(best_video('bob1'), name('bob', 1, 'mp4'))], got)
    await pg.dblclick(f"#t{P['twice']['id']} .xt-save-btn"); await settle(pg, 'twice')
    await pg.wait_for_timeout(400)
    got = await downloads(pg)
    check('A17 old layout: a photo that is in both the post and its quote is saved once, also when clicked twice', got == [dl(orig('tw1'), name('twice', 1, 'jpg'))], got)
    nav = await ev(pg, 'window.__nav')
    check('A9 old layout: clicking the button does not reach the post', nav == [], nav)

    await ev(pg, 'window.__addLate()'); await pg.wait_for_timeout(600)
    got = by_post(await buttons(pg)).get(P['late']['id'])
    check('A10 old layout: post loaded later over xhr gets a labelled button', 'TweetDetail' in st['gql'] and got == ['Download image', 'idle', False, True], got)
    order = await ev(pg, f"""() => {{ const b = document.querySelector('#t{P['late']['id']} .xt-save-btn');
        return [!!b.previousElementSibling?.querySelector('[data-engagement-action=share], [aria-label="Share post"]'), b.nextElementSibling?.className, getComputedStyle(b.querySelector('svg')).width]; }}""")
    check('A16 old layout: button goes right after share, before another script\'s button, and copies share\'s icon', order == [True, 'foreign', '20px'], order)

    await click(pg, 'dom'); state = await settle(pg, 'dom')
    got = await downloads(pg)
    check('A12 old layout: a missed post falls back to the photos shown in the post, without asking x\'s embed api',
          state == 'done' and got == [dl(orig('dom1'), name('dom', 1, 'jpg'))] and not st['syn'], (state, got, st['syn']))
    await click(pg, 'gone'); state = await settle(pg, 'gone'); title = await btn(pg, 'gone', 'title')
    check('A13 old layout: nothing to download shows fail', state == 'fail' and title == 'Download failed' and await downloads(pg) == [], (state, title))
    await pg.wait_for_timeout(3300)
    state = await btn(pg, 'gone', 'dataset.state'); title = await btn(pg, 'gone', 'title')
    check('A14 old layout: fail resets after 3 s', state == 'idle' and title == 'Download media', (state, title))
    check('A15 old layout: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def new_layout(p):
    b, pg, st = await setup(p, 'new')
    got = by_post(await buttons(pg))
    check('B1 x-web: one button per post with media, none in quoted posts or outer articles', got == want(NEW_LABELS), got)
    check('B2 x-web: post only in the inline ssr payload is captured', got.get(P['ssr']['id'], [''])[0] == 'Download 2 images', got.get(P['ssr']['id']))
    look = await ev(pg, f"""() => {{ const b = document.querySelector('#t{P['nasa']['id']} .xt-save-btn');
        return [getComputedStyle(b.querySelector('svg')).width, getComputedStyle(b).height, getComputedStyle(b).color]; }}""")
    check("B3 x-web: icon size, hit area and colour copied from x's icons", look == ['22px', '38px', 'rgb(113, 118, 123)'], look)

    await click(pg, 'alice'); await settle(pg, 'alice')
    got = await downloads(pg)
    check('B4 x-web: own photos, then the quoted video (media_entities2, quoted_tweet_results)',
          got == [dl(orig('al1'), name('alice', 1, 'jpg')), dl(orig('al2'), name('alice', 2, 'jpg')),
                  dl(best_video('bob1'), name('bob', 1, 'mp4'))], got)
    await click(pg, 'ssr'); await settle(pg, 'ssr')
    got = await downloads(pg)
    check('B5 x-web: ssr post downloads', got == [dl(orig('ssr1'), name('ssr', 1, 'jpg')), dl(orig('ssr2'), name('ssr', 2, 'jpg'))], got)
    await pg.dblclick(f"#t{P['twice']['id']} .xt-save-btn"); await settle(pg, 'twice')
    await pg.wait_for_timeout(400)
    got = await downloads(pg)
    check('B13 x-web: a photo that is in both the post and its quote is saved once, also when clicked twice', got == [dl(orig('tw1'), name('twice', 1, 'jpg'))], got)
    nav = await ev(pg, 'window.__nav')
    check('B6 x-web: clicking the button does not reach the post', nav == [], nav)

    await ev(pg, 'window.__addLate()'); await pg.wait_for_timeout(600)
    got = by_post(await buttons(pg)).get(P['late']['id'])
    check('B7 x-web: post loaded later over fetch gets a labelled button', got == ['Download image', 'idle', False, True], got)
    order = await ev(pg, f"""() => {{ const b = document.querySelector('#t{P['late']['id']} .xt-save-btn');
        return [!!b.previousElementSibling?.querySelector('[data-engagement-action=share], [aria-label="Share post"]'), b.nextElementSibling?.className, getComputedStyle(b.querySelector('svg')).width]; }}""")
    check('B12 x-web: button goes right after share, before another script\'s button, and copies share\'s icon', order == [True, 'foreign', '22px'], order)
    await ev(pg, f"""() => {{ const outer = document.querySelector('article.outer');
        outer.append(document.querySelector('#t{P['vic']['id']}').closest('[data-href]')); }}"""); await pg.wait_for_timeout(300)
    await ev(pg, f"() => document.querySelector('#t{P['nasa']['id']} p').append('.')"); await pg.wait_for_timeout(300)
    got = by_post(await buttons(pg))
    got = [got.get(P[n]['id'], [''])[0] for n in ('nasa', 'vic')]
    check('B14 x-web: two posts inside one outer article keep a label each', got == ['Download image', 'Download video'], got)

    await click(pg, 'nasa'); await settle(pg, 'nasa'); await downloads(pg)
    await ev(pg, f"() => window.__recycle('{P['nasa']['id']}', '{P['spacex']['id']}')"); await pg.wait_for_timeout(300)
    got = by_post(await buttons(pg)).get(P['nasa']['id'])
    check('B8 x-web: recycled article resets the button for the new post', got == ['Download 4 images', 'idle', False, True], got)
    await click(pg, 'nasa'); await settle(pg, 'nasa')
    got = [d['name'] for d in await downloads(pg)]
    check("B9 x-web: recycled article downloads the new post's media", got == [name('spacex', n, e) for n, e in ((1, 'jpg'), (2, 'jpg'), (3, 'png'), (4, 'jpg'))], got)
    await ev(pg, f"() => window.__recycle('{P['nasa']['id']}', '{P['text']['id']}')"); await pg.wait_for_timeout(300)
    got = by_post(await buttons(pg)).get(P['nasa']['id'])
    check('B10 x-web: recycled into a post without media hides the button', got is not None and got[2] is True, got)
    check('B11 x-web: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

VIEWER = '[aria-label="Media Viewer"] .xt-save-btn, [aria-modal=true] .xt-save-btn'

async def viewer_btn(pg):
    """[hover label, state, hidden, sits last in its row, right after share (new layout)] of the media viewer's button"""
    return await ev(pg, f"""() => {{ const b = document.querySelector('{VIEWER}'); if (!b) return null;
        const prev = b.previousElementSibling;
        return [b.title, b.dataset.state, b.hidden, b.parentElement.lastElementChild === b && 'xtSave' in b.parentElement.dataset,
                !!prev?.querySelector('[data-engagement-action="share"], [aria-label="Share post"]')]; }}""")

async def viewer_settle(pg, t=8000):
    try:
        await pg.wait_for_function(f"() => document.querySelector('{VIEWER}').dataset.state !== 'loading'", timeout=t)
    except PlaywrightTimeoutError:
        pass

async def in_relay(pg, p, sel):
    """x-web keeps every loaded post in its relay store: normalized records, reached through react's fiber from what it rendered"""
    await ev(pg, """(p) => {
        const recs = new Map(); let n = 0;
        const put = (rec) => { const id = 'r' + n++; recs.set(id, rec); return id; };
        const media = p.media.map((m) => put({ ...m, video_info: m.video_info ? { __ref: put({ variants: { __refs: m.video_info.variants.map(put) } }) } : null }));
        recs.set(btoa('Tweet:' + p.id), { media_entities2: { __refs: media } });
        const env = { getStore: () => ({ getSource: () => ({ get: (id) => recs.get(id) }) }) };
        const fiber = { memoizedProps: null, return: { memoizedProps: { value: env } } };
        for (let el = document.querySelector(p.sel); el; el = el.parentElement) el.__reactFiber$test = fiber;
    }""", {'id': p['id'], 'media': [media_item(m) for m in p['media']], 'sel': sel})

async def viewer(p):
    b, pg, st = await setup(p, 'new')
    before = len(await buttons(pg))
    await ev(pg, f"() => window.__openViewer('{P['vic']['id']}', 'video')"); await pg.wait_for_timeout(300)
    got = await viewer_btn(pg)
    check('V1 media viewer: one button in the row under the video, right after share', got == ['Download video', 'idle', False, True, True] and len(await buttons(pg)) == before + 1, got)
    look = await ev(pg, f"""() => {{ const b = document.querySelector('{VIEWER}');
        return [getComputedStyle(b.querySelector('svg')).width, getComputedStyle(b).height, getComputedStyle(b).color]; }}""")
    check("V2 media viewer: icon size, hit area and colour copied from share", look == ['20px', '40px', 'rgb(153, 153, 153)'], look)
    await pg.click(VIEWER, timeout=3000); await viewer_settle(pg)
    got = await downloads(pg)
    check('V3 media viewer: clickable through the row\'s pointer-events-none wrappers, downloads the video',
          got == [dl(best_video('vic1'), name('vic', 1, 'mp4'))], got)
    await ev(pg, f"() => window.__openViewer('{P['spacex']['id']}', 'photo')"); await pg.wait_for_timeout(300)
    got = await viewer_btn(pg)
    check('V4 media viewer: moving to another post resets the button (photo route)', got == ['Download 4 images', 'idle', False, True, True], got)
    await pg.click(VIEWER); await viewer_settle(pg)
    got = [d['name'] for d in await downloads(pg)]
    check("V5 media viewer: downloads the post in the url", got == [name('spacex', n, e) for n, e in ((1, 'jpg'), (2, 'jpg'), (3, 'png'), (4, 'jpg'))], got)
    await ev(pg, f"() => window.__openViewer('{P['emb']['id']}', 'photo')"); await pg.wait_for_timeout(300)
    await in_relay(pg, EMB, VIEWER)
    await pg.click(VIEWER); await viewer_settle(pg)
    got = await downloads(pg)
    check('V6 media viewer: a post opened without captured media is read from x\'s relay store',
          got == [dl(orig('emb1'), name('emb', 1, 'jpg')), dl(orig('emb2'), name('emb', 2, 'jpg'))], got)
    await ev(pg, 'window.__closeViewer()'); await pg.wait_for_timeout(300)
    check('V7 media viewer: closing leaves the timeline buttons as they were', len(await buttons(pg)) == before and await viewer_btn(pg) is None)
    check('V8 media viewer: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    b, pg, st = await setup(p, 'old')
    await ev(pg, f"() => window.__openViewer('{P['vic']['id']}', 'video')"); await pg.wait_for_timeout(300)
    got = await viewer_btn(pg)
    look = await ev(pg, f"() => {{ const b = document.querySelector('{VIEWER}'); return b && [getComputedStyle(b.querySelector('svg')).width, getComputedStyle(b).color]; }}")
    check('V9 old layout media viewer: button last in the modal\'s action bar, after share, styled like it',
          got == ['Download video', 'idle', False, True, True] and look == ['18px', 'rgb(239, 243, 244)'], (got, look))
    await pg.click(VIEWER); await viewer_settle(pg)
    got = await downloads(pg)
    check('V10 old layout media viewer: downloads the video', got == [dl(best_video('vic1'), name('vic', 1, 'mp4'))], got)
    check('V11 old layout media viewer: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

IMM = '.immersive-item'

async def imm_btns(pg):
    """per immersive item: [hover label, state, sits right after share as the row's last child]"""
    return await ev(pg, """() => [...document.querySelectorAll('.immersive-item')].map((it) => {
        const b = it.querySelector('.xt-save-btn'); if (!b) return null;
        return [b.title, b.dataset.state, b.parentElement.lastElementChild === b && b.previousElementSibling?.dataset.engagementAction === 'share']; })""")

async def imm_settle(pg, i, t=8000):
    try:
        await pg.wait_for_function(f"() => document.querySelectorAll('{IMM}')[{i}].querySelector('.xt-save-btn').dataset.state !== 'loading'", timeout=t)
    except PlaywrightTimeoutError:
        pass

async def immersive(p):
    b, pg, st = await setup(p, 'new')
    ids = [P['vic']['id'], P['spacex']['id'], P['emb']['id']]
    await ev(pg, '(ids) => window.__openImmersive(ids)', ids); await pg.wait_for_timeout(300)
    got = await imm_btns(pg)
    check('I1 immersive feed (/mediaviewer): a button right after share in every item, labelled from that item\'s own media',
          got[:2] == [['Download video', 'idle', True], ['Download 4 images', 'idle', True]] and got[2] is not None, got)
    look = await ev(pg, f"""() => {{ const b = document.querySelector('{IMM} .xt-save-btn');
        return [getComputedStyle(b.querySelector('svg')).width, getComputedStyle(b).height, getComputedStyle(b).color]; }}""")
    check('I2 immersive feed: icon size, hit area and colour copied from share', look == ['20px', '40px', 'rgb(153, 153, 153)'], look)
    await pg.click(f'{IMM} >> nth=1 >> .xt-save-btn'); await imm_settle(pg, 1)
    got = [d['name'] for d in await downloads(pg)]
    check("I3 immersive feed: an item downloads its own post, found from its media while the url still names another",
          got == [name('spacex', n, e) for n, e in ((1, 'jpg'), (2, 'jpg'), (3, 'png'), (4, 'jpg'))], got)
    await ev(pg, 'window.__scrollImmersive(2)'); await pg.wait_for_timeout(300)
    await in_relay(pg, EMB, f'{IMM}[data-post="{EMB["id"]}"] .xt-save-btn')
    await pg.click(f'{IMM} >> nth=2 >> .xt-save-btn'); await imm_settle(pg, 2)
    got = await downloads(pg)
    check('I4 immersive feed: an item without captured media takes the post in the url from x\'s relay store',
          got == [dl(orig('emb1'), name('emb', 1, 'jpg')), dl(orig('emb2'), name('emb', 2, 'jpg'))], got)
    await ev(pg, 'window.__closeImmersive()')
    await ev(pg, 'window.__profileShare()'); await pg.wait_for_timeout(300)
    got = await ev(pg, "() => document.querySelectorAll('#profile .xt-save-btn').length")
    check('I5 a share button that belongs to no post with media (profile header) gets no button', got == 0, got)
    check('I6 immersive feed: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def fallbacks(p):
    b, pg, st = await setup(p, 'old', '?gmfail=1')
    await click(pg, 'nasa'); state = await settle(pg, 'nasa')
    tried = await downloads(pg)
    saved = await ev(pg, 'window.__saved')
    check('C1 GM_download failing falls back to fetch + a blob download',
          state == 'done' and len(tried) == 1 and [s['name'] for s in saved] == [name('nasa', 1, 'jpg')] and saved[0]['href'].startswith('blob:'), (state, tried, saved))
    check('C2 fallback: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

# opens the panel and every tweak in it
OPEN = """() => { window.__menu.find((m) => m.name === 'settings').fn();
    document.querySelectorAll('.xt-open[aria-expanded=false]').forEach((b) => b.click()); }"""

async def settings(p):
    b, pg, st = await setup(p, 'new')
    menu = await ev(pg, '() => window.__menu.map((m) => m.name)')
    check('S1 settings: one menu command', menu == ['settings'], menu)
    panel = "() => { const o = document.querySelector('.xt-overlay'); if (!o) return null; const q = (k) => o.querySelector(`[data-key='save.${k}']`);" \
            " return { dark: o.querySelector('[data-key=save]').closest('.xt-panel').classList.contains('xt-dark'), scheme: getComputedStyle(q('gifFormat')).colorScheme, version: o.querySelector('.xt-version').textContent," \
            " filename: q('filename').value, quoted: q('quoted').checked, gifFormat: q('gifFormat').value, gifFps: q('gifFps').value }; }"
    async def open_panel():
        await ev(pg, OPEN); await pg.wait_for_timeout(100)
        return await ev(pg, panel)
    got = await open_panel()
    defaults = {'dark': True, 'scheme': 'dark', 'version': 'vTEST', 'filename': '{user}-{id}-{n}', 'quoted': True, 'gifFormat': 'gif', 'gifFps': 'auto'}
    check('S2 settings: panel opens with the defaults, dark like x, native controls dark too', got == defaults, got)
    opened = await ev(pg, 'window.__opened')
    check("S3 settings: opening tells other panels (twOpenOriginalImage) to close", opened == 1, opened)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
    check('S4 settings: esc closes', await ev(pg, panel) is None)
    await open_panel()
    await ev(pg, "() => document.dispatchEvent(new CustomEvent('13c37:settings-open'))"); await pg.wait_for_timeout(100)
    check("S5 settings: another script's panel opening closes this one", await ev(pg, panel) is None)

    await open_panel()
    await pg.fill('[data-key="save.filename"]', 'xsave/{user}/{date}-{id}-{n}-{type}')
    await pg.click('[data-key="save.quoted"]')
    await pg.locator('[data-key="save.gifFormat"]').select_option('mp4')
    await pg.locator('[data-key="save.gifFps"]').select_option('15')
    await pg.wait_for_timeout(100)
    stored = await ev(pg, "() => JSON.parse(localStorage.getItem('gm:save'))")
    saved = {'filename': 'xsave/{user}/{date}-{id}-{n}-{type}', 'quoted': False, 'gifFormat': 'mp4', 'gifFps': 15}
    await pg.click('.xt-overlay .xt-x'); await pg.wait_for_timeout(300)
    check('S6 settings: changes save as they are made, numbers as numbers; close closes', stored == saved and await ev(pg, panel) is None, stored)
    got = by_post(await buttons(pg))
    labels = [got[P['alice']['id']][0], got[P['gifs']['id']][0]]
    check('S7 settings: hover labels follow the new settings', labels == ['Download 2 images', 'Download GIF as mp4'], labels)
    await click(pg, 'spacex'); await settle(pg, 'spacex')
    got = [d['name'] for d in await downloads(pg)]
    sx = P['spacex']['id']
    check('S8 settings: file name template with folders, {date} from the post id and {type}',
          got == [f'xsave/spacex/2026-12-01-{sx}-{n}-photo.{e}' for n, e in ((1, 'jpg'), (2, 'jpg'), (3, 'png'), (4, 'jpg'))], got)
    await click(pg, 'alice'); await settle(pg, 'alice')
    got = [d['url'] for d in await downloads(pg)]
    check('S9 settings: quoted media off', got == [orig('al1'), orig('al2')], got)
    await click(pg, 'gifs'); await settle(pg, 'gifs')
    got = await downloads(pg)
    check('S10 settings: gifs as mp4 save the original file', got == [dl(gif_url('gif1'), f"xsave/gifs/2026-11-30-{P['gifs']['id']}-1-gif.mp4")], got)

    await goto(pg, 'https://x.com/home')
    got = await open_panel()
    check('S11 settings: kept after a reload', got == {**defaults, 'filename': saved['filename'], 'quoted': False, 'gifFormat': 'mp4', 'gifFps': '15'}, got)
    await pg.click('.xt-overlay .xt-reset'); await pg.click('.xt-overlay .xt-reset')
    got = await ev(pg, panel)
    stored = await ev(pg, "() => JSON.parse(localStorage.getItem('gm:save'))")
    await pg.click('.xt-overlay .xt-x'); await pg.wait_for_timeout(100)
    check('S12 settings: reset (clicked twice) refills the form and stores the defaults',
          got == defaults and stored['filename'] == defaults['filename'] and stored['quoted'] is True and await ev(pg, panel) is None, (got, stored))
    await goto(pg, 'https://x.com/home?light=1')
    got = await open_panel()
    check("S13 settings: light like x's light theme", got is not None and got['dark'] is False, got)
    check('S14 settings: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    b, pg, st = await setup(p, 'old', cfg(filename='{user}:{n}/../x{foo}'))
    await click(pg, 'nasa'); await settle(pg, 'nasa')
    got = [d['name'] for d in await downloads(pg)]
    check('S15 settings: unsafe characters and ".." are removed, unknown tokens kept', got == ['nasa_1/x{foo}.jpg'], got)
    await b.close()

    b, pg, st = await setup(p, 'old', cfg(filename='{user}_{id}-{filename}'))
    await click(pg, 'spacex'); await settle(pg, 'spacex')
    await click(pg, 'vic'); await settle(pg, 'vic')
    got = [d['name'] for d in await downloads(pg)]
    sx, vic = f"spacex_{P['spacex']['id']}", f"vic_{P['vic']['id']}"
    check("S16 settings: {filename} is x's own media name", got == [f'{sx}-sx1.jpg', f'{sx}-sx2.jpg', f'{sx}-sx3.png', f'{sx}-sx4.jpg', f'{vic}-c.mp4'], got)
    await b.close()

    b, pg, st = await setup(p, 'old')
    await ev(pg, OPEN); await pg.wait_for_timeout(100)
    example = lambda: ev(pg, "() => document.querySelector('.xt-help .xt-example').textContent")
    field = '[data-key="save.filename"]'
    got = await example()
    check('S17 file name helper: example of the default name', got == '→ nasa-1866169380556706099-1.jpg', got)
    await pg.fill(field, 'x/{date}_{filename}')
    got = await example()
    check('S18 file name helper: example follows typing, / shows the folder', got == '→ x/2024-12-09_GeUH7xXWsAAx3Qz.jpg', got)
    await pg.fill(field, '{user}-{n}')
    await ev(pg, "() => document.querySelector('[data-key=\"save.filename\"]').setSelectionRange(7, 7)")
    await pg.click('.xt-token:text("id")')
    got = [await pg.input_value(field), await example(), await ev(pg, "() => document.activeElement.dataset.key")]
    check('S19 file name helper: a part button adds its token at the cursor, field keeps focus',
          got == ['{user}-{id}{n}', '→ nasa-18661693805567060991.jpg', 'save.filename'], got)
    titles = await ev(pg, "() => [...document.querySelectorAll('.xt-token')].map((b) => b.textContent + '|' + !!b.title)")
    check('S20 file name helper: all 7 parts, each with a tooltip',
          titles == [f'{t}|true' for t in ('user', 'id', 'n', 'date', 'type', 'filename', '/ folder')], titles)
    await pg.click('.xt-overlay .xt-reset'); await pg.click('.xt-overlay .xt-reset')
    got = await example()
    check('S21 file name helper: reset refreshes the example', got == '→ nasa-1866169380556706099-1.jpg', got)
    await pg.click('[data-key="save"]')
    got = await ev(pg, "() => getComputedStyle(document.querySelector('.xt-help')).pointerEvents")
    check('S22 file name helper: greyed out with the module switched off', got == 'none', got)
    got = await ev(pg, "() => { const o = document.querySelector('.xt-overlay'), p = o.querySelector('.xt-panel'), hd = o.querySelector('header'), ft = o.querySelector('footer'), r = o.querySelector('.xt-reset');"
                       " return { header: [...hd.children].map((e) => e.className || e.tagName), name: hd.querySelector('h2 a').href, version: hd.querySelector('.xt-version').textContent,"
                       "  footer: [...ft.children].map((e) => e.className), by: ft.querySelector('.xt-by').textContent, me: ft.querySelector('.xt-by a').href, "
                       "  lines: [getComputedStyle(hd).borderBottomWidth, getComputedStyle(ft).borderTopWidth], solid: getComputedStyle(hd).backdropFilter, height: Math.round(hd.getBoundingClientRect().height),"
                       "  width: Math.round(p.getBoundingClientRect().width), labelled: document.getElementById(p.getAttribute('aria-labelledby')).tagName, modal: p.ariaModal,"
                       "  rows: Math.min(...[...o.querySelectorAll('.xt-row')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height)), save: [...o.querySelectorAll('button')].some((b) => b.textContent === 'save') }; }")
    check('S23 settings: name (repo link) and version left, close right; reset left, maintained by 13c37 right; solid bars, 560 wide, 44px rows, no save button',
          got == {'header': ['H2', 'xt-search', 'xt-x'], 'name': 'https://github.com/13c37/xtweaks', 'version': 'vTEST', 'footer': ['xt-link xt-reset', 'xt-by', 'xt-reload'], 'by': 'maintained by 13c37',
                  'me': 'https://github.com/13c37', 'lines': ['1px', '1px'], 'solid': 'none', 'height': 56, 'width': 560, 'labelled': 'H2', 'modal': 'true',
                  'rows': got.get('rows') if got.get('rows', 0) >= 44 else 'too small', 'save': False}, got)
    await ev(pg, "() => document.querySelector('.xt-panel').focus()")
    focus = []
    for keys in ('Shift+Tab', 'Tab'):
        await pg.keyboard.press(keys); focus.append(await ev(pg, "() => document.activeElement.textContent"))
    check('S25 settings: tab stays inside the dialog (shift+tab wraps to the last button, tab back to the first link)', focus == ['reload x to apply', 'xtweaks'], focus)
    await ev(pg, "() => { window.__leaked = []; document.addEventListener('keydown', (e) => window.__leaked.push(e.key)); }")
    await pg.keyboard.press('?'); await pg.keyboard.press('j')
    got = await ev(pg, '() => window.__leaked')
    check('S25b settings: keys pressed in the panel do not reach x\'s shortcuts', got == [], got)
    await pg.keyboard.press('Escape')  # the j went to the search, clearing it closes the tweaks
    await pg.click('.xt-open:has-text("download button")')
    await pg.set_viewport_size({'width': 400, 'height': 700}); await pg.wait_for_timeout(100)
    got = await ev(pg, "() => { const p = document.querySelector('.xt-panel').getBoundingClientRect(), f = document.querySelector('[data-key=\"save.filename\"]').getBoundingClientRect(), row = document.querySelector('[data-key=\"save.filename\"]').closest('.xt-row');"
                       " return { full: [Math.round(p.left), Math.round(p.top), Math.round(p.width), Math.round(p.height)], stacked: getComputedStyle(row).flexDirection, field: Math.round(f.width) > 300 }; }")
    check('S26 settings: on a phone-sized screen the panel fills it and text fields sit under their label', got == {'full': [0, 0, 400, 700], 'stacked': 'column', 'field': True}, got)
    check('S24 file name helper: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

    # a file name of digits only is a name, not a number
    b, pg, st = await setup(p, 'old')
    await ev(pg, OPEN); await pg.wait_for_timeout(100)
    await pg.fill('[data-key="save.filename"]', '2026'); await pg.wait_for_timeout(100)
    stored = await ev(pg, "() => JSON.parse(localStorage.getItem('gm:save'))")
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
    await click(pg, 'nasa'); await settle(pg, 'nasa')
    got = [d['name'] for d in await downloads(pg)]
    check('S26 settings: a file name of digits only is stored as text and downloads', stored['filename'] == '2026' and got == ['2026.jpg'], (stored, got))
    await b.close()
    b, pg, st = await setup(p, 'old', cfg(filename=2026))
    await click(pg, 'nasa'); await settle(pg, 'nasa')
    got = [d['name'] for d in await downloads(pg)]
    check('S27 settings: a name an older version stored as a number downloads too', got == ['2026.jpg'] and not st['errs'], (got, st['errs'][:2]))
    await b.close()

async def gifs(p):
    for query, delay, frames, label in (('', 5, (40, 41), 'auto: the clip\'s own 20 fps'), (cfg(gifFps=10), 10, (20, 21), 'forced 10 fps')):
        b, pg, st = await setup(p, 'old', query)
        await click(pg, 'gifs'); state = await settle(pg, 'gifs', 30000)
        saved = await ev(pg, 'window.__saved')
        data = await blob_bytes(pg, saved[0]['href']) if saved else b''
        n, delays = gif_frames(data)
        size = await ev(pg, """async (href) => { const i = new Image(); i.src = href; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }""",
                        saved[0]['href']) if saved else None
        n_ok = frames[0] <= n <= frames[1] and set(delays) == {delay}
        tag = 'G1' if not query else 'G3'
        check(f'{tag} gif: converted to a real .gif ({label})',
              state == 'done' and [s['name'] for s in saved] == [name('gifs', 1, 'gif')] and n_ok and size == [64, 48] and await downloads(pg) == [],
              (state, saved[:1], n, sorted(set(delays)), size))
        if not query:
            await click(pg, 'badgif'); state = await settle(pg, 'badgif', 15000)
            got = await downloads(pg)
            check('G2 gif: a clip that fails to convert is saved as the mp4', state == 'done' and got == [dl(gif_url('broken'), name('badgif', 1, 'mp4'))], (state, got))
        check(f'{tag}a gif: no page errors', not st['errs'], st['errs'][:2])
        await b.close()
    # the same small clip, reported as 1600x900: the size is a stand-in, the encoder and its frame rate are the real ones
    b, pg, st = await setup(p, 'old')
    await ev(pg, "() => { for (const [k, v] of [['videoWidth', 1600], ['videoHeight', 900]]) Object.defineProperty(HTMLVideoElement.prototype, k, { get: () => v }); }")
    await click(pg, 'gifs'); state = await settle(pg, 'gifs', 60000)
    saved = await ev(pg, 'window.__saved')
    n, delays = gif_frames(await blob_bytes(pg, saved[0]['href']) if saved else b'')
    check('G4 gif: a large clip gets fewer frames, so the file stays sane', state == 'done' and 25 <= n <= 26 and set(delays) == {8}, (state, n, sorted(set(delays))))
    await b.close()

async def modules(p):
    for query, tag in (('?mods=' + urllib.parse.quote(json.dumps({'save': False})), 'M1 save switched off'),
                       ('?xsave', 'M3 the standalone xsave running too')):
        b, pg, st = await setup(p, 'old', query)
        got = await ev(pg, "() => document.querySelectorAll('.xt-save-btn').length")
        check(f'{tag}: no download buttons from xtweaks, so none twice', got == 0, got)
        check(f"{tag[:2]}a {tag[3:]}: no page errors", not st['errs'], st['errs'][:2])
        await b.close()

async def second_copy(p):
    b, pg, st = await setup(p, 'old', copies=2)
    got = await buttons(pg)
    menu = await ev(pg, '() => window.__menu.length')
    check('D1 a second copy of the script stays inactive', by_post(got) == want(LABELS) and len(got) == len(LABELS) and menu == 1, (len(got), menu))
    check('D2 second copy: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def relay(p):
    b, pg, st = await setup(p, 'new')
    await in_relay(pg, P['gone'], f"#t{P['gone']['id']}")
    await click(pg, 'gone'); state = await settle(pg, 'gone')
    got = await downloads(pg)
    check('R1 new layout: a post the capture missed takes its video from x\'s relay store, without the embed api',
          state == 'done' and got == [dl(best_video('gone1'), name('gone', 1, 'mp4'))] and not st['syn'], (state, got, st['syn']))
    # a change inside one post rescans that post only, not the whole timeline
    seen = await ev(pg, """async () => {
        const hit = new Set(), qsa = Element.prototype.querySelectorAll, arts = [...document.querySelectorAll('article')];
        Element.prototype.querySelectorAll = function (...a) { const art = this.closest?.('article'); if (art) hit.add(art); return qsa.apply(this, a); };
        arts[0].querySelector('p').append(document.createElement('span'));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        Element.prototype.querySelectorAll = qsa;
        return [arts.length, hit.size, [...hit].every((a) => arts[0].contains(a) || a.contains(arts[0]))];
    }""")
    check('R2 a change inside one post rescans that post only', seen[0] > 3 and seen[1] >= 1 and seen[2], seen)
    # the quote was captured, the post itself wasn't: both must be saved
    await in_relay(pg, P['mixed'], f"#t{P['mixed']['id']}")
    before = len(await downloads(pg))
    await click(pg, 'mixed'); state = await settle(pg, 'mixed')
    got = (await downloads(pg))[before:]
    check('R4 a captured quote does not hide the post\'s own missed media',
          state == 'done' and got == [dl(orig('mix1'), name('mixed', 1, 'jpg')), dl(best_video('mixq1'), name('mixq', 1, 'mp4'))], (state, got))
    check('R3 relay: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def row(pg, pid):
    """an action row: [smallest distance from a count to the next icon, width of share, width of the script's button, how far the last icon sticks out]"""
    return await ev(pg, """(id) => {
        const bar = document.querySelector(`#t${id} .side`);
        const icons = [...bar.querySelectorAll('svg')].map((s) => s.getBoundingClientRect());
        const text = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
        const gaps = [...bar.querySelectorAll('.n')].map((n) => { const t = text(n); return Math.min(...icons.filter((i) => i.right > t.right).map((i) => i.left - t.right)); });
        const width = (s) => Math.round(bar.querySelector(s).getBoundingClientRect().width);
        return [Math.round(Math.min(...gaps)), width('.share'), width('.xt-save-btn'), Math.max(0, Math.round(icons.at(-1).right - bar.getBoundingClientRect().right))];
    }""", pid)

# ── the narrow row beside an open photo ──────────────────────────────────────
async def narrow(p):
    b, pg, st = await setup(p, 'new')
    pid = P['nasa']['id']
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
    # a recycled row whose new post has no media: the button hides and x's row is untouched again
    await ev(pg, "(id) => { const a = document.getElementById(`t${id}`); a.querySelector('.media').innerHTML = ''; a.querySelector('.stamp').setAttribute('href', '/nobody/status/99'); a.closest('[data-href]').dataset.href = '/nobody/status/99'; for (const l of a.closest('[data-href]').querySelectorAll('a[href*=\"/status/\"]')) l.setAttribute('href', '/nobody/status/99'); }", pid)
    await pg.wait_for_timeout(300)
    got = [await ev(pg, "(id) => document.querySelector(`#t${id} .xt-save-btn`).hidden", pid), (await row(pg, pid))[1]]
    check("W5 without a download button the row is x's own again", got == [True, 40], got)
    check('W6 no page errors', not st['errs'], st['errs'])
    await b.close()

    b, pg, st = await setup(p, 'old')
    before = await ev(pg, "() => document.querySelector('.xt-save-btn').getBoundingClientRect().width")
    await ev(pg, "() => { const bar = document.querySelector('.xt-save-btn').parentElement; bar.style.width = '318px'; }"); await pg.wait_for_timeout(200)
    got = await ev(pg, "() => document.querySelector('.xt-save-btn').getBoundingClientRect().width")
    check("W7 old layout: a narrow row keeps the button at x's size", got == before == 36, [before, got])
    await b.close()

async def main():
    async with async_playwright() as p:
        for part in (old_layout, new_layout, narrow, viewer, immersive, fallbacks, settings, gifs, modules, second_copy, relay):
            await part(p)
    failed = [n for n, ok in R if not ok]
    print(f'\n{len(R) - len(failed)}/{len(R)} passed' + (''.join('\n  FAIL ' + n for n in failed)))
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')  # arrows and ellipses in check names on a windows console
    asyncio.run(main())
