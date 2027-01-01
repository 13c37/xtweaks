#!/usr/bin/env node
// plants one bug at a time in a copy of xtweaks.user.js and runs that module's suite on it: every bug must be caught.
// `node tests/faults.js [module [1/2]]` (1/2: every 2nd bug, starting with the 1st), after `node build.js`. exit 1: a bug got through, or the list no longer fits the code.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

// [what breaks, code as it stands once in xtweaks.user.js, code with the bug, the viewer suite's sections that check it]
const FAULTS = {
  embed: [
    ['new layout: ctrl + c on a quote copies the quoted post', 'const base = el.closest(QUOTE)?.parentElement || el;', 'const base = el;'],
    ['old layout: a quoted link is taken for the post', "=== article && !a.parentElement.closest(QUOTE));", '=== article);'],
    ['the photo number is lost', 'settings.photo && post.photo ?', 'false ?'],
    ['the photo number stays when switched off', 'settings.photo && post.photo ?', 'post.photo ?'],
    ['new layout: the share menu is not found', "if (isShare(trigger)) return trigger;", ''],
    ['old layout: the share menu is not found', 'if (!trigger && lastShare &&', 'if (false &&'],
    ['old layout: the repost menu counts as share', "&& !/retweet|caret/i.test(el.dataset.testid || '')", ''],
    ['x copies its own link too', "e.preventDefault();\n        e.stopImmediatePropagation();", 'e.preventDefault();'],
    ['the menu stays open after copying', 'copy(item.xtEmbedPost);\n          closeMenu(item);', 'copy(item.xtEmbedPost);'],
    ['enter in the menu does not copy', "if (e.type === 'click' || e.type === 'keydown') {", "if (e.type === 'click') {"],
    ['a link x copies itself stays an x link', 'writeText.call(clipboard, rewrite(text))', 'writeText.call(clipboard, text)'],
    ['the copy button stays on "copied"', "btn.xtTimer = setTimeout(() => setState(btn, 'idle'), 2000);", ''],
    ['the copy button sits before the download button', "matches('.xt-save-btn, .xsave-btn')) slot", "matches('.none')) slot"],
    ['new layout: no copy button on a post without replies', "else if (like.dataset.engagementAction) bars.add(like.parentElement);", ''],
    ['the photo viewer has no copy button', 'if (group && (!post || post.contains(group))) bars.add(group);', "if (group && post?.matches('article, [data-href]')) bars.add(group);"],
    ['the star stays on a player without a gif', "!settings.gif || !gifIn(btn.xtPlayer) || !isGifBadge(btn.previousElementSibling)", '!settings.gif || !isGifBadge(btn.previousElementSibling)'],
    ['the star stays without its badge', "!settings.gif || !gifIn(btn.xtPlayer) || !isGifBadge(btn.previousElementSibling)", '!settings.gif || !gifIn(btn.xtPlayer)'],
    ['ctrl + shift + c is taken from the browser', '!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;', '!(e.ctrlKey || e.metaKey) || e.altKey) return;'],
    ['ctrl + c in a text field copies the post', "el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)", 'false'],
    ['ctrl + c takes selected text from the user', "if (String(getSelection()) !== '') return;", ''],
    ['ctrl + c reaches through a menu', 'if (underLayer(el)) return;', ''],
    ['ctrl + c in any dialog copies the page', "isViewer(el.closest('[role=\"dialog\"]')) && parse(", 'parse('],
    ['old layout: ctrl + c on a focused post does nothing', "|| base.closest('article');", ';'],
    ['new layout: ctrl + c on a focused post does nothing', "base.querySelector(':scope > article') || base", 'base'],
    ['a preset domain that is gone stays', 'settings.domain = DEFAULTS.domain;', ';'],
    ['beside an open photo the copy button pushes the counts into the next icon', "toggleAttribute('data-xt-embed-tight', contentRect.width < TIGHT)", "toggleAttribute('data-xt-embed-tight', false)"],
    ['a wide row closes up too (copy button)', "toggleAttribute('data-xt-embed-tight', contentRect.width < TIGHT)", "toggleAttribute('data-xt-embed-tight', true)"],
    ['a row stays closed up without the copy button', "bar.removeAttribute('data-xt-embed-tight');", ''],
  ],
  save: [
    ['the smallest video is saved', '(b.bitrate || 0) - (a.bitrate || 0)', '(a.bitrate || 0) - (b.bitrate || 0)'],
    ['photos are not saved in original size', '?format=${ext}&name=orig`', '?format=${ext}&name=large`'],
    ['posts loaded with fetch are missed', 'res.then((r) => r.clone().text()).then(ingest, () => {});', ''],
    ['posts loaded with xhr are missed', "this.addEventListener('load', () => ingest(", "this.addEventListener('never', () => ingest("],
    ['xhr answers of type json are missed', "this.responseType === 'json' ? this.response : this.responseText", 'this.responseText'],
    ['posts in the first page load are missed', "script.src || !script.textContent.includes('Result.Ok')", 'true'],
    ['escapes in the first page load break it', String.raw`.replace(/\\x([\da-f]{2})/gi, '\\u00$1')`, ''],
    ["new layout: a post's media list is not read", 't.media_entities2 ?? t.legacy', 't.legacy'],
    ["old layout: a post's media list is not read", 't.legacy?.extended_entities?.media ?? []', '[]'],
    ['quoted media is saved when switched off', 'settings.quoted ? ids : [...ids].slice(0, 1)', 'ids'],
    ['quoted media is left out', 'if (q && !ids.has(q)) ids.set(q, \'\');', ''],
    ['media in post and quote is saved twice', 'if (seen.has(item.url)) return;', ''],
    ['a second click downloads twice', "if (btn.dataset.state === 'loading') return;", ''],
    ["a captured quote hides the post's own media", 'if (!media.has(id)) resolve(', 'if (!media.size) resolve('],
    ['a failed button stays failed', "setTimeout(() => btn.dataset.state === 'fail' && setState(btn, 'idle'), 3000);", ''],
    ['a recycled post keeps the state of the last one', "if (btn.dataset.tweet !== main) btn.dataset.state = 'idle';", ''],
    ['the label ignores data that arrives late', '// data can arrive after the posts are drawn: relabel every post without waiting for the next dom change\n        queueScan(true);', ''],
    ["a share row takes another post's media", 'if (n.querySelectorAll(SHARE_SELECTOR).length > 1) return null;', ''],
    ['a post around another post gets its button', "if (like.closest('article') !== article) continue;", ''],
    ['signs windows forbids stay in file names', "part.replace(/[:*?\"<>|\\x00-\\x1f]/g, '_').trim()", 'part.trim()'],
    ['a file name can leave the download folder', "part && part !== '.' && part !== '..'", 'part'],
    ['a gif that fails to convert is not saved', "console.warn(LOG, 'save: gif conversion failed, saving the mp4 instead', err);", 'throw err;'],
    ['large gifs keep their full frame rate', 'while (delay < 10 && (duration', 'while (false && (duration'],
    ['the frame rate setting is ignored', "settings.gifFps === 'auto' ? autoDelay", 'true ? autoDelay'],
    ['photos on the page are no last resort', 'if (!jobs.length) jobs = domPhotos(article);', ''],
    ['the button sits at the end of the bar', 'if (slot) slot.after(btn);\n          else bar.append(btn);', 'bar.append(btn);'],
    ['beside an open photo the download button pushes the counts into the next icon', "toggleAttribute('data-xt-save-tight', contentRect.width < TIGHT)", "toggleAttribute('data-xt-save-tight', false)"],
    ['a wide row closes up too (download button)', "toggleAttribute('data-xt-save-tight', contentRect.width < TIGHT)", "toggleAttribute('data-xt-save-tight', true)"],
    ['a row stays closed up without the download button', "bar.removeAttribute('data-xt-save-tight');", ''],
  ],
  viewer: [
    ['old layout: photos x has not drawn are missing', "if ( props && props.tweet && ( typeof props.tweet == 'object' ) ) {", 'if ( false ) {', 'old_post,old_later_photo,carousel'],
    ["old layout: a repost's photos are missing", 'return extract_photo_urls_from_tweet_object( tweet_data.retweeted_status_result.result, depth + 1 );', 'return [];', 'old_post'],
    ['new layout: photos x has not drawn are missing', 'if ( Array.isArray( media_list ) && media_list.some(', 'if ( false && media_list.some(', 'new_timeline,new_quotes,new_carousel,new_detection'],
    ['media tab: only the first photo opens', "record = source.get( btoa( 'Tweet:' + tweet_id ) ),", 'record = null,', 'new_unknown_layout'],
    ['new layout: every photo gets the link of the first one', 'if ( photo_links.length == 1 ) {\n              return photo_links[ 0 ];', 'if ( photo_links.length == 1 ) {\n              return ( article || node ).querySelector( NEW_X_PHOTO_LINK_SELECTOR );', 'new_timeline,new_quotes'],
    ["an edited post's link is not found", '(?:\\/history)?\\/?$/.exec( url ?', '\\/?$/.exec( url ?', 'new_post_page,new_detection,new_post_page_quote'],
    ["new layout: a quote's link is taken for the post's", "( link.closest( 'article' ) === tweet ) && ( ! link.closest( 'div[lang]' ) ) &&", "( ! link.closest( 'div[lang]' ) ) &&", 'new_quotes,new_post_page_quote'],
    ["new layout: a link in the text is taken for the post's", "&& ( ! link.closest( 'div[lang]' ) ) &&", '&&', 'new_post_page'],
    ['v opens a post above the screen', 'height = Math.min( rect.bottom, w.innerHeight ) - Math.max( rect.top, 0 );', 'height = rect.height;', 'new_key_on_screen'],
    ['v opens the post of which only a strip shows', 'if ( Math.min( rect.height, w.innerHeight ) / 2 <= height ) {', 'if ( true ) {', 'new_key_on_screen'],
    ['no download button on the image page', "link.style.marginRight = '6px';\n      link_container.appendChild( link );", '', 'image_page'],
    ['png photos do not open', "extension_list = [ 'jpg', 'png', 'gif', 'webp' ];", "extension_list = [ 'jpg' ];", 'old_post,carousel'],
    ['a jpg is copied as it is', "if ( blob.type == 'image/png' ) {", 'if ( true ) {', 'new_copy,old_copy'],
    ['c right after opening does not copy', 'if ( timeout_ms < Date.now() - started ) {', 'if ( true ) {', 'new_copy_early'],
    ['a failed download says nothing', "alert( 'Download failure:\\n' + img_urls.join( '\\n' ) );", '', 'new_failed_download'],
    ['the carousel opens on the wrong photo', "style.setProperty( '--' + SCRIPT_NAME + '-index', index );", "style.setProperty( '--' + SCRIPT_NAME + '-index', 0 );", 'carousel,new_carousel'],
    ['one swipe on a touchpad moves many photos', 'if ( in_gesture ) {', 'if ( false ) {', 'carousel'],
    ['a short drag moves to the next photo', '( ended.width * 0.2 < Math.abs( dx ) )', 'true', 'carousel'],
    ['a drag past the last photo starts over', 'if ( go && ! ended.at_end( dx ) ) {', 'if ( go ) {', 'carousel'],
    ['the carousel setting is ignored', '!! OPTIONS.VIEWER_CAROUSEL );', 'true );', 'old_post,new_timeline'],
    ['the page does not scroll after closing', 'html_style.overflowY = saved_html_overflowY;', '', 'old_post,new_timeline,carousel'],
    ['the button sits before the save and copy buttons', "matches( '.xt-save-btn, .xt-embed-btn, .xsave-btn, .xembed-btn' )", "matches( '.none' )", 'new_button_look,new_button_and_key,old_post'],
    ["the button ignores the size of x's own", "button.style.setProperty( '--' + SCRIPT_NAME + '-size', size + 'px' );", '', 'new_button_look'],
    ['ctrl + click opens the viewer', "( event.shiftKey && event.altKey ) || event.ctrlKey ) {\n                                  if ( is_new", "( event.shiftKey && event.altKey ) ) {\n                                  if ( is_new", 'new_timeline,old_post'],
    ['a place switched off still opens the viewer', 'return OPTIONS[ PLACE_OPTION_NAMES[ get_place( element ) ] ] !== false;', 'return true;', 'new_messages'],
    ['v opens the first post, not the focused one', 'target_tweet = top_article( active_element ) || top_article( active_element.querySelector( \'article\' ) );', '', 'new_button_and_key'],
    ['v opens the first post, not the opened one', "if ( ( ! get_button( target_tweet ) ) && tweet_id ) {", 'if ( false ) {', 'new_post_page'],
    ['v reaches through a dialog', 'if ( x_layer && ( !', 'if ( false && ( !', 'new_button_and_key,new_typing'],
    ['v opens the viewer while typing', 'active_element.isContentEditable || active_element.matches(', 'active_element.matches(', 'new_typing'],
    ["ctrl + v is taken from the browser", "is_valid( active_element ) ) || event.ctrlKey || event.metaKey || event.altKey ) {", "is_valid( active_element ) ) ) {", 'new_typing,new_button_and_key,old_post'],
    ["x's shortcuts run under the open viewer", '// オーバーレイ表示中は、標準のショートカットキーを無効化\n                      break;\n                  }\n                  is_valid_key = false;', '}\n                  is_valid_key = false;', 'new_timeline'],
    ['a photo in a chat does not open', "( get_place( target ) == 'dm' ) && get_dm_post_photo( event )", 'false', 'new_messages'],
    ['a click on a menu over a chat photo opens it', 'if ( above.some( ( element ) => ! tile.contains( element ) ) ) {', 'if ( false ) {', 'new_messages'],
    ["a photo in a chat that belongs to no post opens another one's", 'if ( 1 < ids.size ) {\n                  return null;\n              }\n              if ( ids.size == 1 ) {', 'if ( 0 < ids.size ) {', 'new_messages'],
    ['the wrong photo of a chat opens', "img_urls.findIndex( ( url ) => url.includes( '/media/' + media_key ) ) : -1;", '0 : 0;', 'new_messages'],
  ],
  drag: [
    ['a click with a slightly moved mouse counts as a drag', 'DRAG_THRESHOLD = 6,', 'DRAG_THRESHOLD = 0,', 'new_carousel_input'],
    ['a drag needs a long way to start', 'DRAG_THRESHOLD = 6,', 'DRAG_THRESHOLD = 60,', 'new_carousel_drag'],
    ['the carousel moves against the mouse', 'scroller.scrollLeft = start_scroll - dx;', 'scroller.scrollLeft = start_scroll + dx;', 'new_carousel_drag'],
    ['the end of a drag opens the photo', "w.addEventListener( 'click', swallow_click, { capture : true, once : true } );", '', 'new_carousel_drag'],
    ['the click after a drag is lost', "setTimeout( () => w.removeEventListener( 'click', swallow_click, true ), 0 );", '', 'new_carousel_input'],
    ["the browser drags the photo's link", 'event.preventDefault(); // no native link/image drag, no text selection', '', 'new_carousel_drag'],
    ['the right mouse button drags', "standalone_runs() || ( event.button != 0 ) ||", 'standalone_runs() ||', 'new_carousel_input'],
    ['ctrl + mouse drags', "( event.button != 0 ) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ) {\n                  if ( stopped )", "( event.button != 0 ) ) {\n                  if ( stopped )", 'new_carousel_input'],
    ['the grabbing cursor stays', "d.documentElement.classList.remove( 'xt-drag-active' );", '', 'drag_switches'],
    ['smooth scrolling lags behind the mouse', "scroller.style.scrollBehavior = 'auto';\n                  d.", 'd.', 'new_carousel_drag,new_carousel_drag_snap,new_carousel_x_layout'],
    ["x's snap pulls while dragging", "scroller.style.scrollSnapType = 'none';\n                  scroller.style.scrollBehavior = 'auto';\n                  d.", "scroller.style.scrollBehavior = 'auto';\n                  d.", 'new_carousel_drag_snap,new_carousel_x_layout'],
    ["x's snap stays off", "scroller.style.scrollSnapType = '';", '', 'new_carousel_drag_snap,new_carousel_glide,new_carousel_x_layout'],
    ['a fling lands on the far photo', '( Math.abs( position - landing ) < Math.abs( best - landing ) ) ? position : best', '( Math.abs( position - landing ) < Math.abs( best - landing ) ) ? best : position', 'new_carousel_drag_snap,new_carousel_x_layout'],
    ['a rest before letting go still flings', '( event.timeStamp - last[ 0 ] <= VELOCITY_WINDOW )', 'true', 'new_carousel_glide,new_carousel_drag'],
    ['no glide after a fling', 'glide_without_snap( scroller, velocity );\n                  }', 'release_scroller( scroller );\n                  }', 'new_carousel_glide,new_carousel_drag'],
    ['a second flick loses the speed of the first', 'velocity += grabbed.velocity;', '', 'new_carousel_input'],
    ['a click does not stop a glide where it is', 'if ( grabbed ) {\n                  begin_drag();\n              }', '', 'new_carousel_drag'],
    ['the wheel does not stop a glide', "d.addEventListener( 'wheel', () => {\n              stop_glide( true );", "d.addEventListener( 'wheel', () => {", 'new_carousel_input'],
    ['glides although the system asks for less motion', "if ( velocity && ( ! w.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) ) {", 'if ( velocity ) {', 'new_carousel_input'],
    ['eases although the system asks for less motion', "( Math.abs( distance ) < 0.5 ) || w.matchMedia( '(prefers-reduced-motion: reduce)' ).matches )", '( Math.abs( distance ) < 0.5 ) )', 'new_carousel_input'],
    ['drags twice next to the single script', "querySelector( '#twOpenOriginalImage_touched:not([data-xtweaks])' )", "querySelector( '#none' )", 'drag_standalone'],
    ['stays off next to the viewer of xtweaks', "return !! document.querySelector( '#twOpenOriginalImage_touched:not([data-xtweaks])' )", "return !! document.querySelector( '#twOpenOriginalImage_touched' )", 'drag_switches,new_carousel_drag'],
    ['switched off in an older version, on after the update', "startsOff: () => GM_getValue('viewer', {}).CAROUSEL_DRAG === false,", '', 'drag_migration'],
  ],
  panel: [
    ['the search finds words in the middle of others', "const words = searchable(search.value).split(' ').filter(Boolean).map((word) => ` ${word}`);", "const words = searchable(search.value).split(' ').filter(Boolean);"],
    ["x's old words find nothing", 'return text + searchable(same.flat().join(\' \'));', 'return text;'],
    ['a found tweak stays closed', 'open(entry, words.length > 0 && rows);', 'open(entry, false);'],
    ['headings stay without their settings', "el.tagName === 'H3' || el.hidden", 'el.hidden'],
    ['esc closes the panel over a search', 'if (!search?.value) return close();', 'return close();'],
    ['typing in a text field jumps to the search', "!at.matches?.('input:not([type=\"checkbox\"]), select')", 'at !== search'],
    ['settings without effect stay in sight', "el.classList.toggle('xt-idle', input.disabled);", ''],
    ['a tweak switched off keeps its settings usable', 'if (!on.checked) for (const input of Object.values(fields)) input.disabled = true;', ''],
    ['no reload offered for a switched tweak', '(switched(mod) || readOnce(mod) !== atStart[mod.id].read)', '(readOnce(mod) !== atStart[mod.id].read)'],
    ['no reload offered for a setting read at the start', '(switched(mod) || readOnce(mod) !== atStart[mod.id].read)', 'switched(mod)'],
    ['closing asks for a reload that changes nothing', 'due(mod) && state(mod) !== atOpen[mod.id]', 'state(mod) !== atOpen[mod.id]'],
    ['a tweak the standalone script does looks like ours', 'if (other) {', 'if (false) {'],
    ['the post button loses its click actions', '.disabled = !click && !button;', '.disabled = !click;'],
    ['the filter does not say what it hides', '(isOn(mod) && mod.summary?.(store[mod.id])) || mod.hint', 'mod.hint'],
  ],
  volume: [
    ['ctrl + wheel is taken from the browser', '!e.deltaY || e.ctrlKey || e.shiftKey', '!e.deltaY || e.shiftKey'],
    ['shift + wheel is taken from the browser', '!e.deltaY || e.ctrlKey || e.shiftKey', '!e.deltaY || e.ctrlKey'],
    ['a firefox notch counts three times', 'e.deltaY / 3 * NOTCH', 'e.deltaY * NOTCH'],
    ['the end of a drag is not noted', 'if (dragging) touched = performance.now();', ''],
    ['the volume is not saved', "localStorage.setItem('x-video:volume', String(volume))", 'void 0'],
    ['wheel down unmutes', 'if (!up) return;', ''],
    ['the touchpad rest survives a change of direction', 'if (Math.sign(px) !== Math.sign(rest)) rest = 0;', ''],
    ['a disabled slider moves', '!slider || slider.disabled', '!slider'],
    ['all keys in one tick', 'if (i) await Promise.resolve();', ''],
    ['sound while scrolling ignores its switch', 'if (!settings.sound) {', 'if (false) {'],
    ['sound before the first click', 'if (!(navigator.userActivation ? navigator.userActivation.hasBeenActive : active)) return;', ''],
    ['two videos with sound', 'if (video !== best) mute(video, true);', ';'],
    ['a video muted by hand gets sound again', 'if (byHand.has(idOf(video))) continue;', ''],
    ['the volume goes past 100 %', 'Math.min(100, Math.max(0, now', 'Math.min(1000, Math.max(0, now'],
  ],
  filter: [
    ['own posts are hidden', 'same(post.user, viewer) || same(by, viewer)', 'same(by, viewer)'],
    ['own reposts are hidden', 'same(post.user, viewer) || same(by, viewer)', 'same(post.user, viewer)'],
    ['followed blue checks are hidden', '|| post.user.following !== false) return false', ') return false'],
    ['businesses count as blue checks', "&& !(get(user, 'verification', 'verified_type') ?? get(user, 'legacy', 'verified_type'))", ''],
    ['earned posts count as ads', "String(promo.disclosure_type).toLowerCase() !== 'earned'", 'true'],
    ['reposts are hidden on the reposts tab', '&& !/^\\/\\w+\\/reposts\\/?$/.test(location.pathname)', ''],
    ['the likes page is filtered', '|^\\/\\w+\\/likes\\/?$/;', '/;'],
    ['posts above the opened one are hidden', '|| above.has(post.id)', ''],
    ['loading never ends when everything is hidden', 'const MAX_RUN = 20;', 'const MAX_RUN = 1e9;'],
    ['a regex keeps its g flag', "flags.replace(/[gy]/g, '')", 'flags'],
    ['j / k skip a post that is shown again', "stop.setAttribute(STOP, '');", ''],
    ['an error does not stop the filter', "'filter: stopped, reload x to try again', err);", "'filter: stopped, reload x to try again', err); return;"],
    ['&lt; is not decoded', ".replace(/&lt;/g, '<')", ''],
  ],
  // the self-check, in the core and in the filter
  spots: [
    ['posts without data are not noticed', 'inData((posts) => posts.some(Boolean))', 'inData(() => true)'],
    ['one post without data is a false alarm', 'inData((posts) => posts.some(Boolean))', 'inData((posts) => posts.every(Boolean))'],
    ['a missing account is not noticed', '!!findViewer()?.handle : null', 'true : null'],
    ['logged-out post pages are a false alarm', ": null), onHome)]", ': null))]'],
    ['a long post hides that the text is gone', "hasText: typeof full === 'string'", "hasText: typeof (note ?? full) === 'string'"],
    ['own posts are a false alarm about follows', 'post && !same(post.user, me)', 'post'],
    ['blue checks are looked for where the filter does nothing', '}, () => !onHome())]', '})]'],
    ['an error in x\'s data is not noticed', 'posts.some(Boolean))() ?? false', 'posts.some(Boolean))()'],
    ['an error in x\'s data gives a line per check', 'return here() ? test(readPage()) : null;\n        } catch {\n          return null;', 'return here() ? test(readPage()) : null;\n        } catch {\n          return false;'],
  ],
};

