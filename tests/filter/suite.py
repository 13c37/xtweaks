"""Release checks for the filter module of xtweaks.

Runs the userscript in headless Chromium on simulated x.com timelines: the x-web layout (fixture_new.html: relay store,
react fibers, measured rows, j / k) and the old one (fixture.html: graphql over xhr). Both use the same virtualised list
(list.js). The userscript manager's GM_* functions are stand-ins; no real x traffic. Build first: node build.js

    pip install -r tests/requirements.txt && python -m playwright install chromium
    python tests/filter/suite.py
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

# ── test data: invented accounts, the same posts for both layouts ────────────
USERS = {}
def user(handle, blue=False, type=None, following=False, name=None):
    USERS[handle] = {'id': str(900 + len(USERS)), 'handle': handle, 'name': name or handle.title(), 'blue': blue, 'type': type, 'following': following}
    return USERS[handle]

for args in (('me', True), ('alice',), ('bob',), ('carol',), ('dave',), ('ann', True), ('ben', True), ('stranger', True), ('friend', True, None, True),
             ('gold', True, 'Business'), ('plain',), ('unknown', True, None, None), ('spam_bot',)):
    user(*args)
user('nick', name='Crypto Nick')

POSTS, IDS = [], {}
def post(name, who, text='hello there', root=None, reply=None, repost=None, **extra):
    p = {'id': str(1000 + len(POSTS)), 'user': USERS.get(who), 'text': text, 'from': 0, 'note': None, 'replyTo': IDS[reply] if reply else None,
         'repostOf': next(q for q in POSTS if q['id'] == IDS[repost]) if repost else None, 'ad': None, 'ai': False, 'paid': False, **extra}
    IDS[name] = p['id']
    p['root'] = IDS[root] if root else p['id']
    POSTS.append(p)
    return name

HOME = [post('normal', 'alice'), post('ad', 'bob', ad='NoDisclosure'), post('earned', 'bob', ad='Earned'), post('mine', 'me', 'a spoiler of mine', ai=True)]
post('original', 'carol'); post('original2', 'dave'); post('original3', 'me')
HOME += [post('repost', 'bob', 'RT', repost='original'), post('myrepost', 'me', 'RT', repost='original2'), post('mypost_reposted', 'bob', 'RT', repost='original3')]
HOME += [post('word', 'alice', 'a Spoiler &amp; more &lt;b&gt;'), post('part', 'alice', 'spoilers and category'), post('handle', 'spam_bot'), post('name', 'nick'),
         post('link', 'alice', 'look https://t.co/spoiler'), post('note', 'alice', 'short', note='long text with a spoiler'), post('japanese', 'alice', '今日のネタバレ注意'),
         post('mention', 'alice', '@spam_bot hi', **{'from': 10}), post('regex', 'alice', 'win 1000 coins, now'), post('ai', 'alice', ai=True), post('paid', 'alice', paid=True),
         post('nodata', None, 'a spoiler without an author')]
HOME += [post('parent', 'alice'), post('child', 'carol', 'spoiler here', root='parent', reply='parent')]

THREAD = [post('root', 'ann', 'the spoiler root'), post('opened', 'ben', 'the opened spoiler', root='root', reply='root')]
def reply(name, who, text='ok', to='opened'):
    THREAD.append(post(name, who, text, root='root', reply=to))
reply('r_stranger', 'stranger'); reply('r_friend', 'friend'); reply('r_op', 'ann'); reply('r_opened', 'ben'); reply('r_gold', 'gold')
reply('r_plain', 'plain'); reply('r_me', 'me'); reply('r_unknown', 'unknown'); reply('r_word', 'plain', 'spoiler'); reply('r_deep', 'stranger', 'ok', 'r_plain')
post('elsewhere', 'stranger', 'ok', root='normal', reply='normal'); THREAD.append('elsewhere')

# the opened post answers one x has not loaded, so nothing links it to "above"
GAPPED = [post('g_root', 'ann'), post('g_above', 'plain', 'a spoiler above', root='g_root', reply='g_root'),
          post('g_opened', 'ben', root='g_root', replyTo='9999'), post('g_reply', 'plain', 'a spoiler below', root='g_root', reply='g_opened')]
GAPPED_URL = f"/ben/status/{IDS['g_opened']}"

post('src', 'carol')
BIG = [post(f'big{i}', 'bob', 'RT', repost='src') for i in range(300)]
MIXED = [post(f'mix{i}', 'alice', 'spoiler' if i % 3 else 'fine') for i in range(120)]

single = lambda names: [{'key': f'tweet-{IDS[n]}', 'ids': [IDS[n]]} for n in names]
def lists(new):
    home = single(HOME[:-2])
    if new:
        home[4:4] = [{'key': 'who-to-follow-1', 'ids': []}, {'key': 'messageprompt-1', 'ids': []}, {'key': 'leading-row', 'ids': []}]
        home.append({'key': 'home-conversation-1', 'ids': [IDS['parent'], IDS['child']]})
    else:
        home += single(HOME[-2:])
    thread = f"/ben/status/{IDS['opened']}"
    return {'/home': home, thread: single(THREAD), '/bob': single(BIG), '/bob/reposts': single(BIG[:5]), '/mixed': single(MIXED), '/i/bookmarks': single(['word', 'normal']), '/alice/likes': single(['word', 'normal']), GAPPED_URL: single(GAPPED)}
THREAD_URL = f"/ben/status/{IDS['opened']}"

def legacy_tweet(p):
    u = p['user']
    t = {'__typename': 'Tweet', 'rest_id': p['id'], 'legacy': {'full_text': p['text'], 'display_text_range': [p['from'], len(p['text'])], 'conversation_id_str': p['root']},
         'content_disclosure': {'ai_generated_disclosure': {'has_ai_generated_media': p['ai']}}}
    if u:
        t['core'] = {'user_results': {'result': {'__typename': 'User', 'rest_id': u['id'], 'is_blue_verified': u['blue'],
                     'legacy': {'screen_name': u['handle'], 'name': u['name'], **({'verified_type': u['type']} if u['type'] else {}), **({} if u['following'] is None else {'following': u['following']})}}}}
    if p['note']: t['note_tweet'] = {'note_tweet_results': {'result': {'text': p['note']}}}
    if p['replyTo']: t['legacy']['in_reply_to_status_id_str'] = p['replyTo']
    if p['repostOf']: t['legacy']['retweeted_status_result'] = {'result': legacy_tweet(p['repostOf'])}
    return t

def graphql(url):
    q = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    at = int(q['cursor'][0]) * 20
    by_id = {p['id']: p for p in POSTS}
    entries = [{'entryId': e['key'], 'content': {'itemContent': {'tweet_results': {'result': legacy_tweet(by_id[e['ids'][0]])}, **({'promotedMetadata': {}} if by_id[e['ids'][0]]['ad'] == 'NoDisclosure' else {})}}}
               for e in lists(False).get(q['path'][0], [])[at:at + 20]]
    return {'data': {'timeline': {'instructions': [{'type': 'TimelineAddEntries', 'entries': entries}]}}}

# ── harness ──────────────────────────────────────────────────────────────────
SHIMS = r"""(() => {
  const Q = new URLSearchParams(location.search);
  if (Q.get('cfg') && localStorage.getItem('gm:filter') === null) localStorage.setItem('gm:filter', Q.get('cfg'));
  window.GM_info = { script: { version: 'TEST' } };
  window.unsafeWindow = window;
  window.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); };
  window.GM_setValue = (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v));
  window.GM_registerMenuCommand = (name, fn) => (window.__settings = fn);
  window.GM_setClipboard = () => {};
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
})();"""
LIST = (BASE / 'list.js').read_text(encoding='utf-8')

async def setup(p, layout, cfg=None, path='/home', query=''):
    b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1000, 'height': 4000 if path == '/home' or path == THREAD_URL else 800})
    st = {'errs': [], 'req': []}
    html = (BASE / ('fixture_new.html' if layout == 'new' else 'fixture.html')).read_text(encoding='utf-8').replace('/*list.js*/', LIST)
    html = html.replace('/*data*/', json.dumps({'me': USERS['me'], 'posts': POSTS, 'lists': lists(True)}).replace('<', '\\u003c'))
    async def x(r):
        if '/graphql/' in r.request.url:
            await r.fulfill(json=graphql(r.request.url))
        elif r.request.resource_type == 'document':
            await r.fulfill(body=html, content_type='text/html')
        else:
            st['req'].append(r.request.url)
            await r.abort()
    await ctx.route('**/*', x)
    await ctx.add_init_script(SHIMS)
    await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: st['errs'].append(str(e)))
    pg.on('console', lambda m: st['errs'].append(m.text) if m.type == 'error' else None)
    cfg = '&cfg=' + urllib.parse.quote(json.dumps(cfg)) if cfg else ''
    await pg.goto(f'https://x.com{path}?t=1{cfg}{query}')
    await pg.wait_for_timeout(400)
    return b, pg, st

async def hidden(pg, names):
    """the posts of names that can't be seen"""
    ids = {n: IDS[n] for n in names}
    return await pg.evaluate("(ids) => Object.keys(ids).filter((n) => !document.getElementById('t' + ids[n])?.offsetHeight)", ids)

