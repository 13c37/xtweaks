"""Release checks for the settings panel itself: the overview, opening a tweak, the search, settings that depend on
others, the offer to reload, the keyboard. Runs on the embed suite's x-web page and stand-ins. Build first: node build.js

    python tests/panel/suite.py                # tests ../xtweaks.user.js
    python tests/panel/suite.py path/to/other.user.js
"""
import asyncio, importlib.util, sys
from pathlib import Path
from playwright.async_api import async_playwright

spec = importlib.util.spec_from_file_location('embed_suite', Path(__file__).resolve().parent.parent / 'embed' / 'suite.py')
page = importlib.util.module_from_spec(spec)
spec.loader.exec_module(page)
R, check, ev, toast = page.R, page.check, page.ev, page.toast

OPEN = "() => window.__menu.find((m) => m.name === 'settings').fn()"
# what a person sees: tweaks by their switch's key, settings by theirs
SEEN = """() => { const seen = (e) => !!e.offsetParent; const keys = (s) => [...document.querySelectorAll(s)].filter(seen).map((i) => i.dataset.key);
    return { tweaks: keys('.xt-head [data-key]'), settings: keys('.xt-body [data-key]') }; }"""
ORDER = ['filter', 'viewer', 'drag', 'volume', 'save', 'embed']

