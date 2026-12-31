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
  window.GM_registerMenuCommand = (name, fn) => { window.__settings = fn; };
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

async def fire(pg, *events):
    """wheel events of our own on the mute button, for what a real wheel can't send here; returns (arrow keys x's
    slider got, whether the last event was taken from the page)"""
    return await pg.evaluate("""async (events) => {
      window.__keys = []; let e;
      for (const init of events) {
        e = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
        document.getElementById('mute').dispatchEvent(e);
      }
      await new Promise((r) => setTimeout(r, 50));
      return [window.__keys, e.defaultPrevented];
    }""", list(events))

async def step_setup(p, layout, step):
    """the fixture with the volume step set to step; the video starts at 20 %, x's mute button toggles mute"""
    b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
    ctx = await b.new_context(viewport={'width': 1000, 'height': 700})
    st = {'errs': []}
    html = (BASE / 'fixture.html').read_text(encoding='utf-8')
    async def x(r): await r.fulfill(body=html, content_type='text/html')
    await ctx.route('https://x.com/**', x)
    await ctx.add_init_script("localStorage.getItem('gm:volume') === null && localStorage.setItem('gm:volume', JSON.stringify({step: '%s'}))" % step)
    await ctx.add_init_script(SHIMS)
    await ctx.add_init_script(path=SCRIPT)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: st['errs'].append(str(e)))
    await pg.goto(f'https://x.com/home?layout={layout}')
    await pg.evaluate("""() => {
      const v = document.querySelector('#player video'); v.volume = 0.2;
      document.getElementById('mute').addEventListener('click', () => { v.muted = !v.muted; });
      document.getElementById('player').scrollIntoView({block: 'center'});
    }""")
    await pg.wait_for_timeout(200)
    return b, pg, st

VOL = "Math.round(document.querySelector('#player video').volume * 100)"

async def steps(p):
    # the step is a setting: 1-4 % set the video's volume, 5 and 10 % step x's own slider
    for layout in ('new', 'old'):
        b, pg, st = await step_setup(p, layout, '1')
        keys, moved = await wheel(pg, '#mute', -100)
        check(f'S1 {layout}: step 1 %: one notch up is 21 %, x\'s slider gets no keys, the page stays', await pg.evaluate(VOL) == 21 and keys == [] and moved == 0, (await pg.evaluate(VOL), keys, moved))
        keys, moved = await wheel(pg, '#vol', 100, 3)
        check(f'S2 {layout}: three notches down: 18 %', await pg.evaluate(VOL) == 18 and moved == 0, await pg.evaluate(VOL))
        check(f'S3 {layout}: x\'s saved volume follows', await pg.evaluate("localStorage.getItem('x-video:volume')") == '0.18', await pg.evaluate("localStorage.getItem('x-video:volume')"))
        await b.close()
    b, pg, st = await step_setup(p, 'new', '3')
    await wheel(pg, '#mute', -100, 2)
    check('S4 step 3 %: two notches up from 20 % is 26 %', await pg.evaluate(VOL) == 26, await pg.evaluate(VOL))
    # x starts the next video with its own volume: the kept one goes back on
    got = await pg.evaluate("""async () => {
      const v = document.createElement('video'); document.getElementById('feed').append(v);
      v.volume = 0.25; v.dispatchEvent(new Event('play'));
      await new Promise((r) => setTimeout(r, 50)); return Math.round(v.volume * 100);
    }""")
    check('S5 the next video x starts at its own 25 % gets the kept 26 %', got == 26, got)
    # a change on x's own slider is kept
    got = await pg.evaluate("""async () => {
      const v = document.querySelector('#player video'), s = document.getElementById('vol');
      s.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); v.volume = 0.5;
      await new Promise((r) => setTimeout(r, 50)); return Math.round(v.volume * 100);
    }""")
    await wheel(pg, '#mute', -100)
    check('S6 after a drag on x\'s slider to 50 %, one notch up is 53 %', got == 50 and await pg.evaluate(VOL) == 53, (got, await pg.evaluate(VOL)))
    await pg.evaluate("document.querySelector('#player video').muted = true")
    keys, moved = await wheel(pg, '#mute', 100)
    check('S7 muted: down does nothing', await pg.evaluate("document.querySelector('#player video').muted") and await pg.evaluate(VOL) == 53, await pg.evaluate(VOL))
    await wheel(pg, '#mute', -100)
    check('S8 muted: up unmutes through x\'s mute button and steps up', not await pg.evaluate("document.querySelector('#player video').muted") and await pg.evaluate(VOL) == 56, await pg.evaluate(VOL))
    await pg.evaluate("document.querySelector('#player video').volume = 0.99")
    await wheel(pg, '#mute', -100)
    check('S9 the volume stops at 100 %', await pg.evaluate(VOL) == 100, await pg.evaluate(VOL))
    # a long drag: the changes come more than 1.5 s after the pointerdown
    got = await pg.evaluate("""async () => {
      const v = document.querySelector('#player video'), s = document.getElementById('vol');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      s.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); await wait(1700);
      v.volume = 0.4;
      await wait(50); const got = Math.round(v.volume * 100);
      s.dispatchEvent(new PointerEvent('pointerup', {bubbles: true})); return got;
    }""")
    check('S11 a drag longer than 1.5 s keeps its volume', got == 40, got)
    # x can set the last value of a drag just after the pointer is up
    got = await pg.evaluate("""async () => {
      const v = document.querySelector('#player video'), s = document.getElementById('vol');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      s.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); await wait(1700);
      s.dispatchEvent(new PointerEvent('pointerup', {bubbles: true})); v.volume = 0.3;
      await wait(50); return Math.round(v.volume * 100);
    }""")
    check('S12 a volume set right after a long drag ends is kept', got == 30, got)
    check('S10 no page errors', not st['errs'], st['errs'][:2])
    await b.close()
    b, pg, st = await step_setup(p, 'new', '10')
    keys, moved = await wheel(pg, '#mute', -100)
    check('S11 step 10 %: one notch is two steps of x\'s 5 % slider', keys == ['ArrowUp', 'ArrowUp'] and moved == 0, keys)
    await b.close()

