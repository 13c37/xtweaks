// ── save: a download button on every post with media ───────────────────────
// also built into the single script xsave (github.com/13c37/xsave), whose docs/how-it-works.md explains it.
// in sync with xsave 1.8.14
defineModule((() => {
  let ours = false; // this module does the work, not the standalone script
  const DEFAULTS = { filename: '{user}-{id}-{n}', quoted: true, gifFormat: 'gif', gifFps: 'auto' };
  /** the file name parts, as buttons under the file name field */
  const TOKENS = [
    ['user', 'user', "the poster's handle"],
    ['id', 'id', "the post's number"],
    ['n', 'n', 'number of the media in the post: 1, 2, 3 …'],
    ['date', 'date', 'post date, yyyy-mm-dd'],
    ['type', 'type', 'photo, video or gif'],
    ['filename', 'filename', "x's own name of the media file"],
    ['/', '/ folder', 'everything before it becomes a subfolder'],
  ];
  /** a real post, for the example under the file name field */
  const SAMPLE = ['1866169380556706099', 'nasa', 1, 'photo', 'https://pbs.twimg.com/media/GeUH7xXWsAAx3Qz?format=jpg&name=orig', 'jpg'];

  return {
    id: 'save',
    name: 'download button',
    hint: 'photos, videos and gifs of a post in the best quality',
    defaults: DEFAULTS,
    fields: [
      ['files', [
        ['filename', 'file name', 'text:{user}-{id}-{n}', 'click a part below to insert it'],
        ['quoted', 'include media of quoted posts', 'switch'],
      ]],
      ['gifs', [
        ['gifFormat', 'save gifs as', [['gif', '.gif (converted)'], ['mp4', '.mp4 (original file)']]],
        ['gifFps', 'gif frame rate', [['auto', 'auto (fits the clip)'], [10, '10 fps (smaller)'], [15, '15 fps'], [25, '25 fps (smoother)']]],
      ]],
    ],
    // empty text falls back to the default, frame rates are stored as numbers
    clean(key, value) {
      if (typeof value !== 'string') return value;
      value = value.trim();
      return value === '' ? DEFAULTS[key] : key === 'gifFps' && /^\d+$/.test(value) ? Number(value) : value;
    },
    // live example of the file name, and one button per part that adds it where the cursor is
    helper(key, input) {
      if (key !== 'filename') return;
      const example = h('div', { className: 'xt-example' });
      input.addEventListener('input', () => {
        const [id, user, n, type, url, ext] = SAMPLE;
        example.textContent = `→ ${fileName(input.value.trim() || DEFAULTS.filename, id, user, n, type, url)}.${ext}`;
      });
      const add = (token) => {
        input.focus();
        input.setRangeText(token, input.selectionStart, input.selectionEnd, 'end');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      const parts = TOKENS.map(([token, textContent, title]) => h('button', {
        type: 'button', className: 'xt-token', textContent, title, onclick: () => add(token === '/' ? '/' : `{${token}}`),
      }));
      return h('div', { className: 'xt-help' }, example, h('div', { className: 'xt-tokens' }, ...parts));
    },
    standalone: () => !ours && unsafeWindow.xsaveLoaded && 'xsave',
    start,
  };

  /** file name (may contain folders) from a template */
  function fileName(template, id, user, n, type, url) {
    const date = new Date(Number(BigInt(id) >> 22n) + 1288834974657).toISOString().slice(0, 10);
    const filename = url ? new URL(url).pathname.split('/').pop().replace(/\.\w+$/, '') : '';
    const tokens = { user, id, n, date, type, filename };
    return String(template) // older versions stored a name of digits as a number
      .replace(/\{(\w+)\}/g, (m, key) => tokens[key] ?? m)
      .split(/[/\\]/)
      .map((part) => part.replace(/[:*?"<>|\x00-\x1f]/g, '_').trim())
      .filter((part) => part && part !== '.' && part !== '..')
      .join('/') || `${user}-${id}-${n}`;
  }

  function start(settings) {
    // the standalone xsave in the same browser: the first one to run adds the buttons, the other stays inactive
    const page = unsafeWindow;
    if (!APP.single && page.xsaveLoaded) return console.info(LOG, 'save: the standalone xsave is running, download buttons stay off here');
    page.xsaveLoaded = ours = true;

    // ── media store ──────────────────────────────────────────────────────────
    /** tweet id → { user, items: [{ type, url, ext }] } */
    const media = new Map();
    /** tweet id → quoted tweet id */
    const quotes = new Map();

    function toItem(m) {
      if (m?.type === 'photo' && m.media_url_https) {
        const u = new URL(m.media_url_https);
        const ext = u.searchParams.get('format') || u.pathname.split('.').pop();
        return { type: 'photo', ext, url: `${u.origin}${u.pathname.replace(/\.\w+$/, '')}?format=${ext}&name=orig` };
      }
      const best = (m?.video_info?.variants || [])
        .filter((v) => v.content_type === 'video/mp4' || /\.mp4(\?|$)/.test(v.url))
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
      if (!best) return null;
      return { type: m.type === 'animated_gif' ? 'gif' : 'video', ext: 'mp4', url: best.url };
    }

    function quotedId(t) {
      if (t.legacy?.quoted_status_id_str) return t.legacy.quoted_status_id_str;
      for (const key in t) {
        if (!key.startsWith('quoted')) continue;
        const q = t[key]?.result ?? t[key];
        const id = (q?.tweet ?? q)?.rest_id;
        if (id) return id;
      }
    }

    /** media key in a thumbnail / photo url (video poster, img src, media_url_https) */
    const mediaKey = (url) => /\/(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb|media)\/([\w-]+)/.exec(url || '')?.[1];

    /** media key → post id, so a share row outside any article (immersive feed) finds its post from the media it shows */
    const keys = new Map();
    function addKeys(id, list) {
      for (const m of list) {
        const key = mediaKey(m?.media_url_https);
        if (key) keys.set(key, id);
      }
    }

    function addTweet(t) {
      const user = t.core?.user_results?.result;
      const raw = t.media_entities2 ?? t.legacy?.extended_entities?.media ?? [];
      addKeys(t.rest_id, raw);
      const items = raw.map(toItem).filter(Boolean);
      if (items.length) media.set(t.rest_id, { user: user?.core?.screen_name ?? user?.legacy?.screen_name, items });
      const q = quotedId(t);
      if (q) quotes.set(t.rest_id, q);
    }

    function walk(o) {
      if (!o || typeof o !== 'object') return;
      if (o.__typename === 'Tweet' && o.rest_id) addTweet(o);
      for (const key in o) walk(o[key]);
    }

    function ingest(body) {
      try {
        walk(typeof body === 'string' ? JSON.parse(body) : body);
      } catch {}
      // data can arrive after the posts are drawn: relabel every post without waiting for the next dom change
      queueScan(true);
    }

    // ── network capture: graphql over fetch + xhr, plus x-web's ssr payloads ──
    const expose = (fn) => (typeof exportFunction === 'function' ? exportFunction(fn, page) : fn);
    const isGraphql = (url) => /\/graphql\/[^/]+\/\w+/.test(url);

    const pageFetch = page.fetch;
    page.fetch = expose(function (input) {
      const res = pageFetch.apply(this, arguments);
      if (isGraphql(typeof input === 'string' ? input : String(input?.url ?? input))) {
        res.then((r) => r.clone().text()).then(ingest, () => {});
      }
      return res;
    });

    const xhrOpen = page.XMLHttpRequest.prototype.open;
    page.XMLHttpRequest.prototype.open = expose(function (method, url) {
      if (isGraphql(String(url))) {
        this.addEventListener('load', () => ingest(this.responseType === 'json' ? this.response : this.responseText));
      }
      return xhrOpen.apply(this, arguments);
    });

    // x-web streams graphql results into inline scripts as kind:"Result.Ok",value:"<json string>" and removes them
    function ingestSsr(script) {
      if (script.src || !script.textContent.includes('Result.Ok')) return;
      for (const [, literal] of script.textContent.matchAll(/kind:"Result\.Ok",value:"((?:[^"\\]|\\.)*)"/g)) {
        try {
          ingest(JSON.parse(`"${literal.replace(/\\x([\da-f]{2})/gi, '\\u00$1').replace(/\\'/g, "'")}"`));
        } catch {}
      }
    }

    const fileNameOf = (...args) => fileName(settings.filename, ...args);

    // ── gif encoder (median-cut quantizer + lzw), built on the first gif download ──
    let gifEncoder;
    function createGifEncoder() {
      const codes = new Int32Array(1 << 20);
      const stamps = new Int32Array(1 << 20);
      let generation = 0;

      function quantize(rgba) {
        const n = rgba.length >> 2;
        const bins = new Uint16Array(n);
        const hist = new Uint32Array(32768);
        for (let i = 0, j = 0; i < n; i++, j += 4) {
          bins[i] = ((rgba[j] >> 3) << 10) | ((rgba[j + 1] >> 3) << 5) | (rgba[j + 2] >> 3);
          hist[bins[i]]++;
        }
        const channel = (c, ch) => (c >> (10 - ch * 5)) & 31;
        const box = (colors) => {
          let count = 0, widest = 0, axis = 0;
          for (let ch = 0; ch < 3; ch++) {
            let lo = 31, hi = 0;
            for (const c of colors) {
              const v = channel(c, ch);
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
            if (hi - lo > widest) [widest, axis] = [hi - lo, ch];
          }
          for (const c of colors) count += hist[c];
          return { colors, axis, score: colors.length > 1 ? count * (widest + 1) : 0 };
        };
        const used = [];
        for (let c = 0; c < 32768; c++) if (hist[c]) used.push(c);
        const boxes = [box(used)];
        while (boxes.length < 256) {
          const i = boxes.reduce((best, b, k) => (b.score > boxes[best].score ? k : best), 0);
          const { colors, axis, score } = boxes[i];
          if (!score) break;
          colors.sort((a, b) => channel(a, axis) - channel(b, axis));
          let half = 0, total = 0, cut = 1;
          for (const c of colors) total += hist[c];
          while (cut < colors.length - 1 && (half += hist[colors[cut - 1]]) < total / 2) cut++;
          boxes.splice(i, 1, box(colors.slice(0, cut)), box(colors.slice(cut)));
        }
        const palette = new Uint8Array(768);
        const lut = new Uint8Array(32768);
        boxes.forEach(({ colors }, k) => {
          let r = 0, g = 0, b = 0, w = 0;
          for (const c of colors) {
            const h = hist[c];
            r += channel(c, 0) * h;
            g += channel(c, 1) * h;
            b += channel(c, 2) * h;
            w += h;
            lut[c] = k;
          }
          palette.set([r, g, b].map((v) => Math.round((v / w) * 255 / 31)), k * 3);
        });
        return { palette, indices: bins.map((c) => lut[c]) };
      }

      function lzw(px) {
        const raw = new Uint8Array(px.length * 2 + 16);
        let pos = 0, acc = 0, bits = 0, size = 9, next = 258;
        const emit = (code) => {
          acc |= code << bits;
          for (bits += size; bits >= 8; bits -= 8, acc >>>= 8) raw[pos++] = acc & 255;
          if (size < 12 && next > (1 << size) - 1) size++;
        };
        emit(256);
        generation++;
        let prefix = px[0];
        for (let i = 1; i < px.length; i++) {
          const key = (prefix << 8) | px[i];
          if (stamps[key] === generation) {
            prefix = codes[key];
            continue;
          }
          emit(prefix);
          if (next < 4096) {
            codes[key] = next++;
            stamps[key] = generation;
          } else {
            emit(256);
            generation++;
            size = 9;
            next = 258;
          }
          prefix = px[i];
        }
        emit(prefix);
        emit(257);
        if (bits) raw[pos++] = acc & 255;
        const out = new Uint8Array(1 + pos + Math.ceil(pos / 255) + 1);
        let o = 0;
        out[o++] = 8;
        for (let i = 0; i < pos; i += 255) {
          const chunk = raw.subarray(i, Math.min(i + 255, pos));
          out[o++] = chunk.length;
          out.set(chunk, o);
          o += chunk.length;
        }
        out[o++] = 0;
        return out.subarray(0, o);
      }

      return function encode(width, height) {
        const u16 = (v) => [v & 255, (v >> 8) & 255];
        const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
        const parts = [
          Uint8Array.from([...ascii('GIF89a'), ...u16(width), ...u16(height), 0, 0, 0]),
          Uint8Array.from([0x21, 0xff, 11, ...ascii('NETSCAPE2.0'), 3, 1, 0, 0, 0]),
        ];
        return {
          frame(rgba, delayCs) {
            const { palette, indices } = quantize(rgba);
            parts.push(
              Uint8Array.from([0x21, 0xf9, 4, 0, ...u16(delayCs), 0, 0, 0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0x87]),
              palette,
              lzw(indices),
            );
          },
          finish: () => new Blob([...parts, Uint8Array.of(0x3b)], { type: 'image/gif' }),
        };
      };
    }

    const once = (el, event) =>
      new Promise((resolve, reject) => {
        el.addEventListener(event, resolve, { once: true });
        el.addEventListener('error', () => reject(el.error || new Error(`${event} failed`)), { once: true });
      });

    /** native frame rate from the mp4's mdhd timescale and stts sample durations, if readable */
    function mp4Fps(buf) {
      const bytes = new Uint8Array(buf);
      const view = new DataView(buf);
      const find = (type, from = 0) => {
        for (let i = from; i < bytes.length - 4; i++) {
          if (bytes[i] === type.charCodeAt(0) && String.fromCharCode(...bytes.subarray(i, i + 4)) === type) return i + 4;
        }
        return -1;
      };
      const mdhd = find('mdhd');
      const stts = mdhd < 0 ? -1 : find('stts', mdhd);
      if (stts < 0) return 0;
      const timescale = view.getUint32(mdhd + (bytes[mdhd] === 1 ? 20 : 12));
      let samples = 0, ticks = 0;
      for (let i = 0, n = view.getUint32(stts + 4); i < n; i++) {
        const count = view.getUint32(stts + 8 + i * 8);
        samples += count;
        ticks += count * view.getUint32(stts + 12 + i * 8);
      }
      const fps = ticks ? (timescale * samples) / ticks : 0;
      return fps > 0 && fps <= 120 ? fps : 0;
    }

    /** gif frame delay in 1/100 s: the clip's own rate up to 25 fps, lowered for long or large clips to keep files sane */
    function autoDelay(fps, width, height, duration) {
      const PIXEL_BUDGET = 40e6; // decoded pixels over all frames, roughly 10–25 mb of gif
      let delay = Math.max(4, Math.round(100 / (fps || 15)));
      while (delay < 10 && (duration * 100 / delay) * width * height > PIXEL_BUDGET) delay++;
      return delay;
    }

    async function mp4ToGif(url) {
      gifEncoder ??= createGifEncoder();
      const buf = await (await fetch(url)).arrayBuffer();
      const src = URL.createObjectURL(new Blob([buf], { type: 'video/mp4' }));
      try {
        const video = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src });
        await once(video, 'loadeddata');
        const { videoWidth: w, videoHeight: h, duration } = video;
        const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
        const gif = gifEncoder(w, h);
        const delayCs = settings.gifFps === 'auto' ? autoDelay(mp4Fps(buf), w, h, duration) : Math.round(100 / settings.gifFps);
        for (let t = 0; t < duration; t += delayCs / 100) {
          video.currentTime = t;
          await once(video, 'seeked');
          ctx.drawImage(video, 0, 0, w, h);
          gif.frame(ctx.getImageData(0, 0, w, h).data, delayCs);
        }
        return gif.finish();
      } finally {
        URL.revokeObjectURL(src);
      }
    }

    // ── downloads ────────────────────────────────────────────────────────────
    function saveBlob(blob, name) {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name.split('/').pop() });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    }

    async function saveUrl(url, name) {
      try {
        await new Promise((onload, onerror) => GM_download({ url, name, onload, onerror, ontimeout: onerror }));
      } catch (err) {
        console.warn(LOG, 'save: GM_download failed, using fetch fallback', err);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${res.status} ${url}`);
        saveBlob(await res.blob(), name);
      }
    }

    async function save({ type, url, ext, name }) {
      if (type === 'gif' && settings.gifFormat === 'gif') {
        try {
          return saveBlob(await mp4ToGif(url), `${name}.gif`);
        } catch (err) {
          console.warn(LOG, 'save: gif conversion failed, saving the mp4 instead', err);
        }
      }
      await saveUrl(url, `${name}.${ext}`);
    }

    // ── dom ──────────────────────────────────────────────────────────────────
    const STATUS = /\/(\w{1,20})\/status\/(\d+)/;
    const MEDIA_SELECTOR = 'img[src*="//pbs.twimg.com/media/"], img[src*="video_thumb/"], video';
    // old layout: data-testid; x-web: data-engagement-action (see insin/control-panel-for-twitter "xweb:" commits)
    const LIKE_SELECTOR = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action="like"]';

    // every share button of a post gets the download button next to it; outside articles (media viewer, immersive feed)
    // the share row is found from share itself, not from the route
    const SHARE_SELECTOR = '[data-engagement-action="share"], [aria-label="Share post"]';

    /** the media a share row outside any article belongs to: the nearest ancestor that shows media and holds no other post's share */
    function mediaScope(el) {
      for (let n = el.parentElement, i = 0; n && i < 12; n = n.parentElement, i++) {
        if (n.querySelectorAll(SHARE_SELECTOR).length > 1) return null;
        if (n.querySelector(MEDIA_SELECTOR)) return n;
      }
      return null;
    }

    /**
     * status ids in an article (own, links, quotes) → author handle seen in the dom; without an article, the post whose
     * media the share row's scope shows, else the post in the url
     */
    function tweetIds(article, scope) {
      const ids = new Map();
      const add = (href) => {
        const m = STATUS.exec(href || '');
        if (m && !ids.has(m[2])) ids.set(m[2], m[1]);
      };
      if (article) {
        add(article.closest('[data-href]')?.getAttribute('data-href'));
        for (const a of article.querySelectorAll('a[href*="/status/"]')) add(a.getAttribute('href'));
      } else if (scope) {
        for (const el of scope.querySelectorAll(MEDIA_SELECTOR)) {
          const id = keys.get(mediaKey(el.poster || el.src));
          if (id && !ids.has(id)) ids.set(id, '');
        }
      }
      if (!ids.size) add(location.pathname);
      for (const id of ids.keys()) {
        const q = quotes.get(id);
        if (q && !ids.has(q)) ids.set(q, '');
      }
      return ids;
    }

    function actionBar(article) {
      for (const like of article.querySelectorAll(LIKE_SELECTOR)) {
        if (like.closest('article') !== article) continue;
        return like.dataset.engagementAction ? like.parentElement : like.closest('[role="group"]');
      }
    }

    const ICONS = {
      idle: [null, 'M12 3v11.5M6.5 9l5.5 5.5L17.5 9M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15'],
      loading: ['Downloading…', 'M12 3a9 9 0 1 0 9 9'],
      done: ['Downloaded', 'M5 12.5l4.5 4.5L19 7'],
      fail: ['Download failed', 'M7 7l10 10M17 7 7 17'],
    };

    function setState(btn, state) {
      const [fixed, d] = ICONS[state];
      const label = fixed ?? (btn.dataset.label || 'Download media');
      btn.dataset.state = state;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.querySelector('path').setAttribute('d', d);
    }

    function createButton() {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.append(document.createElementNS(ns, 'path'));
      const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'xt-save-btn' });
      btn.append(svg);
      btn.addEventListener('click', onClick);
      setState(btn, 'idle');
      return btn;
    }

    function collectJobs(article, ids = tweetIds(article)) {
      const jobs = [];
      const seen = new Set();
      for (const [id, domUser] of settings.quoted ? ids : [...ids].slice(0, 1)) {
        const entry = media.get(id);
        entry?.items.forEach((item, i) => {
          if (seen.has(item.url)) return;
          seen.add(item.url);
          jobs.push({ ...item, name: fileNameOf(id, entry.user || domUser || 'x', i + 1, item.type, item.url) });
        });
      }
      return jobs;
    }

    /** "Download image", "Download 4 images + 1 video", "Download GIF as mp4", … */
    function describe(jobs) {
      if (!jobs.length) return 'Download media';
      const nouns = {
        photo: ['image', 'images'],
        video: ['video', 'videos'],
        gif: settings.gifFormat === 'gif' ? ['GIF', 'GIFs'] : ['GIF as mp4', 'GIFs as mp4'],
      };
      const counts = {};
      for (const { type } of jobs) counts[type] = (counts[type] || 0) + 1;
      if (jobs.length === 1) return `Download ${nouns[jobs[0].type][0]}`;
      return `Download ${Object.entries(counts).map(([type, n]) => `${n} ${nouns[type][n === 1 ? 0 : 1]}`).join(' + ')}`;
    }

    // buttons waiting for the native look. scan() measures them all first, then styles them: reading layout between
    // dom writes would force a fresh layout for every post
    let unstyled = [];

    /** copy icon size, hit area and colour from x's own share / bookmark icon in the same bar */
    function matchNative() {
      const looks = unstyled.map(([btn, bar]) => {
        // share's icon first: other scripts' buttons may sit in the same bar
        const icon = bar.querySelector(`:is(${SHARE_SELECTOR}) svg`) || [...bar.querySelectorAll('svg')].reverse().find((svg) => !btn.contains(svg));
        const size = icon?.getBoundingClientRect().width;
        if (!size) return null;
        const box = icon.closest('button, a, [role="button"]')?.getBoundingClientRect();
        return { size, box: box?.height > size ? box.height : 0, color: getComputedStyle(icon).color };
      });
      unstyled.forEach(([btn], i) => {
        const look = looks[i];
        if (!look) return;
        btn.style.setProperty('--xt-save-size', `${look.size}px`);
        if (look.box) btn.style.setProperty('--xt-save-box', `${look.box}px`);
        btn.style.setProperty('--xt-save-color', look.color);
        btn.dataset.styled = '';
      });
      unstyled = [];
    }

    /** a post's media from x's own relay store on the page: the store hangs on a react provider far above the post, a post is
     * the record btoa('Tweet:' + id) and its media are linked records ({ __ref } / { __refs }) under media_entities2 */
    function fromRelay(el, id) {
      try {
        const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
        for (let fiber = key && el[key], depth = 0; fiber && depth < 800; fiber = fiber.return, depth++) {
          const p = fiber.memoizedProps;
          const env = p && [p, p.value, p.environment, p.value?.environment].find((c) => typeof c?.getStore === 'function');
          if (!env) continue;
          const source = env.getStore().getSource();
          const link = (v, n = 0) => {
            if (!v || typeof v !== 'object' || n > 8) return v;
            if (v.__ref) return link(source.get(v.__ref), n + 1);
            if (v.__refs) return v.__refs.map((r) => link(source.get(r), n + 1));
            if (Array.isArray(v)) return v.map((x) => link(x, n + 1));
            return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, link(x, n + 1)]));
          };
          const list = link(source.get(btoa(`Tweet:${id}`))?.media_entities2);
          return Array.isArray(list) ? list : [];
        }
      } catch (err) {
        console.warn(LOG, 'save: relay store lookup failed', err);
      }
      return [];
    }

    /** fills in a post the graphql capture missed (rendered before the hook, other endpoints) from x's relay store on the page.
     * x's public embed api is no option: since 2026-12-18 it answers x's own embed widget only (xsave's docs/how-it-works.md) */
    function resolve(id, user, el) {
      const list = fromRelay(el, id);
      const found = list.map(toItem).filter(Boolean);
      if (!found.length) return;
      addKeys(id, list);
      media.set(id, { user, items: found });
    }

    /** last resort: original-size versions of the photos shown in the post */
    function domPhotos(article) {
      if (!article) return [];
      const [id, user] = tweetIds(article).entries().next().value || [];
      const urls = [...new Set([...article.querySelectorAll('img[src*="//pbs.twimg.com/media/"]')].map((img) => img.src))];
      return urls.map((src, i) => {
        const item = toItem({ type: 'photo', media_url_https: src });
        return { ...item, name: fileNameOf(id || '0', user || 'x', i + 1, 'photo', item.url) };
      });
    }

    async function onClick(e) {
      e.preventDefault();
      e.stopPropagation();
      const btn = e.currentTarget;
      if (btn.dataset.state === 'loading') return;
      const article = btn.closest('article');
      const scope = article ? null : mediaScope(btn);
      setState(btn, 'loading');
      try {
        // first, not only when nothing is there: a captured quote must not hide that the post's own media is missing
        for (const [id, user] of tweetIds(article, scope)) if (!media.has(id)) resolve(id, user, article || scope);
        let jobs = collectJobs(article, tweetIds(article, scope));
        if (!jobs.length) jobs = domPhotos(article);
        if (!jobs.length) throw new Error('no downloadable media found for this post');
        for (const job of jobs) await save(job);
        setState(btn, 'done');
      } catch (err) {
        console.error(LOG, 'save:', err);
        setState(btn, 'fail');
        setTimeout(() => btn.dataset.state === 'fail' && setState(btn, 'idle'), 3000);
      }
    }

    // a narrow row on x-web (the post beside an open photo): x gives every cell the same share of the width, so an added
    // button pushes the counts into the next icon. there the cells are as wide as their content and the icons sit closer.
    // 470 px: where x's icons, five-character counts and two added buttons stop fitting at x's own spacing
    const TIGHT = 470;
    const rows = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) target.toggleAttribute('data-xt-save-tight', contentRect.width < TIGHT);
    });

    function fitRow(bar, on) {
      if (on && bar.querySelector(':scope > [data-engagement-action]')) return rows.observe(bar);
      rows.unobserve(bar);
      bar.removeAttribute('data-xt-save-tight');
    }

    /**
     * article: the post, null for a share row outside any article (media viewer, immersive feed), where the button shows
     * when the row has media and a post. the button goes right after share, before other scripts' buttons
     * (shared order: xtweaks docs/x-ui-rules.md), or at the end of the bar when it has no share
     */
    function process(article, bar = actionBar(article), share = null) {
      if (!bar) return;
      const scope = article ? null : mediaScope(bar);
      const ids = tweetIds(article, scope);
      const show = article
        ? !!article.querySelector(MEDIA_SELECTOR) || [...ids.keys()].some((id) => media.has(id))
        : !!scope && ids.size > 0;
      let btn = bar.querySelector(':scope > .xt-save-btn');
      const shown = !!btn && !btn.hidden;
      if (!btn) {
        if (!show) return;
        btn = createButton();
        bar.dataset.xtSave = '';
        share ||= bar.querySelector(SHARE_SELECTOR);
        const slot = share && [...bar.children].find((c) => c.contains(share));
        if (slot) slot.after(btn);
        else bar.append(btn);
      }
      if (!('styled' in btn.dataset)) unstyled.push([btn, bar]);
      // x recycles article nodes: reset the button when it now belongs to another post
      const main = ids.keys().next().value || '';
      // the label follows the captured media, which can arrive after the button
      const label = describe(collectJobs(article, ids));
      if (btn.dataset.tweet !== main || btn.dataset.label !== label) {
        if (btn.dataset.tweet !== main) btn.dataset.state = 'idle';
        btn.dataset.tweet = main;
        btn.dataset.label = label;
        if (btn.dataset.state === 'idle') setState(btn, 'idle');
      }
      btn.hidden = !show;
      if (show !== shown) fitRow(bar, show);
    }

    // x changes the page many times per second, mostly inside one post (counts, media loading): a scan visits only the
    // posts the dom changed in since the last one. new post data, another url or changed settings revisit every post
    let queued = false;
    let full = true;
    let path = '';
    const changed = new Set();
    function queueScan(all = false) {
      if (all) full = true;
      if (queued) return;
      queued = true;
      requestAnimationFrame(scan);
    }

    function changedArticles() {
      const out = new Set();
      const up = (el) => {
        for (let a = el?.closest('article'); a; a = a.parentElement?.closest('article')) out.add(a);
      };
      for (const node of changed) {
        if (!node.isConnected) continue;
        up(node);
        if (node.nodeType === 1) for (const a of node.querySelectorAll('article')) out.add(a);
      }
      changed.clear();
      return out;
    }

    function scan() {
      queued = false;
      if (location.pathname !== path) {
        path = location.pathname;
        full = true;
      }
      const articles = full ? document.querySelectorAll('article') : changedArticles();
      if (full) changed.clear();
      full = false;
      // every post with its own action bar, x-web nests posts in an outer article; quoted posts never get one
      for (const article of articles) {
        if (article.isConnected && !article.closest('[data-slot="embedded-tweet-frame"]')) process(article);
      }
      for (const share of document.querySelectorAll(SHARE_SELECTOR)) {
        if (!share.closest('article, .xt-save-btn')) process(null, share.closest('[role="group"]') || share.parentElement, share);
      }
      matchNative();
    }

    new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target.nodeName === 'SCRIPT') ingestSsr(m.target);
        for (const node of m.addedNodes) {
          if (node.nodeName === 'SCRIPT') ingestSsr(node);
          // an added element may hold whole posts; added text or a removed child changes the post it sits in
          else changed.add(node.nodeType === 1 ? node : m.target);
        }
        if (m.removedNodes.length) changed.add(m.target);
      }
      queueScan();
    }).observe(document, { childList: true, subtree: true });

    GM_addStyle(`
      .xt-save-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; align-self: center;
        width: var(--xt-save-box, 34.75px); height: var(--xt-save-box, 34.75px); border-radius: 9999px;
        color: var(--xt-save-color, rgb(113, 118, 123)); cursor: pointer; flex: none; pointer-events: auto;
        transition: color .2s, background-color .2s; }
      [data-xt-save-tight] > [data-engagement-action] { flex: 0 1 auto; }
      [data-xt-save-tight] [data-engagement-action] > button > :first-child { padding-inline: 3px; }
      [data-xt-save-tight] button[data-engagement-action="share"], [data-xt-save-tight] button[data-engagement-action="share"] > :first-child { width: 30px; min-width: 0; padding-inline: 0; }
      [data-xt-save-tight] > .xt-save-btn { width: 26px; }
      .xt-save-btn[hidden] { display: none; }
      .xt-save-btn:hover, .xt-save-btn:focus-visible { color: rgb(29, 155, 240); background-color: rgba(29, 155, 240, .1); }
      .xt-save-btn svg { width: var(--xt-save-size, 18.75px); height: var(--xt-save-size, 18.75px); fill: none; stroke: currentColor;
        stroke-width: 2; stroke-linecap: butt; stroke-linejoin: miter; }
      .xt-save-btn[data-state="loading"] svg { stroke-linecap: round; }
      .xt-save-btn[data-state="loading"] svg { animation: xt-save-spin .8s linear infinite; }
      .xt-save-btn[data-state="done"] { color: rgb(0, 186, 124); }
      .xt-save-btn[data-state="fail"] { color: rgb(244, 33, 46); }
      @keyframes xt-save-spin { to { transform: rotate(360deg); } }
    `);

    return {
      refresh: () => queueScan(true),
      spots: () => [['no download button on posts with photos', 'article img[src*="//pbs.twimg.com/media/"]',
        () => !!document.querySelector('.xt-save-btn')]],
    };
  }
})());