async def overview(p):
    b, pg, st = await page.setup(p, 'new')
    await ev(pg, OPEN)
    got = await ev(pg, SEEN)
    check('P1 opens with every tweak in its order and no settings', got == {'tweaks': ORDER, 'settings': []}, got)
    got = await ev(pg, "() => { const p = document.querySelector('.xt-panel'); return p.scrollHeight <= p.clientHeight; }")
    check('P2 all tweaks fit without scrolling', got)
    button = pg.locator('.xt-open:has-text("download button")')
    await button.click()
    got = [await ev(pg, SEEN), await button.get_attribute('aria-expanded'), await pg.is_checked('[data-key=save]')]
    check('P3 a click on a tweak shows its settings and leaves its switch alone',
          got == [{'tweaks': ORDER, 'settings': ['save.filename', 'save.quoted', 'save.gifFormat', 'save.gifFps']}, 'true', True], got)
    await button.click()
    got = [(await ev(pg, SEEN))['settings'], await button.get_attribute('aria-expanded')]
    check('P4 another click hides them', got == [[], 'false'], got)
    await pg.click('.xt-open:has-text("drag photo")')
    check('P5 a tweak without settings is switched by its row', not await pg.is_checked('[data-key=drag]'))
    got = await ev(pg, "() => [...document.querySelectorAll('.xt-head [data-key]')].map((i) => i.ariaLabel)")
    check('P6 every switch has the name of its tweak', len(got) == 6 and all(got), got)
    line = pg.locator('.xt-open:has-text("hide posts") small')
    got = [await line.text_content()]
    await pg.click('.xt-open:has-text("hide posts")')
    for key in ('ads', 'words'): await pg.click(f'[data-key="filter.{key}"]')
    got.append(await line.text_content())
    await pg.fill('[data-key="filter.list"]', 'spoiler'); got.append(await line.text_content())
    await pg.click('[data-key=filter]'); got.append(await line.text_content())
    check('P8 the filter says what it hides, or what it could while it is off', got == ['hides nothing yet, open to choose', 'hides ads', 'hides ads, words', 'ads, suggestions, reposts, blue-check replies, words'], got)
    await pg.click('.xt-open:has-text("photo viewer")')
    await ev(pg, "() => document.querySelector('[data-key=\"viewer.SUPPRESS_FILENAME_SUFFIX\"]').scrollIntoView({ block: 'center' })")
    got = await ev(pg, "() => { const top = (s) => document.querySelector(s).getBoundingClientRect(); return Math.round(top('[data-key=viewer]').top - top('.xt-panel header').bottom); }")
    check("P9 a long tweak's name stays in sight while its settings scroll", 0 <= got < 40, got)
    check('P7 overview: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def search(p):
    b, pg, st = await page.setup(p, 'new')
    await ev(pg, OPEN)
    async def find(text):
        await pg.fill('.xt-search', text)
        return await ev(pg, SEEN)
    check('Q1 ready to type', await ev(pg, "() => document.activeElement.className") == 'xt-search')
    await pg.keyboard.type('frame rate')
    got = await ev(pg, SEEN)
    check('Q2 finds a setting, with its tweak above it', got == {'tweaks': ['save'], 'settings': ['save.gifFps']}, got)
    got = await ev(pg, "() => [...document.querySelectorAll('.xt-panel h3')].filter((e) => e.offsetParent).map((e) => e.textContent)")
    check('Q18 and only the heading it belongs to', got == ['gifs'], got)
    got = await find('RATE  gif')
    check('Q3 words in any order and case', got['settings'] == ['save.gifFps'], got)
    got = await find('retweets')
    check("Q4 finds it by x's old word too", got['settings'] == ['filter.reposts'], got)
    got = await find('ad')
    check('Q5 from the start of a word: "ad" finds ads, not download', 'filter.ads' in got['settings'] and not any(k.startswith('save.') for k in got['settings']), got)
    got = await find('15 fps')
    check("Q6 finds what a select offers", got['settings'] == ['save.gifFps'], got)
    got = await find('custom domain')
    check('Q7 a setting that is hidden for now is found, greyed out', 'embed.custom' in got['settings'] and await pg.is_disabled('[data-key="embed.custom"]'), got)
    got = await find('carousels')
    check('Q8 finds a tweak without settings', 'drag' in got['tweaks'], got)
    heads = await ev(pg, "() => [...document.querySelectorAll('.xt-fields')].filter((e) => e.offsetParent && ![...e.querySelectorAll('[data-key]')].some((i) => i.offsetParent)).length")
    check('Q9 no heading without a setting under it', heads == 0, heads)
    got = await find('zzz')
    note = await pg.locator('.xt-none').text_content()
    check('Q10 says when there is nothing', got == {'tweaks': [], 'settings': []} and note == 'no setting for “zzz”', (got, note))
    await pg.keyboard.press('Escape')
    got = [await ev(pg, SEEN), await ev(pg, "() => document.querySelector('.xt-search')?.value ?? 'closed'")]
    check('Q11 esc clears the search first and shows all tweaks closed', got == [{'tweaks': ORDER, 'settings': []}, ''], got)
    check('Q12 searching saves nothing', await ev(pg, "() => Object.keys(localStorage).filter((k) => k.startsWith('gm:'))") == [])
    await find('quoted posts')
    await pg.keyboard.press('Enter'); await pg.keyboard.press('Space')
    got = await ev(pg, "() => [document.activeElement.dataset.key, document.activeElement.checked]")
    check('Q13 enter steps into the results, the keyboard changes them', got == ['save.quoted', False], got)
    await pg.keyboard.type('x')
    got = [await ev(pg, "() => document.activeElement.className"), await pg.input_value('.xt-search')]
    check('Q14 typing on a switch goes to the search', got == ['xt-search', 'quoted postsx'], got)
    await pg.keyboard.press('Escape'); await pg.click('.xt-open:has-text("embed links")')
    await pg.select_option('[data-key="embed.domain"]', 'custom'); await pg.focus('[data-key="embed.custom"]')
    await pg.keyboard.type('a.b')
    got = [await pg.input_value('[data-key="embed.custom"]'), await pg.input_value('.xt-search')]
    check('Q15 typing in a text field stays there', got == ['a.b', ''], got)
    await pg.keyboard.press('Escape')
    check('Q16 esc without a search closes', await pg.locator('.xt-overlay').count() == 0)
    check('Q17 search: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def dependent(p):
    b, pg, st = await page.setup(p, 'new')
    await ev(pg, OPEN)
    for button in await pg.locator('button.xt-open').all(): await button.click()
    seen = lambda key: pg.is_visible(f'[data-key="{key}"]')
    for what, owner, keys in (
        ('the word list', 'filter.words', ['filter.list']),
        ("the post button's label", 'viewer.DISPLAY_ORIGINAL_BUTTONS', ['viewer.BUTTON_TEXT']),
        ('places and what a click does', 'viewer.OVERRIDE_CLICK_EVENT', ['viewer.PLACE_TIMELINE', 'viewer.PLACE_DM', 'viewer.DEFAULT_ACTION_ON_ALT_CLICK_EVENT']),
        ('one photo at a time', 'viewer.DISPLAY_OVERLAY', ['viewer.VIEWER_CAROUSEL']),
        ('when download buttons show', 'viewer.DOWNLOAD_HELPER_SCRIPT_IS_VALID', ['viewer.HIDE_DOWNLOAD_BUTTON_AUTOMATICALLY']),
    ):
        await pg.set_checked(f'[data-key="{owner}"]', True); on = [await seen(k) for k in keys]
        # the post button uses the click actions too, so it has to be off for them to go
        await pg.set_checked('[data-key="viewer.DISPLAY_ORIGINAL_BUTTONS"]', owner.endswith('BUTTONS'))
        await pg.set_checked(f'[data-key="{owner}"]', False); off = [await seen(k) for k in keys]
        check(f'D1 {what}: only there while it does something', all(on) and not any(off), (on, off))
    await pg.set_checked('[data-key="viewer.DISPLAY_ORIGINAL_BUTTONS"]', True)
    check('D2 the post button alone still needs the click actions, not the places',
          await seen('viewer.DEFAULT_ACTION_ON_CLICK_EVENT') and not await seen('viewer.PLACE_POST'))
    await pg.click('[data-key=filter]')
    got = [await seen('filter.ads'), await pg.is_disabled('[data-key="filter.ads"]'), await seen('filter.list')]
    check('D3 tweak off: its settings stay in sight, greyed out', got == [True, True, False], got)
    check('D4 dependent settings: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def reload(p):
    b, pg, st = await page.setup(p, 'new')
    await ev(pg, OPEN)
    offer = pg.locator('.xt-reload')
    check('L1 nothing changed: no reload offered', not await offer.is_visible() and await pg.is_visible('.xt-by'))
    await pg.click('.xt-open:has-text("embed links")'); await pg.click('[data-key="embed.ctrlC"]')
    check('L2 a setting that works at once: none either', not await offer.is_visible())
    await pg.click('[data-key=volume]'); on = await offer.is_visible()
    await pg.click('[data-key=volume]'); back = await offer.is_visible()
    check('L3 a tweak switched off offers it, switched back on no longer', on and not back, (on, back))
    await pg.click('[data-key=volume]'); await pg.click('.xt-x'); await ev(pg, OPEN)
    check('L4 still offered when the panel is opened again', await offer.is_visible())
    async with pg.expect_navigation(): await offer.click()
    await pg.wait_for_function('window.__ready === true'); await ev(pg, OPEN)
    got = [await pg.is_checked('[data-key=volume]'), await offer.is_visible()]
    check('L5 it reloads x and is done', got == [False, False], got)
    await pg.click('.xt-open:has-text("photo viewer")'); await pg.click('[data-key="viewer.PLACE_DM"]')
    check('L6 offered for settings the viewer reads once at the start', await offer.is_visible())
    await pg.click('[data-key="viewer.PLACE_DM"]')
    check('L8 not offered any more once the setting is back', not await offer.is_visible())
    await pg.click('[data-key=volume]'); await pg.click('.xt-x'); await pg.wait_for_timeout(100)
    got = [await toast(pg)]
    await ev(pg, OPEN); await pg.click('[data-key=volume]'); await ev(pg, "() => document.querySelector('.xt-toast')?.remove()")
    await pg.click('.xt-x'); await pg.wait_for_timeout(100); got.append(await toast(pg))
    check('L9 closing asks for a reload, but not when the switch is back where it was', got == ['Reload x to switch tweaks on or off', None], got)
    check('L7 reload: no page errors', not st['errs'], st['errs'][:2])
    await b.close()

async def standalone(p):
    # the single scripts are installed too and ran first
    b = await p.chromium.launch(executable_path=page.os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1280, 'height': 900})
    html = (page.BASE / 'fixture_new.html').read_text(encoding='utf-8')
    async def x(r): await r.fulfill(body=html, content_type='text/html')
    await ctx.route('https://x.com/**', x)
    await ctx.add_init_script(page.SHIMS)
    await ctx.add_init_script("""window.xsaveLoaded = window.xembedLoaded = true;
        document.addEventListener('DOMContentLoaded', () => document.documentElement.append(Object.assign(document.createElement('b'), { id: 'twOpenOriginalImage_touched' })));""")
    await ctx.add_init_script(path=page.SCRIPT)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await page.goto(pg, 'https://x.com/home')
    await ev(pg, OPEN)
    got = await ev(pg, SEEN)
    check('S1 a tweak its standalone script does has no switch here', got == {'tweaks': ['filter', 'volume'], 'settings': []}, got)
    got = await ev(pg, "() => [...document.querySelectorAll('div.xt-open small')].map((e) => e.textContent.split(' ')[0])")
    check('S2 and says which script does it', got == ['twOpenOriginalImage', 'twOpenOriginalImage', 'xsave', 'xembed'], got)
    await pg.keyboard.type('frame rate')
    got = [await ev(pg, SEEN), await ev(pg, "() => [...document.querySelectorAll('.xt-open')].filter((e) => e.offsetParent).map((e) => e.innerText.split('\\n')[0])")]
    check('S3 the search leads there too', got == [{'tweaks': [], 'settings': []}, ['download button']], got)
    await pg.keyboard.press('Escape')
    await pg.click('.xt-reset'); await pg.click('.xt-reset')
    check('S4 no reload offered for them', not await pg.is_visible('.xt-reload'))
    check('S5 standalone scripts: no page errors', not errs, errs[:2])
    await b.close()

async def main():
    async with async_playwright() as p:
        await asyncio.gather(overview(p), search(p), dependent(p), reload(p), standalone(p))
    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