async def live(p):
    # what x's real slider does (checked live 2026-12-20): it reads its value once per tick, so two arrow keys in one
    # tick move it one step; and the video can sit 13 or more levels above the slider
    for layout in ('new', 'old'):
        b, pg, st = await step_setup(p, layout, '10')
        await pg.evaluate("""() => {
          const v = document.querySelector('#player video'); let value = 0.2;
          document.getElementById('vol').addEventListener('keydown', (e) => {
            const next = Math.round((value + (e.key === 'ArrowUp' ? 0.05 : -0.05)) * 100) / 100;
            queueMicrotask(() => { value = next; v.volume = next; });
          });
        }""")
        await wheel(pg, '#mute', -100)
        check(f'L1 {layout}: step 10 % on a slider that reads its value once per tick: one notch is 30 %', await pg.evaluate(VOL) == 30, await pg.evaluate(VOL))
        check(f'L2 {layout}: no page errors', not st['errs'], st['errs'][:2])
        await b.close()
        b, pg, st = await step_setup(p, layout, '1')
        await pg.evaluate("""() => {
          const vol = document.getElementById('vol');
          for (let i = 0; i < 14; i++) { const d = document.createElement('div'); vol.before(d); d.append(vol); }
        }""")
        keys, moved = await wheel(pg, '#mute', -100)
        check(f'L3 {layout}: step 1 % with the video 14 levels above the slider: one notch is 21 %', await pg.evaluate(VOL) == 21 and moved == 0, (await pg.evaluate(VOL), moved))
        await b.close()