/** modules whose checks are in another module's suite */
const SUITES = { drag: 'viewer' };

const ROOT = path.dirname(__dirname);
const only = process.argv[2];
if (only && !FAULTS[only]) {
  console.error(`no planted bugs for "${only}", only for: ${Object.keys(FAULTS).join(', ')}`);
  process.exit(1);
}
const [part, parts] = (process.argv[3] || '1/1').split('/').map(Number);
if (!(part >= 1 && part <= parts)) {
  console.error(`no part "${process.argv[3]}", use 1/2 and 2/2`);
  process.exit(1);
}
const source = fs.readFileSync(path.join(ROOT, 'xtweaks.user.js'), 'utf8').replace(/\r\n/g, '\n');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtweaks-faults-'));

/** runs a module's suite on a script, or only the named sections of it; stops at the first failed check when `quick` */
const suite = (module, script, sections, quick) => new Promise((resolve) => {
  const child = spawn('python', [path.join(ROOT, 'tests', SUITES[module] || module, 'suite.py'), script, ...(sections ? ['--only', sections] : [])], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  let out = '';
  let err = '';
  const failed = () => /^FAIL .*(?=\r?\n)/m.exec(out)?.[0];
  const timer = setTimeout(() => child.kill(), 5 * 60_000);
  child.stdout.setEncoding('utf8').on('data', (text) => {
    out += text;
    if (quick && failed()) child.kill();
  });
  child.stderr.setEncoding('utf8').on('data', (text) => (err += text));
  child.on('error', (e) => (err += e.message));
  child.on('close', (code) => (clearTimeout(timer), resolve({ code, failed: failed(), err: err.trim().split('\n').pop() })));
});

async function main() {
  const modules = only ? [only] : Object.keys(FAULTS);
  const planted = Object.fromEntries(modules.map((module) => [module, FAULTS[module].filter((_, i) => i % parts === part - 1)]));
  const problems = [];
  const report = (ok, text) => {
    if (!ok) problems.push(text);
    console.log(`${ok ? 'CAUGHT' : 'PROBLEM'} ${text}`);
  };

  // a suite that fails without a planted bug would "catch" everything
  for (const module of modules) {
    const sections = [...new Set(planted[module].flatMap(([, , , names]) => names?.split(',') ?? []))].join(',');
    const { code, failed, err } = await suite(module, path.join(ROOT, 'xtweaks.user.js'), sections);
    if (code === 0) continue;
    console.error(`the ${module} suite fails without a planted bug: ${failed || err}`);
    process.exit(1);
  }

  const jobs = modules.flatMap((module) => planted[module].map((fault, i) => ({ module, fault, file: path.join(dir, `${module}-${i}.user.js`) })));
  const work = async () => {
    for (let job; (job = jobs.shift());) {
      const { module, fault: [name, find, put, sections], file } = job;
      const label = `${module}: ${name}`;
      const found = source.split(find).length - 1;
      if (found !== 1) {
        report(false, `${label}: its code is in the script ${found} times, not once: update tests/faults.js`);
        continue;
      }
      fs.writeFileSync(file, source.replace(find, () => put));
      if (spawnSync(process.execPath, ['--check', file]).status !== 0) {
        report(false, `${label}: the planted bug is no valid javascript`);
        continue;
      }
      const { code, failed, err } = await suite(module, file, sections, true);
      // a crash or a timeout is no catch: only a failed check is
      report(!!failed, failed ? `${label}  <-  ${failed}` : `${label}: ${code === 0 ? 'got through, no check fails' : `the suite broke off: ${err}`}`);
    }
  };
  const total = jobs.length;
  await Promise.all(Array.from({ length: 3 }, work));
  console.log(`\n${total - problems.length}/${total} planted bugs caught${problems.map((p) => `\n  ${p}`).join('')}`);
  process.exitCode = problems.length ? 1 : 0;
}

main().finally(() => fs.rmSync(dir, { recursive: true, force: true }));
