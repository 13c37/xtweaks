// ── embed: copy link copies an embed link (vxtwitter, fixupx, …) ─
// also built into the single script xembed (github.com/13c37/xembed), whose docs/how-it-works.md explains it.
// in sync with xembed 1.0.20
defineModule((() => {
  const DOMAINS = [
    ['vxtwitter.com', 'vxtwitter.com'],
    ['fixupx.com', 'fixupx.com (fxembed)'],
    ['o.fixupx.com', 'o.fixupx.com (fxembed, old embed)'],
    ['custom', 'custom…'],
  ];
  let ours = false; // this module does the work, not the standalone script
  const DEFAULTS = { domain: 'vxtwitter.com', custom: '', shareMenu: true, button: false, gif: true, ctrlC: true, toast: true, photo: true };

  /** "fixupx.com" from "https://FixupX.com/foo"; '' if it doesn't look like a host name */
  function cleanDomain(value) {
    const host = String(value || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0];
    return /^[a-z\d-]+(\.[a-z\d-]+)+$/.test(host) ? host : '';
  }

  return {
    id: 'embed',
    name: 'embed links',
    hint: 'copied links show the post in discord and telegram',
    defaults: DEFAULTS,
    fields: [
      ['link', [
        ['domain', 'embed domain', DOMAINS],
        ['custom', 'custom domain', 'text:d.fixupx.com', 'e.g. g.fixupx.com (gallery) or d.fixupx.com (media only)'],
        ['photo', 'keep the photo number', 'switch', 'from the photo viewer, link /photo/2 instead of the whole post'],
      ]],
      ['copy with', [
        ['shareMenu', 'share menu: copy link', 'switch', 'turns x\'s copy link into copy embed link'],
        ['button', 'copy button next to share', 'switch'],
        ['gif', 'star on gifs', 'switch', 'copies the bare gif for discord, ready for its gif favourites'],
        ['ctrlC', 'ctrl + c on a focused post', 'switch', 'select a post with j / k or a click, nothing selected'],
        ['toast', 'show a message after copying', 'switch'],
      ]],
    ],
    // a preset taken out of DOMAINS (service shut down) falls back to the default, also for users who picked it
    load(settings) {
      if (!DOMAINS.some(([value]) => value === settings.domain)) settings.domain = DEFAULTS.domain;
    },
    clean: (key, value) => (key === 'custom' ? cleanDomain(value) : value),
    // the custom domain only counts when "custom…" is picked
    sync(inputs) {
      inputs.custom.disabled = inputs.domain.value !== 'custom';
    },
    standalone: () => !ours && unsafeWindow.xembedLoaded && 'xembed',
    start,
  };

  function start(settings) {
    // the standalone xembed in the same browser: the first one to run does the work, the other stays inactive
    if (!APP.single && unsafeWindow.xembedLoaded) return console.info(LOG, 'embed: the standalone xembed is running, embed links stay off here');
    unsafeWindow.xembedLoaded = ours = true;

    const domain = () => (settings.domain === 'custom' ? cleanDomain(settings.custom) : settings.domain) || DEFAULTS.domain;
    const notify = (text) => settings.toast && toast(text);

    // ── which post ─────────────────────────────────────────────────────────
    const STATUS = /^\/(\w{1,20})\/status\/(\d+)(?:\/(photo|video)\/(\d+))?/;
    // quoted posts: x-web frames them as their own article, the old layout as a [role=link] box without a status link
    // (x-web's post wrapper is a [role=link] too, but it has data-href)
    const QUOTE = '[data-slot="embedded-tweet-frame"], article div[role="link"]:not([data-href])';

    function parse(path) {
      const m = STATUS.exec(path || '');
      return m && { user: m[1], id: m[2], photo: m[3] === 'photo' ? Number(m[4]) : 0 };
    }

    /** the post an article shows: x-web's [data-href] wrapper, else its own status link, else the page url */
    function postOf(article) {
      const wrapper = article?.closest('[data-href]');
      if (wrapper && !wrapper.closest(QUOTE)) {
        const post = parse(wrapper.getAttribute('data-href'));
        if (post) return { ...post, photo: 0 };
      }
      if (article) {
        const own = [...article.querySelectorAll('a[href*="/status/"]')]
          .filter((a) => a.closest('article') === article && !a.parentElement.closest(QUOTE));
        const link = own.find((a) => a.querySelector('time')) || own[0];
        const post = link && parse(new URL(link.href, location.href).pathname);
        if (post) return { ...post, photo: 0 };
      }
      return parse(location.pathname);
    }

    /** the post behind a control: its article or x-web wrapper, else the page url (x's photo / video viewer) */
    const postAt = (el) => postOf(el.closest('article, [data-href]'));

    function embedLink(post) {
      const photo = settings.photo && post.photo ? `/photo/${post.photo}` : '';
      return `https://${domain()}/${post.user}/status/${post.id}${photo}`;
    }

    // ── copy ───────────────────────────────────────────────────────────────
    const copy = async (post) => !!post && copyLink(embedLink(post), domain());

    async function copyLink(link, name) {
      try {
        if (typeof GM_setClipboard === 'function') GM_setClipboard(link, 'text');
        else await navigator.clipboard.writeText(link);
        notify(`Copied ${name} link`);
        return true;
      } catch (err) {
        console.error(LOG, 'embed: copy failed', err);
        notify('Copy failed');
        return false;
      }
    }

    // ── share menu ─────────────────────────────────────────────────────────
    // x-web: [data-engagement-action=share], the menu's aria-labelledby points at it, "copy link" has icon-link.
    // old layout: the share button is the bar's menu button that isn't the repost one; its menu isn't linked to it.
    function isShare(el) {
      if (!el) return false;
      if (el.matches('[data-engagement-action="share"], [data-testid="share"]')) return true;
      return el.matches('[role="group"] button[aria-haspopup="menu"]') && !el.closest('[data-engagement-action]')
        && !/retweet|caret/i.test(el.dataset.testid || '');
    }

    let lastShare = null;
    document.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest?.('button, [role="button"]');
      if (isShare(btn)) lastShare = { el: btn, at: Date.now() };
    }, true);
    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && isShare(e.target.closest?.('button'))) lastShare = { el: e.target.closest('button'), at: Date.now() };
    }, true);

    const COPY_LINK = /^(copy link|link kopieren|copier le lien|copiar enlace|copiar link|copia link|link kopiëren|kopiuj link|リンクをコピー|링크 복사|复制链接|複製連結)/i;

    function copyItem(menu) {
      const items = [...menu.querySelectorAll('[role="menuitem"]')];
      return items.find((i) => 'xtEmbed' in i.dataset) || items.find((i) => i.querySelector('[data-icon="icon-link"]')) || items.find((i) => COPY_LINK.test(i.textContent.trim()));
    }

    function menuOwner(menu) {
      const trigger = document.getElementById(menu.getAttribute('aria-labelledby') || '');
      if (isShare(trigger)) return trigger;
      if (!trigger && lastShare && Date.now() - lastShare.at < 3000 && lastShare.el.isConnected) return lastShare.el;
    }

    function processMenu(menu) {
      const item = copyItem(menu);
      const share = item && menuOwner(menu);
      if (!share) return;
      // no post behind this share (a profile's share): leave x's item alone
      const post = postAt(share);
      if (!post) return;
      item.dataset.xtEmbed = '';
      item.xtEmbedPost = post;
      // relabel x's own text node, so react keeps owning it; done again if x re-renders it
      const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.trim() ? 1 : 3) });
      const text = walker.nextNode();
      if (text && text.nodeValue !== 'Copy embed link') text.nodeValue = 'Copy embed link';
    }

    function closeMenu(item) {
      const menu = item.closest('[role="menu"]');
      const esc = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
      (menu || document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', esc));
    }

    // x's own handler must not run: it would copy the x.com link and show its own message
    function onItem(e) {
      if (!settings.shareMenu) return;
      const item = e.target.closest?.('[role="menuitem"][data-xt-embed]');
      if (!item) return;
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'click' || e.type === 'keydown') {
        copy(item.xtEmbedPost);
        closeMenu(item);
      }
    }
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown']) window.addEventListener(type, onItem, true);

    // fallback for menus the item lookup above doesn't know (other languages on the old layout, future markup):
    // when x itself puts a bare post link on the clipboard, rewrite it on the way
    const X_LINK = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com(\/\w{1,20}\/status\/\d+(?:\/(?:photo|video)\/\d+)?)\/?(?:\?[^\s#]*)?$/;
    function rewrite(text) {
      const m = settings.shareMenu && typeof text === 'string' && X_LINK.exec(text.trim());
      const post = m && parse(m[1]);
      if (!post) return text;
      notify(`Copied ${domain()} link`);
      return embedLink(post);
    }
    try {
      const clipboard = unsafeWindow.navigator.clipboard;
      const writeText = clipboard?.writeText;
      if (writeText) {
        const wrapped = function (text) { return writeText.call(clipboard, rewrite(text)); };
        // firefox + a manager that runs scripts in an isolated world needs exportFunction
        if (typeof exportFunction === 'function') exportFunction(wrapped, clipboard, { defineAs: 'writeText' });
        else clipboard.writeText = wrapped;
      }
    } catch (err) {
      console.warn(LOG, 'embed: clipboard fallback unavailable', err);
    }

    // ── copy button ────────────────────────────────────────────────────────
    // old layout: data-testid; x-web: data-engagement-action (see insin/control-panel-for-twitter "xweb:" commits)
    const LIKE_SELECTOR = '[data-testid="like"], [data-testid="unlike"], [data-engagement-action="like"]';
    const ICONS = {
      embed: ['Copy embed link', 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2'],
      gif: ['Copy GIF link', 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z'],
      done: ['Copied', 'M5 12.5l4.5 4.5L19 7'],
      fail: ['Copy failed', 'M7 7l10 10M17 7 7 17'],
    };

    function setState(btn, state) {
      const [label, d] = ICONS[state === 'idle' ? btn.xtIdle : state];
      btn.dataset.state = state;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.querySelector('path').setAttribute('d', d);
    }

    function createButton(className, idle, copyFrom) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.append(document.createElementNS(ns, 'path'));
      const btn = Object.assign(document.createElement('button'), { type: 'button', className, xtIdle: idle, xtCopy: copyFrom });
      btn.append(svg);
      btn.addEventListener('click', onButton);
      setState(btn, 'idle');
      return btn;
    }

    async function onButton(e) {
      e.preventDefault();
      e.stopPropagation();
      const btn = e.currentTarget;
      const ok = await btn.xtCopy(btn);
      setState(btn, ok ? 'done' : 'fail');
      clearTimeout(btn.xtTimer);
      btn.xtTimer = setTimeout(() => setState(btn, 'idle'), 2000);
    }

    // buttons waiting for the native look. scan() measures them all first, then styles them: reading layout between
    // dom writes would force a fresh layout for every post
    let unstyled = [];

    /** copy icon size, hit area and colour from x's share icon */
    function matchNative() {
      const looks = unstyled.map(([, share]) => {
        const icon = share.querySelector('svg');
        const size = icon?.getBoundingClientRect().width;
        if (!size) return null;
        const box = share.getBoundingClientRect();
        return { size, box: box.height > size ? box.height : 0, color: getComputedStyle(icon).color };
      });
      unstyled.forEach(([btn], i) => {
        const look = looks[i];
        if (!look) return;
        btn.style.setProperty('--xt-size', `${look.size}px`);
        if (look.box) btn.style.setProperty('--xt-box', `${look.box}px`);
        btn.style.setProperty('--xt-color', look.color);
        btn.dataset.styled = '';
      });
      unstyled = [];
    }

    // a narrow row on x-web (the post beside an open photo): x gives every cell the same share of the width, so an added
    // button pushes the counts into the next icon. there the cells are as wide as their content and the icons sit closer.
    // 470 px: where x's icons, five-character counts and two added buttons stop fitting at x's own spacing
    const TIGHT = 470;
    const rows = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) target.toggleAttribute('data-xt-embed-tight', contentRect.width < TIGHT);
    });

    function fitRow(bar, on) {
      if (on && bar.querySelector(':scope > [data-engagement-action]')) return rows.observe(bar);
      rows.unobserve(bar);
      bar.removeAttribute('data-xt-embed-tight');
    }

    function processBar(bar) {
      let btn = bar.querySelector(':scope > .xt-embed-btn');
      const share = settings.button && [...bar.querySelectorAll('button, [role="button"]')].find(isShare);
      if (!share || !postAt(share)) {
        if (btn) fitRow(bar, false);
        return btn?.remove();
      }
      if (!btn) {
        btn = createButton('xt-embed-btn', 'embed', (el) => copy(postAt(el)));
        // shared order after share: download (save), copy embed (embed), open image (viewer)
        let slot = [...bar.children].find((c) => c.contains(share));
        while (slot?.nextElementSibling?.matches('.xt-save-btn, .xsave-btn')) slot = slot.nextElementSibling;
        slot ? slot.after(btn) : bar.append(btn);
        fitRow(bar, true);
      }
      if (!('styled' in btn.dataset)) unstyled.push([btn, share]);
    }

    // ── gif star ───────────────────────────────────────────────────────────
    // copies the picture link of vxtwitter's gif embed, the one discord's own star saves: pasted, it shows the bare gif
    // with a star. it doesn't follow the embed domain: only vxtwitter turns x's mp4 into an avif under a fixed address
    const GIF_MEDIA = 'video[src*="/tweet_video/"], video[poster*="/tweet_video_thumb/"], [data-testid="videoPlayer"] img[src*="/tweet_video_thumb/"]';

    /** x's id of the gif a player shows, undefined when it shows something else */
    function gifIn(player) {
      const media = player.querySelector(GIF_MEDIA);
      return media && /\/tweet_video(?:_thumb)?\/([\w-]+)/.exec(`${media.getAttribute('src')} ${media.poster}`)?.[1];
    }

    async function copyGif(btn) {
      const id = gifIn(btn.xtPlayer);
      return !!id && copyLink(`https://gifconvert.vxtwitter.com/tweet_video/${id}.avif?name=orig`, 'GIF');
    }

    const isGifBadge = (el) => el?.textContent.trim() === 'GIF';

    /** the box of x's "GIF" badge: the text itself on x-web, a box around it on the old layout */
    function gifBadge(player) {
      // most scans have nothing to do here: don't walk a player that shows no badge (yet)
      if (!player.textContent.includes('GIF')) return;
      const text = [...player.querySelectorAll('div, span')].find((el) => !el.firstElementChild && isGifBadge(el));
      for (let el = text; el && el !== player; el = el.parentElement) {
        const look = getComputedStyle(el);
        if (look.backgroundColor !== 'rgba(0, 0, 0, 0)') return { el, size: el.offsetHeight, background: look.backgroundColor, radius: look.borderRadius, corners: look.cornerShape };
      }
    }

    function processGifs() {
      // x reuses players and redraws badges: a star without its gif or badge goes, and comes back below when there is one
      for (const btn of document.querySelectorAll('.xt-embed-gif')) {
        if (!settings.gif || !gifIn(btn.xtPlayer) || !isGifBadge(btn.previousElementSibling)) btn.remove();
      }
      if (!settings.gif) return;
      // x-web: the player is the video's parent
      const players = new Set([...document.querySelectorAll(GIF_MEDIA)].map((el) => el.closest('[data-testid="videoPlayer"]') || el.parentElement));
      // all measured first, then added, like the copy buttons
      const badges = [...players].filter((player) => !player.querySelector('.xt-embed-gif')).map((player) => [player, gifBadge(player)]);
      for (const [player, badge] of badges) {
        if (!badge) continue;
        const btn = createButton('xt-embed-gif', 'gif', copyGif);
        btn.xtPlayer = player;
        if (badge.size) btn.style.setProperty('--xt-embed-box', `${badge.size}px`);
        btn.style.setProperty('--xt-embed-radius', badge.radius);
        if (badge.corners) btn.style.setProperty('--xt-embed-corners', badge.corners);
        btn.style.setProperty('--xt-embed-bg', badge.background);
        badge.el.after(btn);
      }
    }

    // ── ctrl + c on a focused post ─────────────────────────────────────────
    // x's own layers on top (menus, dialogs, listboxes) keep their keys: a post under one doesn't take ctrl + c
    const LAYER = '[role="menu"], [role="dialog"], [role="listbox"]';
    const underLayer = (el) => [...document.querySelectorAll(LAYER)].some((l) => !l.contains(el) && l.getClientRects().length);
    // a dialog stands for a post only when it shows the post's action row (x's media viewers), not likes, report, …
    const isViewer = (dialog) => !!dialog?.querySelector('[data-engagement-action="like"], [data-testid="like"], [data-testid="unlike"]');

    document.addEventListener('keydown', (e) => {
      if (!settings.ctrlC || e.code !== 'KeyC' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const el = document.activeElement;
      if (!el || el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)) return;
      if (String(getSelection()) !== '') return;
      if (underLayer(el)) return;
      // old layout focuses the article, x-web its [data-href] wrapper; x's media viewers have neither, so any status url.
      // a focused quoted post copies the post that quotes it, like the share menu does
      const base = el.closest(QUOTE)?.parentElement || el;
      const article = base.querySelector(':scope > article') || base.closest('article');
      const post = article ? postOf(article) : isViewer(el.closest('[role="dialog"]')) && parse(location.pathname);
      if (!post) return;
      e.preventDefault();
      copy(post);
    }, true);

    // ── scan ───────────────────────────────────────────────────────────────
    let queued = false;
    function queueScan() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(scan);
    }

    function scan() {
      queued = false;
      if (settings.shareMenu) for (const menu of document.querySelectorAll('[role="menu"]')) processMenu(menu);
      const bars = new Set();
      for (const like of document.querySelectorAll(LIKE_SELECTOR)) {
        if (like.closest(QUOTE)) continue;
        // x-web's bar is a role=group only once the post has a reply, repost or like, before that a plain div around the
        // buttons. in the photo viewer each button has a wrapper of its own, so the group comes first
        const post = like.closest('article, [data-href], [role="dialog"]');
        const group = like.closest('[role="group"]');
        if (group && (!post || post.contains(group))) bars.add(group);
        else if (like.dataset.engagementAction) bars.add(like.parentElement);
      }
      for (const bar of bars) processBar(bar);
      matchNative();
      processGifs();
    }

    new MutationObserver(queueScan).observe(document, { childList: true, subtree: true, characterData: true });

    GM_addStyle(`
      .xt-embed-btn { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; align-self: center;
        width: var(--xt-box, 34.75px); height: var(--xt-box, 34.75px); border-radius: 9999px;
        color: var(--xt-color, rgb(113, 118, 123)); cursor: pointer; flex: none;
        transition: color .2s, background-color .2s; }
      .xt-embed-btn:hover, .xt-embed-btn:focus-visible { color: rgb(29, 155, 240); background-color: rgba(29, 155, 240, .1); }
      [data-xt-embed-tight] > [data-engagement-action] { flex: 0 1 auto; }
      [data-xt-embed-tight] [data-engagement-action] > button > :first-child { padding-inline: 3px; }
      [data-xt-embed-tight] button[data-engagement-action="share"], [data-xt-embed-tight] button[data-engagement-action="share"] > :first-child { width: 30px; min-width: 0; padding-inline: 0; }
      [data-xt-embed-tight] > .xt-embed-btn { width: 26px; }
      .xt-embed-btn svg { width: var(--xt-size, 18.75px); height: var(--xt-size, 18.75px); fill: none; stroke: currentColor;
        stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      .xt-embed-gif { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; flex: none;
        width: var(--xt-embed-box, 24px); height: var(--xt-embed-box, 24px); border-radius: var(--xt-embed-radius, 4px); corner-shape: var(--xt-embed-corners, round);
        background: var(--xt-embed-bg, rgba(0, 0, 0, .8)); color: #fff; cursor: pointer; pointer-events: auto; transition: color .2s; }
      .xt-embed-gif:hover, .xt-embed-gif:focus-visible { color: rgb(255, 212, 0); }
      .xt-embed-gif:focus-visible { outline: 2px solid currentColor; }
      .xt-embed-gif svg { width: 62%; height: 62%; fill: none; stroke: currentColor; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; }
      .xt-embed-btn[data-state="done"], .xt-embed-gif[data-state="done"] { color: rgb(0, 186, 124); }
      .xt-embed-btn[data-state="fail"], .xt-embed-gif[data-state="fail"] { color: rgb(244, 33, 46); }
    `);

    return {
      refresh: queueScan,
      spots: () => (settings.shareMenu || settings.button ? [['share button not found', 'article:has(a[href*="/status/"])',
        () => [...document.querySelectorAll('article button, article [role="button"]')].some(isShare)]] : []),
    };
  }
})());