async def sound(p):
    # sound while scrolling: two playing videos (a silent canvas stream), muted like x autoplays them
    for layout in ('new', 'old'):
        for on in (False, True):
            b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--autoplay-policy=document-user-activation-required'])
            ctx = await b.new_context(viewport={'width': 1000, 'height': 700})
            errs = []
            html = (BASE / 'fixture.html').read_text(encoding='utf-8')
            async def x(r): await r.fulfill(body=html, content_type='text/html')
            await ctx.route('https://x.com/**', x)
            if on: await ctx.add_init_script("localStorage.setItem('gm:volume', JSON.stringify({step: '5', sound: true}))")
            await ctx.add_init_script(SHIMS)
            await ctx.add_init_script(path=SCRIPT)
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(f'https://x.com/home?layout={layout}')
            # playwright's evaluate counts as a user gesture, so the page starts its videos in a timer and the state is
            # read from what the page itself noted before the first real click
            await pg.add_script_tag(content="""
              window.film = (v, poster) => {
                const c = document.createElement('canvas'); c.width = c.height = 16;
                const g = c.getContext('2d'); setInterval(() => g.fillRect(0, 0, 16, 16), 50);
                v.muted = true; v.poster = 'data:,' + poster; v.srcObject = c.captureStream(20); v.play();
                return v;
              };
              const a = film(document.querySelector('#player video'), 'a'); a.id = 'a';
              const b = document.createElement('video'); b.id = 'b'; b.style.cssText = 'width:500px;height:280px;display:block';
              document.getElementById('post').after(b); film(b, 'b');
              document.getElementById('mute').onclick = () => { a.muted = !a.muted; };
              window.state = () => ['a', 'b'].map((id) => { const v = document.getElementById(id); return v.paused ? 'paused' : v.muted ? 'muted' : 'sound'; });
              window.gesture = false;
              Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ hasBeenActive: window.gesture }) });
              addEventListener('pointerdown', () => { window.gesture = true; }, true);
              document.getElementById('player').scrollIntoView({ block: 'center' });
            """)
            await pg.wait_for_timeout(500)
            state = lambda: pg.evaluate('state()')
            tag = f'{layout}, {"on" if on else "off"}'
            check(f'A1 {tag}: before the first click both videos play muted', await state() == ['muted', 'muted'], await state())
            await pg.mouse.click(900, 20)
            await pg.wait_for_timeout(300)
            check(f'A2 {tag}: after a click ' + ('only the video in the middle has sound' if on else 'nothing changes'), await state() == (['sound', 'muted'] if on else ['muted', 'muted']), await state())
            if on:
                to = lambda sel: pg.evaluate("(s) => document.querySelector(s).scrollIntoView({block: 'center'})", sel)
                await to('#b')
                await pg.wait_for_timeout(300)
                check(f'A3 {tag}: scrolled to the next video, the sound moves there', await state() == ['muted', 'sound'], await state())
                await to('#player')
                await pg.wait_for_timeout(300)
                await pg.click('#mute')
                await pg.wait_for_timeout(300)
                check(f'A4 {tag}: muted by hand it stays muted', (await state())[0] == 'muted', await state())
                await to('#b')
                await pg.wait_for_timeout(300)
                await to('#player')
                await pg.evaluate("""() => { const old = document.getElementById('a'), v = document.createElement('video');
                  old.id = ''; old.replaceWith(v); v.id = 'a'; film(v, 'a'); }""")
                await pg.wait_for_timeout(1300)
                check(f'A5 {tag}: also when x builds it anew after scrolling away and back', (await state())[0] == 'muted', await state())
                # x muting a video by itself is no choice of the user's
                await to('#b')
                await pg.wait_for_timeout(300)
                await pg.evaluate("document.getElementById('b').muted = true")
                await pg.wait_for_timeout(300)
                check(f'A6 {tag}: muted by x itself it gets its sound back', await state() == ['muted', 'sound'], await state())
                await pg.evaluate("document.getElementById('a').muted = false")
                await pg.wait_for_timeout(300)
                check(f'A8 {tag}: a second video that gets sound by itself is muted again', await state() == ['muted', 'sound'], await state())
                await pg.evaluate("""() => { window.__settings(); document.querySelector('.xt-overlay [data-key="volume.sound"]').click(); }""")
                await pg.wait_for_timeout(300)
                check(f'A9 {tag}: switched off in the panel, the sound goes without a reload', await state() == ['muted', 'muted'], await state())
            check(f'A7 {tag}: no page errors', not errs, errs[:2])
            await b.close()

