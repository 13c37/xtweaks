// ── filter: hides ads, suggestions, reposts, verified replies, labelled posts and words ─
// no single script. hides in the dom only, from data x already loaded: no requests, nothing is taken out of x's
// responses, no action on the account. rule for every filter: missing or unknown data means the post stays visible.
// where the data comes from (new layout checked live 2026-12-22, the old one from public source code only):
// - new layout: x's own relay store on the page, found through the react fiber of the post (like save's fallback).
//   the store always has what is on screen, so there is nothing to capture or to keep.
// - old layout: graphql responses over xhr, kept as small records in a bounded map.
// how rows hide: x's list measures its rows and closes the gap by itself. on the new layout a row keeps 1px; j / k
// would stop on hidden posts, so they lose x's data-navigation-stop until they are shown again.
defineModule((() => {
  const DEFAULTS = { ads: false, suggested: false, reposts: false, verified: false, labels: false, words: false, list: '', look: 'gone' };
  const FILTERS = ['ads', 'suggested', 'reposts', 'verified', 'labels', 'words'];
  // scripts written without spaces between words: there a word matches anywhere in the text
  const UNSPACED = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmr}\p{scx=Mymr}]/u;

  return {
    id: 'filter',
    name: 'hide posts',
    hint: 'ads, suggestions, reposts, blue-check replies, words',
    // it starts with every filter off: on, but hiding nothing, is worth saying
    summary(settings) {
      const on = { ads: 'ads', suggested: 'suggestions', reposts: 'reposts', verified: 'blue-check replies', labels: 'ai and paid posts', words: 'words' };
      const hides = FILTERS.filter((key) => settings[key] && (key !== 'words' || settings.list.trim())).map((key) => on[key]);
      return hides.length ? `hides ${hides.join(', ')}` : 'hides nothing yet, open to choose';
    },
    defaults: DEFAULTS,
    fields: [
      ['what to hide', [
        ['ads', 'ads', 'switch'],
        ['suggested', 'suggestions', 'switch', 'who to follow, discover more, premium offers (new layout only)'],
        ['reposts', 'reposts', 'switch'],
        ['verified', 'replies from blue-check accounts', 'switch', 'except people you follow and the original poster'],
        ['labels', 'ai-generated and paid partnership', 'switch', 'posts x labels as one of them (new layout only)'],
        ['words', 'posts with these words', 'switch', 'in the text, name or handle'],
        ['list', 'words', 'text:spoiler, @handle, /regex/', 'separated by commas'],
      ]],
      ['hidden posts', [
        ['look', 'in place of a hidden post', [['gone', 'nothing'], ['line', 'one line with the reason']], 'only on your screen; never the opened post, what it replies to, or your own'],
      ]],
    ],
    sync: (inputs) => { inputs.list.disabled = !inputs.words.checked; },
    helper(key, input) {
      if (key !== 'list') return;
      const note = h('div', { className: 'xt-example', role: 'status' });
      input.addEventListener('input', () => {
        const { bad } = parseWords(input.value);
        note.textContent = bad.length ? `not a valid regex, ignored: ${bad.join(', ')}` : '';
        note.hidden = !bad.length;
      });
      return note;
    },
    start,
  };

  /** the word list as [{ name, test: RegExp }], and the entries that are no valid regex */
  function parseWords(list) {
    const rules = [];
    const bad = [];
    // a regex may hold commas, so it ends at its closing slash and not at the next comma
    for (const [, source, flags, word] of String(list).matchAll(/\s*(?:\/((?:\\.|[^\\/])+)\/([a-z]*)\s*(?=,|$)|([^,]+))/gi)) {
      const name = (word ?? `/${source}/${flags}`).trim();
      if (!name) continue;
      try {
        if (name[0] === '/' && !source) throw new SyntaxError('no closing slash');
        // without flags of its own a regex ignores case; g and y would make test() remember its last position
        const test = source ? new RegExp(source, flags ? flags.replace(/[gy]/g, '') : 'i') : wordTest(name);
        if (test.test('')) throw new SyntaxError('matches everything');
        rules.push({ name, test });
      } catch {
        bad.push(name);
      }
    }
    return { rules, bad };
  }

  /** a plain word matches whole words only: "cat" is not in "category" */
  function wordTest(word) {
    const text = word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(UNSPACED.test(word) ? text : `(?<![\\p{L}\\p{N}_])${text}(?![\\p{L}\\p{N}_])`, 'iu');
  }

  function start(settings) {
    const page = unsafeWindow;
    const ROW = 'li[data-index], [data-testid="cellInnerDiv"]';
    // lists the viewer made or that are addressed to them
    const SKIP = /^\/(?:notifications|messages|i\/(?:bookmarks|history|chat))(?:\/|$)|^\/\w+\/likes\/?$/;
    const oldLayout = () => !!document.getElementById('react-root');

    /** a map that forgets its oldest entries */
    class Bounded extends Map {
      constructor(max) {
        super();
        this.max = max;
      }
      set(key, value) {
        super.delete(key);
        super.set(key, value);
        if (this.size > this.max) super.delete(this.keys().next().value);
        return this;
      }
    }

    // ── post data: one reader for both layouts ───────────────────────────────
    /** the page's relay environment, new layout */
    let env = null;
    /** the relay store's records of this pass, null on the old layout */
    let records = null;

    /** a value deep in a graphql object; linked relay records ({ __ref }) are followed */
    const link = (v) => (v?.__ref ? records?.get(v.__ref) : v);
    const get = (o, ...path) => path.reduce((v, key) => link(v?.[key]), link(o));

    const fiberOf = (el) => {
      for (const key in el) if (key.startsWith('__reactFiber$')) return el[key];
      return null;
    };

    function findEnv(el) {
      for (let fiber = fiberOf(el), depth = 0; fiber && depth < 800; fiber = fiber.return, depth++) {
        const p = fiber.memoizedProps;
        const found = p && [p, p.value, p.environment, p.value?.environment].find((c) => typeof c?.getStore === 'function');
        if (found) return found;
      }
      return null;
    }

    /** the relay store as it is now, new layout */
    function readStore(rows) {
      env ??= findEnv(rows.find((row) => row.firstElementChild)?.firstElementChild);
      records = env?.getStore().getSource() ?? null;
    }

    function readUser(user) {
      if (!user) return null;
      return {
        id: user.rest_id,
        handle: get(user, 'core', 'screen_name') ?? get(user, 'legacy', 'screen_name'),
        name: get(user, 'core', 'name') ?? get(user, 'legacy', 'name') ?? '',
        // businesses (gold) and governments (grey) have a verified type of their own and are no blue checks
        blue: (get(user, 'verification', 'is_blue_verified') ?? user.is_blue_verified) === true
          && !(get(user, 'verification', 'verified_type') ?? get(user, 'legacy', 'verified_type')),
        following: get(user, 'relationship_perspectives', 'following') ?? get(user, 'legacy', 'following'),
        hasBlue: typeof (get(user, 'verification', 'is_blue_verified') ?? user.is_blue_verified) === 'boolean',
      };
    }

    /** what the filters need to know about a post; `original` is the reposted post of a repost */
    function readPost(raw) {
      const t = get(raw, 'tweet') ?? link(raw);
      if (!t?.rest_id) return null;
      const reposted = get(t, 'legacy', 'retweeted_status_results') ?? get(t, 'legacy', 'retweeted_status_result');
      const note = get(t, 'note_tweet', 'note_tweet_results', 'result', 'text');
      const from = get(t, 'details', 'display_text_range') ?? get(t, 'legacy', 'display_text_range');
      const full = get(t, 'details', 'full_text') ?? get(t, 'legacy', 'full_text');
      return {
        id: t.rest_id,
        user: readUser(get(t, 'core', 'user_results', 'result')),
        // short links are random letters, and the names a reply starts with are not shown
        text: (note ?? (full ?? '').slice(from?.[0] || 0)).replace(/https:\/\/t\.co\/\w+/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
        hasText: typeof full === 'string',
        replyTo: get(t, 'reply_to_results', 'rest_id') ?? get(t, 'legacy', 'in_reply_to_status_id_str'),
        root: get(t, 'legacy', 'conversation_id_str'),
        ai: get(t, 'content_disclosure', 'ai_generated_disclosure', 'has_ai_generated_media') === true,
        paid: get(t, 'content_disclosure', 'advertising_disclosure', 'is_paid_promotion') === true,
        repost: !!reposted,
        original: reposted ? get(reposted, 'result') : null,
      };
    }

    // ── old layout: capture graphql over xhr ─────────────────────────────────
    /** post id → readPost() */
    const captured = new Bounded(3000);
    /** post id → handles that reposted it */
    const reposters = new Bounded(1000);

    function walk(o) {
      if (!o || typeof o !== 'object') return;
      if (o.__typename === 'Tweet' && o.rest_id) {
        const post = readPost(o);
        const by = post.user?.handle?.toLowerCase();
        const id = post.original && (post.original.tweet ?? post.original).rest_id;
        if (id && by) reposters.set(id, new Set(reposters.get(id)).add(by));
        post.original = null;
        captured.set(post.id, post);
      }
      for (const key in o) walk(o[key]);
    }

    let hooked = false;
    function hookXhr() {
      if (hooked) return;
      hooked = true;
      const open = page.XMLHttpRequest.prototype.open;
      const patched = function (method, url) {
        if (/\/graphql\/[^/]+\/\w+/.test(String(url))) {
          // registered before x's own handler, so the data is there when x draws the posts
          this.addEventListener('readystatechange', () => {
            if (this.readyState !== 4 || !active || !oldLayout()) return;
            try {
              walk(this.responseType === 'json' ? this.response : JSON.parse(this.responseText));
            } catch {}
          });
        }
        return open.apply(this, arguments);
      };
      page.XMLHttpRequest.prototype.open = typeof exportFunction === 'function' ? exportFunction(patched, page) : patched;
    }

    // ── rows and their posts ─────────────────────────────────────────────────
    /** the posts of a row; x-web nests quoted posts (and sometimes the post itself) in an outer article */
    const articlesOf = (row) => [...row.querySelectorAll('article')].filter((a) => !a.parentElement.closest('article'));

    /** the list entry (TimelineTweet) a post was drawn from, new layout: it knows ads and reposts */
    function entryOf(article, row) {
      for (let fiber = fiberOf(article), depth = 0; fiber && fiber.stateNode !== row && depth < 200; fiber = fiber.return, depth++) {
        const p = fiber.memoizedProps;
        for (const ref of [p?.timelineTweet?.__id, p?.item?.__id]) {
          let record = ref && records.get(ref);
          if (record?.__typename === 'TimelineTimelineItem') record = get(record, 'content');
          if (record?.__typename === 'TimelineTweet') return record;
        }
      }
      return null;
    }

    /** { id, post, by, ad }: the post an article shows, who reposted it, whether it's an ad; null when x's data is missing */
    function readArticle(article, row) {
      if (records) {
        const entry = entryOf(article, row);
        const own = entry && readPost(get(entry, 'tweet_results', 'result'));
        if (!own) return null;
        const promo = get(entry, 'promoted_metadata');
        // "earned" and preroll posts carry ad data but x doesn't show them as ads
        const ad = !!promo && String(promo.disclosure_type).toLowerCase() !== 'earned' && promo.remove_promoted_attribution_for_preroll !== true;
        return { id: own.id, post: own.repost ? readPost(own.original) : own, by: own.repost ? own.user : null, ad };
      }
      const time = [...article.querySelectorAll('a[href*="/status/"]')].find((a) => a.querySelector('time'));
      const post = captured.get(/\/status\/(\d+)/.exec(time?.getAttribute('href'))?.[1]);
      if (!post) return null;
      // the line above a repost links the reposter; pins and topics link nobody who reposted it
      const social = article.querySelector('[data-testid="socialContext"]');
      const handle = /^\/(\w+)$/.exec((social?.closest('a[href]') ?? social?.querySelector('a[href]'))?.getAttribute('href'))?.[1];
      const by = handle && reposters.get(post.id)?.has(handle.toLowerCase()) ? { handle, name: '' } : null;
      return { id: post.id, post, by, ad: !!article.closest('[data-testid="placementTracking"]') };
    }

    /** who to follow, discover more, premium offers: rows x puts in between, new layout. told apart by x's own row key */
    const isSuggestion = (row, articles) => /^(?:who-to-follow|tweetdetailrelatedtweets)-/.test(row.dataset.key || '')
      || (!articles.length && !!row.querySelector('a[href^="/i/premium"]'));

    // ── who and where ────────────────────────────────────────────────────────
    let viewer = null;
    function findViewer() {
      if (records) return readUser(get(records.get('client:root:viewer'), 'user_results', 'result'));
      const link = document.querySelector('[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href');
      const handle = /^\/(\w+)$/.exec(link)?.[1];
      return handle ? { handle } : null;
    }
    const same = (a, b) => !!a && !!b && ((!!a.id && a.id === b.id) || (!!a.handle && a.handle.toLowerCase() === b.handle?.toLowerCase()));

    const lookup = (id) => (id ? (records ? readPost(records.get(btoa(`Tweet:${id}`))) : captured.get(id)) ?? null : null);

    /** the ids a post replies to, nearest first, as far as they are loaded */
    function* ancestors(post) {
      for (let id = post?.replyTo, n = 0; id && n < 100; id = lookup(id)?.replyTo, n++) yield id;
    }

    /** the opened post and what must stay with it */
    let thread = null;
    /** posts drawn above the opened one on this page, so also those whose chain of replies has a gap */
    const above = new Set();
    function readThread() {
      const id = /^\/\w+\/status\/(\d+)/.exec(location.pathname)?.[1];
      if (!id) return null;
      const post = lookup(id);
      return { id, post, keep: new Set([id, post?.root, ...ancestors(post)]), root: lookup(post?.root)?.user };
    }

    // ── the verdict ──────────────────────────────────────────────────────────
    let rules = [];
    /** list post id (a repost has its own on the new layout) → the matching word or '' */
    const wordHits = new Bounded(2000);
    function wordIn({ id, post, by }) {
      if (!wordHits.has(id)) {
        const text = [post.text, post.user.name, `@${post.user.handle}`, by && by.name, by && `@${by.handle}`].filter(Boolean).join('\n');
        wordHits.set(id, rules.find(({ test }) => test.test(text))?.name ?? '');
      }
      return wordHits.get(id);
    }

    /** a reply below the opened post from a blue check who is neither followed nor the original poster */
    function isVerifiedReply(post) {
      if (!thread?.post || !thread.root || !post.user.blue || post.user.following !== false) return false;
      if (same(post.user, thread.root) || same(post.user, thread.post.user)) return false;
      for (const id of ancestors(post)) if (id === thread.id) return true;
      return false;
    }

    /** why a post is hidden, or null */
    function reasonFor(info, suggested) {
      const { post, by, ad } = info || {};
      if (!post?.user?.handle || same(post.user, viewer) || same(by, viewer)) return null;
      if (thread && (thread.keep.has(post.id) || above.has(post.id))) return null;
      if (settings.ads && ad) return 'ad';
      if (settings.suggested && suggested) return 'suggestion';
      if (settings.reposts && by && !/^\/\w+\/reposts\/?$/.test(location.pathname)) return 'repost';
      if (settings.verified && isVerifiedReply(post)) return 'reply from a blue check';
      if (settings.labels && records && post.ai) return 'ai-generated';
      if (settings.labels && records && post.paid) return 'paid partnership';
      const word = settings.words && rules.length && wordIn(info);
      return word ? `word ${word}` : null;
    }

    // ── hiding ───────────────────────────────────────────────────────────────
    const MARK = 'data-xt-filter';
    const STOP = 'data-navigation-stop';
    /** posts and rows the viewer asked to see */
    const shown = new Bounded(1000);
    /** row → how many rows above it are hidden without a visible one in between */
    const runs = new Bounded(2000);
    // x loads more posts while the list is short. when nearly everything is hidden it would load without end, so after
    // this many hidden rows in a row the next ones take up a line each until the list is long enough
    const MAX_RUN = 20;

    function restore(el) {
      el.removeAttribute(MARK);
      el.querySelector(':scope > .xt-filter-line')?.remove();
      for (const stop of el.querySelectorAll('[data-xt-filter-stop]')) {
        stop.removeAttribute('data-xt-filter-stop');
        stop.setAttribute(STOP, '');
      }
    }

    function hide(el, look, reason, keys) {
      if (el.getAttribute(MARK) !== look) el.setAttribute(MARK, look);
      for (const stop of el.querySelectorAll(`[${STOP}]`)) {
        stop.removeAttribute(STOP);
        stop.setAttribute('data-xt-filter-stop', '');
      }
      let line = el.querySelector(':scope > .xt-filter-line');
      if (look !== 'line') return line?.remove();
      if (!line) {
        line = h('div', { className: 'xt-filter-line' }, h('span'), h('button', { type: 'button', textContent: 'show' }));
        // a click must not reach the post's own handler, which would open it
        line.addEventListener('click', (e) => e.stopPropagation());
        el.append(line);
      }
      const text = `hidden: ${reason} · `;
      if (line.firstChild.textContent !== text) line.firstChild.textContent = text;
      line.lastChild.onclick = () => {
        for (const key of keys) shown.set(key, true);
        restore(el);
        el.querySelector(`[${STOP}]`)?.focus({ preventScroll: true });
      };
    }

    const place = (row) => (row.dataset.index ? Number(row.dataset.index) : Number(/translateY\(([\d.]+)px/.exec(row.style.transform)?.[1] ?? NaN));
    const rowKeys = new WeakMap();
    function runAbove(row) {
      const at = place(row);
      let nearest = null;
      let best = -Infinity;
      for (const other of row.parentElement.children) {
        const y = place(other);
        if (other !== row && y < at && y > best && rowKeys.has(other)) [nearest, best] = [other, y];
      }
      return nearest ? runs.get(rowKeys.get(nearest)) ?? 0 : null;
    }

    /** the largest element in the row that holds this post and no other */
    function unitOf(article, articles, row) {
      let el = article;
      while (el.parentElement !== row && !articles.some((a) => a !== article && el.parentElement.contains(a))) el = el.parentElement;
      return el;
    }

    function judge(row, articles, infos) {
      const suggested = !oldLayout() && isSuggestion(row, articles);
      const marks = new Map();
      const hits = infos.map((info) => {
        const reason = reasonFor(info, suggested);
        return reason && !shown.has(info.id) ? reason : null;
      });
      const key = row.dataset.key || infos[0]?.id;
      const whole = articles.length ? hits.every(Boolean) : suggested && settings.suggested && !!viewer && !shown.has(key);
      if (key && (articles.length || whole)) {
        const run = whole ? (runAbove(row) ?? (runs.get(key) || 1) - 1) + 1 : 0;
        runs.set(key, run);
        rowKeys.set(row, key);
        if (whole) {
          const reason = articles.length ? [...new Set(hits)].join(', ') : 'suggestion';
          marks.set(row, [run > MAX_RUN ? 'line' : settings.look, reason, articles.length ? infos.map((i) => i.id) : [key]]);
        }
      }
      if (!whole) hits.forEach((reason, i) => reason && marks.set(unitOf(articles[i], articles, row), [settings.look, reason, [infos[i].id]]));
      for (const el of [row, ...row.querySelectorAll(`[${MARK}]`)]) if (el.hasAttribute(MARK) && !marks.has(el)) restore(el);
      for (const [el, args] of marks) hide(el, ...args);
    }

    // ── passes: only the rows the dom changed in ─────────────────────────────
    let active = false;
    let path = '';
    /** the row of the opened post */
    let opened = null;
    /** rows whose posts have no data yet, e.g. drawn by the server before x's code took over: looked at again for a while */
    const waiting = new Map();
    let timer = 0;

    function pass(rows) {
      // not at the start: the script runs before the page has a head
      if (active && settings.suggested && !sidebar.isConnected) document.head?.append(sidebar);
      if (!active || SKIP.test(location.pathname)) return;
      if (location.pathname !== path) {
        path = location.pathname;
        above.clear();
        opened = null;
        rows = document.querySelectorAll(ROW);
      }
      rows = [...rows].filter((row) => row.isConnected);
      if (!rows.length) return;
      try {
        if (!oldLayout()) readStore(rows);
        viewer = (records || oldLayout()) ? findViewer() ?? viewer : null;
        thread = readThread();
        let read = rows.map((row) => {
          const articles = articlesOf(row);
          return { row, articles, infos: viewer ? articles.map((a) => readArticle(a, row)) : [] };
        });
        for (const { row, articles, infos } of read) {
          if (viewer && infos.every(Boolean)) waiting.delete(row);
          else if (articles.length && !waiting.has(row)) waiting.set(row, 0);
        }
        if (waiting.size) timer ||= setTimeout(retry, 250);
        if (!viewer) return;
        if (thread) {
          const found = read.find(({ infos }) => infos.some((info) => info?.post?.id === thread.id))?.row;
          if (found && found !== opened) {
            opened = found;
            // rows drawn before the opened one may have been judged without it
            read = [...document.querySelectorAll(ROW)].map((row) => {
              const articles = articlesOf(row);
              return { row, articles, infos: articles.map((a) => readArticle(a, row)) };
            });
          }
          if (opened?.isConnected) {
            for (const { row, infos } of read) if (place(row) < place(opened)) for (const info of infos) if (info?.post) above.add(info.post.id);
          }
        }
        read.sort((a, b) => place(a.row) - place(b.row));
        for (const { row, articles, infos } of read) judge(row, articles, infos);
      } catch (err) {
        // x changed something: show everything rather than hide the wrong posts
        console.error(LOG, 'filter: stopped, reload x to try again', err);
        stop();
      }
    }

    function retry() {
      timer = 0;
      const rows = [];
      for (const [row, tries] of waiting) {
        if (row.isConnected && tries < 40) (waiting.set(row, tries + 1), rows.push(row));
        else waiting.delete(row);
      }
      pass(rows);
    }

    const observer = new MutationObserver((mutations) => {
      const rows = new Set();
      for (const { target, addedNodes } of mutations) {
        const row = target.nodeType === 1 && target.closest(ROW);
        if (row) rows.add(row);
        else for (const node of addedNodes) if (node.nodeType === 1) (node.matches(ROW) && rows.add(node), node.querySelectorAll(ROW).forEach((r) => rows.add(r)));
      }
      // right here and not in a frame of its own: before x's list measures the rows and before they are painted
      if (rows.size || location.pathname !== path) pass(rows);
    });

    /** x's side column, new layout: whole cards, by css alone */
    const sidebar = h('style', { textContent: `
      aside section:has([data-who-to-follow]), aside section:has(a[href^="/i/premium"]) { display: none !important; }` });

    function stop() {
      active = false;
      observer.disconnect();
      sidebar.remove();
      clearTimeout(timer);
      timer = 0;
      waiting.clear();
      for (const el of document.querySelectorAll(`[${MARK}]`)) restore(el);
    }

    function apply() {
      const parsed = parseWords(settings.list);
      rules = parsed.rules;
      wordHits.clear();
      runs.clear();
      if (!FILTERS.some((key) => settings[key])) return active && stop();
      if (!settings.suggested) sidebar.remove();
      if (!active) {
        active = true;
        if (!hooked && oldLayout()) toast('Reload x to filter the posts already loaded');
        hookXhr();
        observer.observe(document, { childList: true, subtree: true });
      }
      pass(document.querySelectorAll(ROW));
    }

    GM_addStyle(`
      [${MARK}] > :not(.xt-filter-line) { display: none !important; }
      li[${MARK}="gone"] { height: 1px; overflow: hidden; overflow-anchor: none; }
      .xt-filter-line { padding: 8px 16px; border-bottom: 1px solid var(--x-border-normal, rgba(127, 127, 127, .25)); color: var(--x-fg-secondary, rgb(113, 118, 123));
        font: 13px/20px var(--x-font-sans, TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif); overflow-wrap: anywhere; }
      .xt-filter-line button { all: unset; cursor: pointer; }
      .xt-filter-line button:hover, .xt-filter-line button:focus-visible { text-decoration: underline; }
    `);

    // ── self-check: is x's data still where the filters read it, new layout ───
    // a post may lack data, so one post that has it is enough. fields most posts don't have (ads, reposts, labels) can't
    // be checked: a renamed one looks like a post without it
    const POST = `:is(${ROW}) article:not(article article):has(a[href*="/status/"])`;
    const onHome = () => /^\/home\/?$/.test(location.pathname);
    /** the posts on the page as the filters read them; null in place of a post without data */
    function readPage() {
      const rows = [...document.querySelectorAll(ROW)];
      readStore(rows);
      return [...document.querySelectorAll(POST)].map((a) => {
        const post = records && readArticle(a, a.closest(ROW))?.post;
        return post?.user?.handle ? post : null;
      });
    }
    /** a spot's answer from the page's posts; an error in x's internals must not stop the other spots */
    const inData = (test, here = () => true) => () => {
      try {
        return here() ? test(readPage()) : null;
      } catch {
        return null;
      }
    };
    /** null with fewer than three posts to tell from */
    const some = (posts, has) => (posts.length < 3 ? null : posts.some(has));
    const dataSpots = () => [
      ['data of the posts not found', POST, () => inData((posts) => posts.some(Boolean))() ?? false],
      // logged-out visitors see post pages too, but no home feed
      ['your account not found in x\'s data', POST, inData((posts) => (posts.some(Boolean) ? !!findViewer()?.handle : null), onHome)],
      settings.words && ['text of the posts not found', POST, inData((posts) => some(posts.filter(Boolean), (post) => post.hasText))],
      settings.verified && ['blue checks or follows not found', POST, inData((posts) => {
        const me = findViewer();
        if (!me) return null;
        const others = posts.filter((post) => post && !same(post.user, me));
        return some(others, ({ user }) => user.hasBlue && typeof user.following === 'boolean');
      }, () => !onHome())],
    ].filter(Boolean);

    apply();
    // the word list saves with every key: wait until typing stops, or half a word hides posts
    let typing;
    let list = settings.list;
    return {
      refresh() {
        clearTimeout(typing);
        const wait = settings.list !== list ? 600 : 0;
        list = settings.list;
        typing = setTimeout(apply, wait);
      },
      spots: () => (active ? [['rows of the post list not found', 'article:has(a[href*="/status/"])',
        () => !!document.querySelector(`:is(${ROW}) article`)], ...(oldLayout() ? [] : dataSpots())] : []),
    };
  }
})());