GAP = """() => { const rows = [...document.querySelectorAll('li[data-index], [data-testid=cellInnerDiv]')].map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top || a.height - b.height);
  let gap = 0; rows.slice(1).forEach((r, i) => (gap = Math.max(gap, Math.abs(r.top - rows[i].bottom)))); return Math.round(gap); }"""

async def filters(p, layout):
    new = layout == 'new'
    b, pg, st = await setup(p, layout)
    check(f'{layout} 1 off by default: nothing is hidden or marked', await hidden(pg, HOME) == [] and await pg.locator('[data-xt-filter], .xt-filter-line').count() == 0, await hidden(pg, HOME))
    await b.close()

    words = {'words': True}
    cases = [
        ('ads', {'ads': True}, ['ad']),
        ('reposts, not the viewer\'s own', {'reposts': True}, ['repost']),
        ('labels' if new else 'labels stay off on the old layout', {'labels': True}, ['ai', 'paid'] if new else []),
        ('suggestions leave posts alone', {'suggested': True}, []),
        ('verified replies only apply below an opened post', {'verified': True}, []),
        ('a word: whole words, any case, long posts, no short links', {**words, 'list': 'spoiler'}, ['word', 'note', 'child']),
        ('handle and name', {**words, 'list': '@spam_bot, crypto nick'}, ['handle', 'name']),
        ('japanese matches inside the text', {**words, 'list': 'ネタバレ'}, ['japanese']),
        ('regex with a comma, next to a broken one', {**words, 'list': r'/(/, /\d{3,4} coins, now/, /x*/, [a'}, ['regex']),
        ('case-sensitive regex, decoded text', {**words, 'list': '/Spoiler & more <b>/u'}, ['word']),
        ('regex with the g flag: every match, not every other one', {**words, 'list': '/spoiler/gi'}, ['word', 'part', 'note', 'child']),
        ('words switched off keep the list unused', {'words': False, 'ads': True, 'list': 'spoiler'}, ['ad']),
    ]
    for i, (name, cfg, want) in enumerate(cases, 2):
        b, pg, st = await setup(p, layout, cfg)
        got = await hidden(pg, HOME)
        check(f'{layout} {i} {name}', got == want and not st['errs'] and not st['req'], (got, st['errs'][:2], st['req'][:2]))
        if want: check(f'{layout} {i}b no gaps', await pg.evaluate(GAP) <= 1, await pg.evaluate(GAP))
        await b.close()

    for path in ('/i/bookmarks', '/alice/likes'):
        b, pg, st = await setup(p, layout, {**words, 'list': 'spoiler'}, path)
        check(f'{layout} 14 {path} is left alone', await hidden(pg, ['word', 'normal']) == [])
        await b.close()