async def even(p):
    # even out loudness: a loud and a quiet tone as blob: videos; the page's output is measured where it leaves web audio
    for layout in ('new', 'old'):
        b, pg, st = await step_setup(p, layout, '5')
        await pg.evaluate("localStorage.setItem('gm:volume', JSON.stringify({step: '5', even: true}))")
        await pg.reload()
        await pg.add_script_tag(content="""
          const plug = AudioNode.prototype.connect;
          AudioNode.prototype.connect = function (to, ...rest) {
            if (to instanceof AudioDestinationNode) { window.tap ||= this.context.createAnalyser(); tap.fftSize = 8192; plug.call(this, tap); }
            return plug.call(this, to, ...rest);
          };
          window.tone = (loud) => {
            const n = 44100 * 20, d = new DataView(new ArrayBuffer(44 + n * 2));
            const str = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
            str(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
            d.setUint32(24, 44100, true); d.setUint32(28, 88200, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); str(36, 'data'); d.setUint32(40, n * 2, true);
            for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, Math.sin(i / 44100 * 440 * 6.2832) * loud * 32767, true);
            return URL.createObjectURL(new Blob([d.buffer], { type: 'audio/wav' }));
          };
          window.play = async (loud, volume) => {
            document.querySelectorAll('video').forEach((v) => v.pause());
            const v = document.createElement('video'); v.src = tone(loud); v.volume = volume; document.body.append(v); window.last = v;
            await v.play();
          };
          window.peak = async () => {
            await new Promise((r) => setTimeout(r, 1000));
            if (!window.tap) return 0;
            const d = new Float32Array(8192); tap.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs));
          };""")
        await pg.mouse.click(900, 20)
        out = {}
        for name, loud, volume in (('loud', 0.8, 1), ('quiet', 0.05, 1), ('low', 0.8, 0.2)):
            await pg.evaluate('([l, v]) => play(l, v)', [loud, volume])
            out[name] = round(await pg.evaluate('peak()'), 3)
        check(f'E1 {layout}: a loud video 16 times the quiet one comes out less than 6 times as loud, both heard', out['quiet'] > 0.05 and out['loud'] / out['quiet'] < 6, out)
        check(f'E2 {layout}: the volume still counts in full: 20 % is a fifth as loud', abs(out['low'] / out['loud'] - 0.2) < 0.03, out)
        await pg.evaluate("""() => { window.__settings(); document.querySelector('.xt-overlay [data-key="volume.even"]').click(); }""")
        got = await pg.evaluate('peak()')
        check(f'E3 {layout}: switched off in the panel, the video sounds as x plays it', abs(got - 0.16) < 0.01, got)
        check(f'E4 {layout}: no page errors', not st['errs'], st['errs'][:2])
        await b.close()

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
            for key in ('ctrlKey', 'shiftKey'):
                keys, taken = await fire(pg, {'deltaY': -100, key: True})
                check(f'V10 {layout}: the wheel with {key} is left to the browser', keys == [] and not taken, (keys, taken))
            keys, taken = await fire(pg, {'deltaY': -3, 'deltaMode': 1})
            check(f'V11 {layout}: a notch in firefox (3 lines) is one step', keys == ['ArrowUp'] and taken, (keys, taken))
            keys, taken = await fire(pg, *({'deltaY': y} for y in (-40, -40, 40, -40, -40)))
            check(f'V12 {layout}: a touchpad changing direction starts counting anew', keys == [] and taken, (keys, taken))
            keys, taken = await fire(pg, {'deltaY': -40})
            check(f'V13 {layout}: and steps once the new direction adds up', keys == ['ArrowUp'], keys)
            if layout == 'new':
                await pg.evaluate("document.getElementById('vol').disabled = true")
                keys, taken = await fire(pg, {'deltaY': -100})
                check('V14 new: a disabled slider is left alone', keys == [] and not taken, (keys, taken))
                await pg.evaluate("document.getElementById('vol').disabled = false")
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

        await steps(p)
        await live(p)
        await sound(p)
        await even(p)

    passed = sum(ok for _, ok in R)
    print(f'{passed}/{len(R)} passed')
    sys.exit(0 if passed == len(R) else 1)

asyncio.run(main())
