"""Records the demo animations of xtweaks and its three single scripts.

Each demo runs the real userscript on stage.html, a small x-like page with one made-up post and photos drawn
here, drives it like a user would (pointer, keys) and writes an animated webp. Same stage, size and pace for
every script, so the four demos look like one set.

    pip install playwright && python -m playwright install chromium
    python demo/record.py                 # all four, from the clones next to this one (../xembed, ...)
    python demo/record.py xsave           # one of: xembed xsave twOpenOriginalImage xtweaks

needs ImageMagick 7 (`magick`) on PATH or in MAGICK. writes <repo>/docs/demo.webp in each clone.
"""
import asyncio, base64, io, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent  # the folder that holds the four clones
W, H, FPS = 800, 660, 12
POST = {'user': 'maralind_demo', 'id': '1866000000000000001', 'n': 4}

SHIMS = r"""(() => {
  const media = Array.from({ length: 4 }, (_, i) => ({ type: 'photo', media_url_https: `https://pbs.twimg.com/media/demo_${i + 1}.jpg` }));
  window.__clip = [];
  window.unsafeWindow = window;
  window.GM_info = { script: { version: '__VERSION__', homepage: '' } };
  window.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); };
  window.GM_setValue = (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v));
  window.__menu = [];
  window.GM_registerMenuCommand = (name, fn) => window.__menu.push({ name, fn });
  window.GM = { getValue: async (k, d) => d, setValue: async () => {}, registerMenuCommand: (name, fn) => window.__menu.push({ name, fn }) };
  window.GM_addStyle = (css) => {
    const s = document.createElement('style');
    s.textContent = css;
    const add = () => (document.head || document.documentElement).append(s);
    document.documentElement ? add() : document.addEventListener('DOMContentLoaded', add);
  };
  window.GM_setClipboard = (text) => window.__clip.push(text);
  navigator.clipboard.writeText = (text) => { window.__clip.push(text); return Promise.resolve(); };
  // downloads show up in a browser-like downloads list
  window.GM_download = (o) => {
    const list = document.getElementById('demo-dl');
    const row = document.createElement('div');
    row.textContent = o.name.split('/').pop();
    setTimeout(() => { list.classList.add('on'); list.append(row); o.onload?.(); }, 250 + list.children.length * 180);
  };
  window.GM_xmlhttpRequest = (o) => {
    if (/tweet-result/.test(o.url)) return void setTimeout(() => o.onload?.({ status: 200, responseText: JSON.stringify({ mediaDetails: media }) }), 50);
    fetch(o.url).then(async (r) => o.onload?.({ status: r.status, response: await r.blob() }), () => o.onerror?.({}));
  };
})();"""

# the pointer, drawn as an svg arrow
CURSOR = """(() => { const c = document.createElement('div'); c.id = 'demo-cursor';
  c.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l16 11.5-7 1.2 4.2 7.3-2.8 1.6-4.2-7.3L5 21z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const k = document.createElement('div'); k.id = 'demo-key'; document.body.append(c, k); })()"""


def magick():
    exe = os.environ.get('MAGICK') or shutil.which('magick')
    if not exe:
        sys.exit('ImageMagick 7 (magick) not found: put it on PATH or set MAGICK')
    return exe