async def thread(p, layout):
    b, pg, st = await setup(p, layout, {'verified': True}, THREAD_URL)
    got = await hidden(pg, THREAD)
    check(f'{layout} 20 verified replies: not followed people, posters, gold, the viewer or unknown accounts', got == ['r_stranger', 'r_deep'], got)
    await b.close()
    b, pg, st = await setup(p, layout, {'words': True, 'list': 'spoiler'}, THREAD_URL)
    got = await hidden(pg, THREAD)
    check(f'{layout} 21 words: the opened post and what it replies to stay', got == ['r_word'], got)
    check(f'{layout} 22 thread: no page errors, no requests', not st['errs'] and not st['req'], (st['errs'][:2], st['req'][:2]))
    await b.close()

async def gapped(p, layout):
    b, pg, st = await setup(p, layout, {'words': True, 'list': 'spoiler'}, GAPPED_URL)
    got = await hidden(pg, GAPPED)
    check(f'{layout} 23 a post above the opened one stays, also with a gap in the chain of replies', got == ['g_reply'], got)
    await b.close()

async def lists_scroll(p, layout):
    new = layout == 'new'
    # nearly everything hidden: loading has to end
    b, pg, st = await setup(p, layout, {'reposts': True}, '/bob')
    await pg.wait_for_timeout(1500)
    loads = await pg.evaluate('__loads')
    await pg.wait_for_timeout(700)
    lines = await pg.locator('.xt-filter-line').count()
    check(f'{layout} 30 everything hidden: loading stops, later rows take a line', loads == await pg.evaluate('__loads') and loads <= 6 and lines > 10, (loads, lines))
    check(f'{layout} 31 everything hidden: no gaps', await pg.evaluate(GAP) <= 1, await pg.evaluate(GAP))
    if new:
        await pg.evaluate("__go('/bob/reposts')")
        await pg.wait_for_timeout(300)
        check('new 32 the reposts tab of a profile stays', await hidden(pg, BIG[:5]) == [])
    await b.close()

    b, pg, st = await setup(p, layout, {'words': True, 'list': 'spoiler'}, '/mixed')
    gaps, seen = [], set()
    for _ in range(14):
        await pg.mouse.wheel(0, 700)
        await pg.wait_for_timeout(60)
        rows = await pg.evaluate("[...document.querySelectorAll('p')].filter((e) => e.offsetHeight).map((e) => e.textContent)")
        seen |= set(rows)
        # rows mounted this moment still have their estimated size: a real gap stays
        for _ in range(20):
            gap = await pg.evaluate(GAP)
            if gap <= 1: break
            await pg.wait_for_timeout(50)
        gaps.append(gap)
    check(f'{layout} 33 scrolling: rows that come in later are filtered, without gaps', max(gaps) <= 1 and seen == {'fine'}, (gaps, seen))
    await pg.evaluate("__go('/home')")
    await pg.wait_for_timeout(300)
    check(f'{layout} 34 another page without a reload: filtered too', await hidden(pg, ['word', 'normal', 'part']) == ['word'])
    check(f'{layout} 35 lists: no page errors, no requests', not st['errs'] and not st['req'], (st['errs'][:2], st['req'][:2]))
    await b.close()

async def lines(p, layout):
    b, pg, st = await setup(p, layout, {'ads': True, 'words': True, 'list': 'spoiler', 'look': 'line'})
    line = pg.locator('.xt-filter-line', has_text='word spoiler').first
    texts = await pg.locator('.xt-filter-line').all_text_contents()
    check(f'{layout} 40 one line with the reason', texts == ['hidden: ad · show'] + ['hidden: word spoiler · show'] * 3, texts)
    await line.locator('button').click()
    await pg.wait_for_timeout(200)
    check(f'{layout} 41 show brings the post back and opens nothing', await hidden(pg, ['word', 'note']) == ['note'] and not await pg.evaluate('window.__openedPost'))
    if layout == 'new':
        check('new 42 show moves the focus to the post', await pg.evaluate("document.activeElement.id") == 't' + IDS['word'])
    await pg.evaluate(f"document.querySelector('#t{IDS['word']} p').append('!')")
    await pg.wait_for_timeout(100)
    check(f'{layout} 43 a shown post stays when it changes', await hidden(pg, ['word']) == [])
    check(f'{layout} 44 lines: no gaps, no page errors', await pg.evaluate(GAP) <= 1 and not st['errs'], st['errs'][:2])
    await b.close()

async def x_web(p):
    b, pg, st = await setup(p, 'new', {'suggested': True})
    rows = await pg.evaluate("[...document.querySelectorAll('li[data-xt-filter]')].map((e) => e.dataset.key)")
    side = await pg.evaluate("['news', 'follow', 'premium'].filter((n) => document.getElementById('s-' + n).offsetHeight)")
    check('new 50 suggestions: who to follow and premium rows and cards', rows == ['who-to-follow-1', 'messageprompt-1'] and side == ['news'], (rows, side))
    await b.close()

    # j / k: x focuses the next stop without checking that it is visible
    b, pg, st = await setup(p, 'new', {'words': True, 'list': 'spoiler', 'suggested': True})
    path = []
    for key in 'j' * 12 + 'k' * 11:
        await pg.keyboard.press(key)
        path.append(await pg.evaluate("document.activeElement.id.slice(1)"))
    want = [IDS[n] for n in ('normal', 'ad', 'earned', 'mine', 'repost', 'myrepost', 'mypost_reposted', 'part', 'handle', 'name', 'link', 'japanese')]
    check('new 51 j / k step over hidden posts', path == want + want[-2::-1], path)
    await b.close()

    # rows the server drew: react takes over later, without a dom change
    b, pg, st = await setup(p, 'new', {'words': True, 'list': 'spoiler'}, query='&late=1')
    before = await hidden(pg, ['word'])
    await pg.wait_for_function('window.__hydrated')
    await pg.wait_for_function('document.querySelector("li[data-xt-filter]")', timeout=5000)
    check('new 52 posts without data stay until the data is there', before == [] and await hidden(pg, ['word', 'normal']) == ['word'], before)
    await b.close()

    # only the changed row is looked at again
    b, pg, st = await setup(p, 'new', {'words': True, 'list': 'spoiler'})
    seen = await pg.evaluate("""async (id) => {
        const hit = new Set();
        const qsa = Element.prototype.querySelectorAll;
        Element.prototype.querySelectorAll = function (s) { if (s === 'article' && this.matches('li')) hit.add(this.dataset.key); return qsa.call(this, s); };
        document.querySelector('#t' + id + ' p').append(document.createElement('span'));
        await new Promise((r) => setTimeout(r, 200));
        Element.prototype.querySelectorAll = qsa;
        return [...hit];
    }""", IDS['normal'])
    check('new 53 a change inside one post looks at that row only', seen == ['tweet-' + IDS['normal']], seen)

    # x changes its internals: everything stays visible
    await pg.evaluate("(id) => { __records.get = () => { throw new Error('changed'); }; document.querySelector('#t' + id + ' p').append('!'); }", IDS['normal'])
    await pg.wait_for_timeout(100)
    check('new 55 a data source that breaks brings hidden posts back', await hidden(pg, ['word', 'note', 'normal']) == [])
    await pg.evaluate("__go('/mixed')")
    await pg.wait_for_timeout(300)
    check('new 54 a broken data source shows everything', await hidden(pg, MIXED[:4]) == [] and await pg.locator('[data-xt-filter]').count() == 0)
    await b.close()