async def photos(b):
    """four landscapes drawn with canvas: no image library and no one else's pictures"""
    pg = await b.new_page()
    out = await pg.evaluate("""() => {
      const sets = [['#0b1d3a', '#f59e0b', '#fde68a', ['#1e293b', '#334155', '#475569']],
                    ['#38bdf8', '#e0f2fe', '#fff7ed', ['#166534', '#15803d', '#4d7c0f']],
                    ['#4c1d95', '#f472b6', '#fecaca', ['#2e1065', '#581c87', '#86198f']],
                    ['#020617', '#1e3a8a', '#e2e8f0', ['#0f172a', '#1e293b', '#334155']]];
      return sets.map(([top, mid, sun, hills], i) => {
        const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
        const g = c.getContext('2d');
        const sky = g.createLinearGradient(0, 0, 0, 900); sky.addColorStop(0, top); sky.addColorStop(1, mid);
        g.fillStyle = sky; g.fillRect(0, 0, 1600, 1200);
        g.fillStyle = sun; g.beginPath(); g.arc(400 + i * 260, 420 - i * 30, 110, 0, 7); g.fill();
        hills.forEach((col, j) => {
          g.fillStyle = col; g.beginPath(); g.moveTo(0, 1200);
          for (let x = 0; x <= 1600; x += 20) g.lineTo(x, 640 + j * 170 - 140 * Math.abs(Math.sin((x + i * 300 + j * 500) / (360 - j * 60))));
          g.lineTo(1600, 1200); g.fill();
        });
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      });
    }""")
    await pg.close()
    return [base64.b64decode(x) for x in out]


class Rec:
    """runs one scene and keeps its frames"""

    def __init__(self, pg):
        self.pg, self.frames, self.t = pg, [], None

    async def hold(self, sec):
        end = time.monotonic() + sec
        while time.monotonic() < end:
            t0 = time.monotonic()
            self.frames.append([await self.pg.screenshot(type='png'), 0])
            if len(self.frames) > 1:
                self.frames[-2][1] = t0 - self.t
            self.t = t0
            await asyncio.sleep(max(0, 1 / FPS - (time.monotonic() - t0)))

    async def point(self, sel, dx=0.5, dy=0.5):
        box = await self.pg.locator(sel).first.bounding_box()
        x, y = box['x'] + box['width'] * dx, box['y'] + box['height'] * dy
        await self.pg.evaluate(f"document.getElementById('demo-cursor').style.transform='translate({x}px,{y}px)'")
        await self.pg.mouse.move(x, y)
        await self.hold(0.7)
        return x, y

    async def click(self, sel, hold=0.9, **kw):
        x, y = await self.point(sel)
        await self.pg.evaluate("(c => { c.classList.remove('click'); void c.offsetWidth; c.classList.add('click'); })(document.getElementById('demo-cursor'))")
        await self.pg.mouse.click(x, y, **kw)
        await self.hold(hold)

    async def key(self, label, key, hold=0.9):
        await self.pg.evaluate(f"(k => {{ k.textContent = {json.dumps(label)}; k.classList.add('on'); }})(document.getElementById('demo-key'))")
        await self.hold(0.35)
        await self.pg.keyboard.press(key)
        await self.hold(0.3)
        await self.pg.evaluate("document.getElementById('demo-key').classList.remove('on')")
        await self.hold(hold)

    def write(self, out):
        self.frames[-1][1] = 1 / FPS
        with tempfile.TemporaryDirectory() as tmp:
            args = [magick(), '-loop', '0']
            for i, (png, sec) in enumerate(self.frames):
                f = Path(tmp) / f'{i:04}.png'
                f.write_bytes(png)
                args += ['-delay', str(max(2, round(sec * 100))), str(f)]
            out.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(args + ['-quality', '82', '-define', 'webp:method=6', str(out)], check=True)
        print(f'{out}  {len(self.frames)} frames  {out.stat().st_size // 1024} kb', flush=True)


# ── scenes ─────────────────────────────────────────────────────────────────
async def embed(r):
    await r.click('[data-engagement-action="share"]')
    await r.click('[role="menuitem"]:has-text("embed")', hold=0.2)
    await r.pg.evaluate('closeMenu()')  # x closes its menu once an item is picked
    await r.hold(1.0)
    await paste(r)

async def paste(r):
    link = await r.pg.evaluate('__clip.at(-1)')
    await r.pg.evaluate("document.querySelector('.chat').classList.add('on')")
    await r.hold(0.5)
    await r.pg.evaluate(f"document.getElementById('msg').textContent = {json.dumps(link)}")
    await r.key('ctrl + v', 'Control', hold=0.5)
    await r.pg.evaluate("document.getElementById('card').classList.add('on')")
    await r.hold(2)
    await r.pg.evaluate("document.querySelector('.chat').classList.remove('on')")