async def settings(p):
    b, pg, st = await setup(p, 'new')
    await pg.evaluate("() => { __settings(); document.querySelectorAll('.xt-open[aria-expanded=false]').forEach((b) => b.click()); }")
    row = lambda key: pg.locator(f'[data-key="filter.{key}"]')
    got = await pg.evaluate("[...document.querySelectorAll('[data-key^=\"filter.\"]')].map((e) => [e.dataset.key.slice(7), e.type === 'checkbox' ? e.checked : e.value])")
    check('settings 1 every filter is a switch, off by default', got == [['ads', False], ['suggested', False], ['reposts', False], ['verified', False], ['labels', False], ['words', False], ['list', ''], ['look', 'gone']], got)
    check('settings 2 the word list waits for its switch', await row('list').is_disabled())
    await row('ads').check()
    await pg.wait_for_timeout(200)
    check('settings 3 a switch works at once', await hidden(pg, HOME) == ['ad'])
    await row('words').check()
    await row('list').press_sequentially('spoiler, /(/', delay=20)
    soon = await hidden(pg, ['word'])
    note = await pg.locator('.xt-example[role=status]').text_content()
    await pg.wait_for_timeout(800)
    check('settings 4 words apply when typing stops', soon == [] and await hidden(pg, HOME) == ['ad', 'word', 'note', 'child'], (soon, await hidden(pg, HOME)))
    check('settings 5 a broken regex is named', note == 'not a valid regex, ignored: /(/', note)
    await row('look').select_option('line')
    await pg.wait_for_timeout(200)
    check('settings 6 lines', await pg.locator('.xt-filter-line').count() == 4, await pg.locator('.xt-filter-line').count())
    await row('ads').uncheck()
    await row('words').uncheck()
    await pg.wait_for_timeout(200)
    left = await pg.locator('[data-xt-filter], [data-xt-filter-stop], .xt-filter-line').count()
    check('settings 7 all off: every post is back, nothing left behind', await hidden(pg, HOME) == [] and left == 0, left)
    await pg.keyboard.press('Escape')
    check('settings 8 no reload needed, no page errors', await pg.locator('.xt-toast').count() == 0 and not st['errs'], st['errs'][:2])
    await b.close()

    b, pg, st = await setup(p, 'old')
    await pg.evaluate("() => { __settings(); document.querySelectorAll('.xt-open[aria-expanded=false]').forEach((b) => b.click()); }")
    await pg.locator('[data-key="filter.ads"]').check()
    await pg.wait_for_timeout(200)
    check('settings 9 old layout: posts loaded before need a reload, which it says', await pg.locator('.xt-toast').text_content() == 'Reload x to filter the posts already loaded')
    await pg.evaluate("__go('/home')")
    await pg.wait_for_timeout(300)
    check('settings 10 old layout: posts loaded from now on are filtered', await hidden(pg, ['normal', 'ad']) == ['ad'])
    await b.close()

async def main():
    # every part has its own browser: a few at a time
    limit = asyncio.Semaphore(min(4, os.cpu_count() or 2))
    async def run(part, *args):
        async with limit:
            await part(*args)
    async with async_playwright() as p:
        both = [(part, p, layout) for part in (filters, thread, gapped, lists_scroll, lines) for layout in ('new', 'old')]
        await asyncio.gather(*(run(*job) for job in both + [(x_web, p), (settings, p)]))
    failed = [n for n, ok in R if not ok]
    print(f'\n{len(R) - len(failed)}/{len(R)} passed' + (''.join('\n  FAIL ' + n for n in failed)))
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    asyncio.run(main())