async def save(r, sel):
    await r.click(sel, hold=3.4)
    await r.pg.evaluate("document.getElementById('demo-dl').classList.remove('on')")

async def viewer(r):
    await r.click('a[href$="/photo/1"]', hold=1.4)
    await r.key('j', 'j', hold=1.0)
    await r.key('j', 'j', hold=1.0)
    await r.key('esc', 'Escape', hold=0.6)

async def settings(r):
    await r.pg.evaluate("__menu.find((m) => /settings/i.test(m.name)).fn()")
    await r.hold(2.6)
    await r.pg.keyboard.press('Escape')

SCRIPTS = {
    'xembed': lambda r: embed(r),
    'xsave': lambda r: save(r, '.xsave-btn'),
    'twOpenOriginalImage': lambda r: viewer(r),
    'xtweaks': lambda r: xtweaks(r),
}

async def xtweaks(r):
    await viewer(r)
    await embed(r)
    await save(r, '.xt-save-btn')
    await settings(r)


async def record(p, name, imgs):
    script = ROOT / name / f'{name}.user.js'
    b = await p.chromium.launch()
    ctx = await b.new_context(viewport={'width': W, 'height': H}, color_scheme='dark', locale='en-US')
    errs = []
    stage = (HERE / 'stage.html').read_text(encoding='utf-8')

    async def x(route): await route.fulfill(body=stage, content_type='text/html')
    async def pbs(route):
        m = re.search(r'demo_(\d)', route.request.url)
        await route.fulfill(body=imgs[int(m[1]) - 1] if m else b'', content_type='image/jpeg', headers={'access-control-allow-origin': '*'})
    async def syn(route):
        await route.fulfill(json={'id_str': POST['id'], 'user': {'screen_name': POST['user']}, 'created_at': '2026-12-06T10:00:00.000Z',
                                  'mediaDetails': [{'type': 'photo', 'media_url_https': f'https://pbs.twimg.com/media/demo_{i}.jpg'} for i in range(1, 5)]},
                            headers={'access-control-allow-origin': '*'})
    async def empty(route): await route.fulfill(body='', content_type='application/javascript')
    await ctx.route('https://x.com/**', x)
    await ctx.route('https://pbs.twimg.com/**', pbs)
    await ctx.route('https://cdn.syndication.twimg.com/**', syn)
    await ctx.route('https://abs.twimg.com/**', empty)
    src = script.read_text(encoding='utf-8')
    await ctx.add_init_script(SHIMS.replace('__VERSION__', re.search(r'@version\s+(\S+)', src)[1]))
    late = '@run-at' not in src.split('==/UserScript==')[0]  # twOpenOriginalImage runs at document-end
    if not late:
        await ctx.add_init_script(script=src)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(f"https://x.com/{POST['user']}")
    await pg.wait_for_function('window.__ready')
    if late:
        req = re.search(r'@require\s+(\S+gm_config\.js)', src)
        if req:
            await pg.add_script_tag(content=urllib.request.urlopen(req[1], timeout=60).read().decode())
        await pg.add_script_tag(content=src)
    await pg.evaluate(CURSOR)
    await pg.evaluate("document.getElementById('demo-cursor').style.transform='translate(560px,250px)'")
    await pg.wait_for_timeout(800)
    r = Rec(pg)
    await r.hold(0.8)
    await SCRIPTS[name](r)
    await r.hold(0.6)
    await b.close()
    if errs:
        print(name, 'page errors:', errs, file=sys.stderr)
    r.write(ROOT / name / 'docs' / 'demo.webp')


async def main(names):
    async with async_playwright() as p:
        b = await p.chromium.launch()
        imgs = await photos(b)
        await b.close()
        for name in names:
            await record(p, name, imgs)

if __name__ == '__main__':
    names = sys.argv[1:] or list(SCRIPTS)
    bad = [n for n in names if n not in SCRIPTS]
    if bad:
        sys.exit(f'unknown: {bad}; pick from {list(SCRIPTS)}')
    asyncio.run(main(names))
