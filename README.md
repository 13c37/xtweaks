# xtweaks

six tweaks for x (twitter) in one userscript. each has its own switch. works on the new x layout (x-web) and the old one.

[![greasy fork version](https://img.shields.io/greasyfork/v/610378?label=greasy%20fork)](https://greasyfork.org/en/scripts/610378-xtweaks)
[![greasy fork installs](https://img.shields.io/greasyfork/dt/610378?label=installs)](https://greasyfork.org/en/scripts/610378-xtweaks)
[![license: mit](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<picture>
  <source media="(prefers-reduced-motion: reduce) and (max-width: 560px)" srcset="docs/demo-phone-still.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo-still.webp">
  <source media="(max-width: 560px)" srcset="docs/demo-phone.webp">
  <img src="docs/demo.webp" width="800" alt="demo: drag a row of photos on x with the mouse, click one to open it big in the photo viewer and scroll to the next, save all 20 photos with one click, copy a link that embeds, and set the volume of a video with the mouse wheel">
</picture>

<img src="docs/settings.webp" align="right" width="300" alt="the xtweaks settings panel">

| key | in the photo viewer |
|---|---|
| <kbd>j</kbd> <kbd>k</kbd> | next, previous photo |
| <kbd>s</kbd> | size, e.g. fit to width |
| <kbd>d</kbd> <kbd>z</kbd> <kbd>c</kbd> | download, zip, copy as png |
| <kbd>b</kbd> | background |
| <kbd>esc</kbd> | close |

every tweak has a switch and its own settings: **scripts** in x's more menu, right above settings and privacy.

want only one tweak? the single scripts stay maintained.

<sub>demo artwork: [@hex_termina](https://x.com/hex_termina), video: [@eternalaira](https://x.com/eternalaira)</sub>

<br clear="both">

## the six tweaks

| tweak | what it does |
|---|---|
| **photo viewer** | click a photo: every photo of the post in original size, one below the other. <br>single script: [twOpenOriginalImage](https://github.com/13c37/twOpenOriginalImage) |
| **drag photo carousels** | drag a row of photos in a post with the mouse, like swiping on a phone. works with the photo viewer on or off. new layout. <br>also in [twOpenOriginalImage](https://github.com/13c37/twOpenOriginalImage) |
| **download button** | one click in the post or the media viewer: photos in original quality, videos in the highest bitrate, gifs as real `.gif` or the original `.mp4`. quoted posts included, file names by your own template. <br>single script: [xsave](https://github.com/13c37/xsave) |
| **embed links** | share, then **copy embed link**, or <kbd>ctrl</kbd> <kbd>c</kbd> on a focused post: copies a `vxtwitter.com` link, so the post shows up in discord, telegram and co. other domains: fixupx.com, o.fixupx.com or your own. a star on gifs copies just the gif. <br>single script: [xembed](https://github.com/13c37/xembed) |
| **wheel on volume** | scroll over a video's volume button or slider: louder or quieter, 1–5 or 10 % per step. anywhere else the wheel scrolls as usual. |
| **filter** | hides ads, suggestions, reposts, replies from blue-check accounts, ai-generated and paid posts, and posts with words you pick. every filter is off until you switch it on. |

## install

1. install a userscript manager: [violentmonkey](https://violentmonkey.github.io/), [tampermonkey](https://www.tampermonkey.net/) or [scriptcat](https://docs.scriptcat.org/en/).
2. chrome / edge only: open `chrome://extensions` (or `edge://extensions`), open your manager's **details** and enable **allow user scripts** (on older versions: turn on **developer mode** instead). without this, manifest v3 browsers don't run userscripts.
3. install the script from **[greasy fork](https://greasyfork.org/en/scripts/610378-xtweaks)** or from the [latest github release](https://github.com/13c37/xtweaks/releases/latest/download/xtweaks.user.js), published automatically for every version ([all releases](https://github.com/13c37/xtweaks/releases)), then reload x.com.

<details>
<summary>recommended violentmonkey settings (optional)</summary>

violentmonkey's dashboard → **settings**, then reload the page:

| turn on | what it does |
|---|---|
| **use browser download api** | large videos start downloading right away, and subfolders in file names work |
| **alternative `<page>` mode** | the script starts before the page's own scripts. uses a bit more memory |

</details>

updates arrive automatically through your userscript manager. if you use a single script (xembed, xsave, twOpenOriginalImage) too, only one of the two does the work, so nothing runs twice. if it is the single script, the settings panel says so; remove the single script to manage everything here.

## usage

settings: **scripts** in x's more menu, right above settings and privacy (or the userscript manager menu → **settings**). with more than one 13c37 script installed, **scripts** lists them and each opens its own panel. it opens with the six tweaks, each with its switch; a click on a tweak's name opens its settings. type to **search** all of them at once (`gif`, `retweets`, `ctrl`). a change that needs a reload brings up a **reload x to apply** button. the panel follows x's light / dark theme, and opening it closes the settings panels of the single scripts (and vice versa). changes save as you make them, **reset to defaults** asks once more before it resets, and `esc` clears the search, then closes the panel.

### embed links

share → **copy embed link** on any post, then paste it into discord. only the gif, without the post: click the star next to x's gif badge.

| setting | default | what it does |
|---|---|---|
| embed domain | vxtwitter.com | the domain links are copied with: vxtwitter.com ([vxtwitter](https://github.com/dylanpdx/BetterTwitFix)), fixupx.com, o.fixupx.com (old embed) ([fxembed](https://github.com/FxEmbed/FxEmbed)) or custom |
| custom domain | empty | used when embed domain is custom. a pasted url is cut down to its host; anything that isn't a host name falls back to vxtwitter.com |
| keep the photo number | on | from the photo viewer, link `/photo/n` so discord shows that photo |
| share menu: copy link | on | turns x's copy link into copy embed link |
| copy button next to share | off | one extra button in every post's action bar |
| star on gifs | on | a star next to x's gif badge that copies the bare gif (`gifconvert.vxtwitter.com/….avif`) instead of the post. always from vxtwitter, whatever the embed domain |
| ctrl + c on a focused post | on | copies the focused post's embed link when no text is selected |
| show a message after copying | on | the toast |

### download button

click the download button next to share: in the action bar of a post, when a video or photo is open full screen, or in the full-screen media feed.

| setting | default | what it does |
|---|---|---|
| file name | `{user}-{id}-{n}` | template without extension. tokens: `{user}` handle, `{id}` post id, `{n}` media number, `{date}` post date (`yyyy-mm-dd`, utc), `{type}` `photo` / `video` / `gif`, `{filename}` x's own file name of the media (the `IMAGE_ID` in `pbs.twimg.com/media/IMAGE_ID`). a `/` creates subfolders in your downloads folder, e.g. `x/{user}/{date}-{id}-{n}`. subfolders need `GM_download`; in violentmonkey turn on settings → **use browser download api**, in tampermonkey set settings → downloads → download mode to **browser api**. |
| include media of quoted posts | on | also downloads the media of a quoted post |
| save gifs as | `.gif` | `.gif` converts in the browser, `.mp4` saves x's original file (smaller, instant) |
| gif frame rate | auto | auto reads the clip's own frame rate from the mp4 (capped at 25 fps) and lowers it for long or large clips to keep files around 10–25 mb, never below 10 fps. 10 / 15 / 25 fps force a rate |

### photo viewer

click any photo in a post (or turn on *button that opens the viewer*):

| action | default |
|---|---|
| all images on one page | click |
| one image per page | <kbd>alt</kbd> + click |
| download selected image | <kbd>shift</kbd> + click |

in the viewer: <kbd>j</kbd> / <kbd>k</kbd> next / previous · <kbd>d</kbd> download · <kbd>z</kbd> zip · <kbd>c</kbd> copy · <kbd>s</kbd> size · <kbd>b</kbd> background · <kbd>esc</kbd> close. <kbd>v</kbd> opens the viewer for the post in view.

under *where clicks open it* you choose where a photo click opens the viewer: timeline, post pages, media tab and photo grids, direct messages. changed viewer settings apply after reloading x.

| setting | default | what it does |
|---|---|---|
| open photos with a click | on | off: x's own photo view; the post button and <kbd>v</kbd> still open the viewer |
| click / alt + click / shift + click | all on one page / one per page / download selected | what each click does: all images on one page, one image per page, download selected image, download all images, download as zip, do nothing (not for a plain click) |
| open in the same tab | on | off: opens a new tab |
| timeline photos in original size | off | sharper timeline photos, more data |
| one photo at a time | off | the viewer slides between photos instead of scrolling a long page |
| button that opens the viewer | off | an icon button in the action bar of posts with photos |
| button label | empty | text on that button; empty = icon only |
| download buttons | on | in the viewer and on `pbs.twimg.com/media/…` pages |
| only show them under the mouse | on | the download bar over each photo fades out until the mouse is over it |
| name single photos like those in a zip | on | `user-id-img1.jpg` like inside the zip |
| drop “-orig” from file names | off | |

### drag photo carousels

drag a row of photos in a post with the mouse: it follows the mouse, glides on after a flick and rests on a photo. a plain click still opens the photo, in the photo viewer or, with that switched off, in x's own view. new layout only. it has no settings beyond its switch.

### video sound

scroll over a video's volume button or slider.

| setting | default | what it does |
|---|---|---|
| volume step per scroll | 5% | 1, 2, 3, 4, 5 or 10% per wheel notch |
| sound while scrolling | off | plays the video on screen with sound, one at a time; starts after your first click or key on the page, a video you mute stays muted |
| even out loudness | off | makes loud videos quieter and quiet ones louder; starts after your first click or key on the page |

### hide posts

hides posts on your screen only: no requests, no blocking or muting, nothing changes on your account. all filters are off by default and work at once when switched on.

| setting | hides | new layout | old layout |
|---|---|---|---|
| ads | promoted posts | yes | yes |
| suggestions | who to follow, discover more and premium offers, in the timeline and the side column | yes | no |
| reposts | reposts by others, except on a profile's own reposts tab | yes | yes |
| replies from blue-check accounts | replies below an opened post, except from people you follow and the original poster. gold and grey checks stay | yes | yes |
| ai-generated and paid partnership | posts x labels as one of them | yes | no |
| posts with these words | posts with a word of your list in the text, name or handle | yes | yes |

- **never hidden**: the opened post, the posts it replies to, your own posts, and everything in notifications, messages, bookmarks, history and likes. when x's data for a post is missing, the post stays.
- **words**: separated by commas. a plain word matches whole words in any case (`cat` doesn't match `category`), `@name` matches a handle. `/regex/` works too and ignores case unless you add flags (`/Foo/u`). an invalid regex is ignored and named in the settings.
- **in place of a hidden post**: nothing, or one line with the reason and a **show** button. after 20 hidden posts in a row the next ones always take up a line, so x doesn't load more without end.
- **old layout**: posts that were loaded before you switched on the first filter need a reload. suggestions and labels are left out there because they couldn't be checked.

## troubleshooting

- **nothing happens**: the script isn't running. check that it is enabled for x.com in the manager and, on chrome / edge, that **allow user scripts** is on (install step 2).
- **a tweak does nothing, the others work**: it may be switched off in the settings, or the single script for it is installed too and does the work (see install). a tweak that fails logs an error and leaves the others running.
- **clicking a photo opens x's own view**: *clicking a photo opens the original* is off, or the photo viewer is switched off (the post button and <kbd>v</kbd> work either way when it's on).
- **download button shows fail right away**: the page data had neither the post nor a photo to fall back to (deleted, protected or age-restricted posts). reload the page and retry.
- **nothing downloads with tampermonkey**: settings → downloads (beta) → set download mode to **browser api** and make sure `jpg`, `png`, `webp`, `mp4` and `gif` are in the whitelist. the fetch fallback covers most other cases.
- **large videos show up late with violentmonkey**: turn on settings → **use browser download api**. by default the file only appears once it has loaded completely; with the option the download starts right away and shows its progress in the browser.
- **posts are missing**: a filter may hide them. set *show hidden posts as* to one line to see what is hidden and why.
- **debug**: open devtools (`f12`) → console and filter for `[xtweaks]`. a line ending in *x may have changed its page* names the tweak that needs a fix: please open an issue with it.

## changelog

### 0.8.0

- settings panel, new: all six tweaks on one screen, each opens its own settings. a search finds any setting as you type, by x's old words too
- settings panel: settings that do nothing with the one above them are out of the way, and a button reloads x when a change needs it
- settings panel: with xsave, xembed or twOpenOriginalImage installed too, it says which script does the work instead of showing switches without effect
- new names, same settings: *filter* is now **hide posts**, *wheel on volume* is **video sound**, and several viewer settings say more clearly what they do. everything you have set stays as it is

### 0.7.0

- volume: new setting *even out loudness*, off by default: loud videos get quieter and quiet ones louder. your volume still works as before.

### 0.6.0

- volume: new setting *sound while scrolling*, off by default: the video on screen plays with sound as you scroll, one at a time. a video you mute stays muted. browsers allow sound only after your first click or key on the page.

### 0.5.4

- viewer: `v` with no post selected opens the post on screen, not one that was scrolled out above it (twOpenOriginalImage 0.1.70)
- viewer: a photo opened on its own page (alt + click) has its download bar again, with `d` to download and `c` to copy

### 0.5.3

- download and embed links: in the row beside an open photo, the counts no longer run into the next icon when the download or copy button is there. rows in the feed look the same as before (xsave 1.8.13, xembed 1.0.19)

### 0.5.2

- filter: when x moves the post data the filter reads (new layout), the script now writes one line to the browser console instead of the filter just doing nothing. posts that simply have no data don't trigger it

### 0.5.1

- download: a post whose own media the script had missed no longer saves only the quoted post's media (xsave 1.8.11)
- scroll volume: dragging x's volume slider for longer than 1.5 seconds no longer jumps back to the old volume
- settings: keys pressed in the open panel no longer reach x's own shortcuts behind it (`?` opened x's shortcut list) (xsave 1.8.11, xembed 1.0.17)

### 0.5.0

- dragging photo carousels with the mouse is now a tweak of its own with its own switch, **drag photo carousels**, and works with the photo viewer switched off too. if you had switched it off in the viewer's settings, it stays off

### 0.4.7

- photo viewer: pressing `s` no longer shows another photo for a moment before the current one is back in place (twOpenOriginalImage 0.1.69)

### 0.4.6

- when x changes its page and a tweak can't find its place any more, the script now writes one line to the browser console (`f12`, filter for `[xtweaks]`) that names the tweak. nothing is sent anywhere

### 0.4.5

- embed: new star next to the gif badge copies the gif itself, not the post. pasted into discord it shows only the gif, ready for discord's own star. switch: **star on gifs** (xembed 1.0.16)

### 0.4.4

- photo viewer: a photo whose post can't be read from the page opens right away: the script no longer asks x's embed service first, which has refused every request since 18 dec 2026 (twOpenOriginalImage 0.1.68)

### 0.4.3

- save: posts the script did not catch while the page loaded are no longer looked up through x's embed service: it only answers x's own embeds since december 2026. they come from the data x already has on the page (xsave 1.8.10)
- save: in the media viewer and the full-screen feed, such posts were saved as `x-…` instead of with the poster's handle (xsave 1.8.10)

### 0.4.2

- fix: on the new layout, posts without any reply, repost or like had no open image button, `v` opened another post, and a click on a quoted photo left out the outer post.

### 0.4.1

- fix: on the new layout, posts without any reply, repost or like had no copy embed button.

### 0.4.0

- new: **filter** hides ads, suggestions, reposts, replies from blue-check accounts, ai-generated and paid posts, and posts with words you pick. every filter is off until you switch it on in the settings.

### 0.3.20

- settings open from **scripts** in x's more menu now, right above settings and privacy, instead of x's left nav. new icons, and the list of several scripts looks like x's own menus.
- until every 13c37 script is updated, older ones show in that list without an icon.

### 0.3.19

- settings: changes saved in another tab are no longer undone by the next change here.
- save: a file name of digits only (e.g. `2026`) works now; it broke the download before.
- viewer: photos that fail to download are named in a message now instead of missing silently.
- embed: the copy button keeps its place after the download button of [xsave](https://github.com/13c37/xsave) too.

### 0.3.18

- settings: a **scripts** entry in x's left nav, right above more, opens the settings. it looks and collapses like x's own entries; with several 13c37 scripts installed it lists them, one entry for all.

### 0.3.17

- volume: 1–4 % steps work on the old layout now (the script didn't find the video there), and 10 % moves two 5 % steps instead of one.

### 0.3.16

- volume: the step per scroll is a setting now: 1, 2, 3, 4, 5 or 10 %. x's own slider only moves in 5 % steps, so for 1–4 % the script keeps the volume itself and puts it back on the next video.
- shorter script description.

### 0.3.15

- shorter, lowercase script description.

### 0.3.14

- save: videos and gifs download again for posts the script did not catch while the page loaded: x's embed service now refuses lookups, so it reads the post from the data x already has on the page (xsave 1.8.2)

### 0.3.13

- lighter on long timelines: the save module now only looks at the posts x just changed instead of every post on the page each time, and save and embed size new buttons in one go, about 3x less script work while scrolling

### 0.3.12

- photo viewer: clicking a photo on a profile's media tab opens the viewer again instead of x's own: the photos of the post are read from the page, so it works even though x's embed service now refuses requests. if no photo list can be found, the clicked photo opens on its own.

### 0.3.11

- photo viewer: dragging a photo carousel with the mouse (new layout) no longer stutters when it comes to rest: it eases straight to the next photo in one motion, starting at the speed of the flick, instead of crawling a pixel at a time and then jumping back and forth for a frame.
- photo viewer: new setting "one photo at a time, slide sideways (carousel)", off by default: the viewer shows one photo per slide and slides between them with j/k, the arrow keys, the mouse wheel or a drag/swipe, instead of scrolling a long page. the photos next to the one on screen load first. with reduced motion it jumps instead of sliding.

### 0.3.10

- photo viewer: the optional post button sits right after share and the download / copy embed buttons, and takes share's size and colour, so it matches x in light, dim and dark.
- photo viewer: in direct messages, a click on something drawn over a shared post's photo (x's reaction picker, menus) goes to that control instead of opening the viewer.
- photo viewer: <kbd>v</kbd> does nothing while one of x's own dialogs or menus is open, so it no longer opens a post underneath (x's photo viewer still works).

### 0.3.9

- volume: new tweak *wheel on volume*: scroll over a video's volume button or slider to change the volume, like on youtube. it steps x's own slider, so the mute button and the volume x keeps for the next video stay in step.

### 0.3.8

- save: the download button follows x's share button: every share of a post with media gets one next to it, now also in the full-screen media feed (`/mediaviewer`), each saving the post on that screen.
- save: in posts the button sits right after share and copies share's look, so the row reads share, download, copy embed.

### 0.3.7

- embed: the copy embed button sits after the download button, so the row reads share, download, copy embed.
- embed: a share without a post behind it (a profile's share) keeps x's own copy link, and gets no button.
- embed: ctrl + c in any of x's media viewers copies the post from the address, not only on photo and video pages.
- embed: x-web posts without an inner article are found through their wrapper.
- embed: ctrl + c leaves x's own layers alone: a post under an open menu or dialog, or a dialog that isn't a media viewer (likes, report), keeps x's ctrl + c.

### 0.3.6

- save: the download button also shows in x's media viewer (a video or photo opened full screen), next to share, and saves that post's media.

### 0.3.5

- photo viewer: <kbd>c</kbd> shows `[c]copying…` in amber the moment you press it, so you can switch away while the photo is copied.
- photo viewer: pressing <kbd>c</kbd> right after opening the viewer no longer fails: it waits for the photo, and extra presses while a copy runs are ignored.

### 0.3.4

- photo viewer: a photo of a post shared in direct messages opens the viewer too.
- photo viewer: new settings under *where*: choose where a photo click opens the viewer (timeline, post pages, media tab and photo grids, direct messages). all on by default.
- photo viewer: after a drag or fling a photo carousel eases to the nearest photo; reduced motion skips the glide.
- viewer in sync with twOpenOriginalImage 0.1.56.

### 0.3.3

- settings panel, new layout shared by all 13c37 scripts: name (links to github) and version top left, close top right; reset to defaults bottom left, maintained by 13c37 bottom right
- changes save as you make them, no save button anymore; closing asks for a reload only when one is needed. reset asks once more before it resets
- solid header and footer, a bit wider (600px), taller rows, keyboard focus stays in the panel; on small screens it fills the screen and fields sit under their label

### 0.3.2

- embed links: vxtwitter.com is the new default, since fxembed's discord embeds are broken right now; new preset o.fixupx.com, fxtwitter.com is gone from the list, from xembed 1.0.4

### 0.3.1

- viewer: quick repeated flicks on a photo carousel no longer stutter, from twOpenOriginalImage 0.1.53

### 0.3.0

- download: the file name field shows a live example of the result, and buttons for each part add it where the cursor is, from xsave 1.6.0
- settings: the header says "by 13c37" with a link to the repo, and "reset to defaults" is red

### 0.2.0

- download: new file name token `{filename}`, x's own name of the photo, video or gif (e.g. `{user}_{id}-{filename}`), from xsave 1.5.0

### 0.1.1

- the settings panel follows x's theme while it is open (dark ↔ light), on both layouts

### 0.1.0

- first version: embed links (everything xembed 1.0.1 does), download button (everything xsave 1.4.2 does), photo viewer (everything twOpenOriginalImage 0.1.51 does), one settings panel with a switch per tweak

## credits

the tweaks come from the single scripts [xembed](https://github.com/13c37/xembed), [xsave](https://github.com/13c37/xsave) and [twOpenOriginalImage](https://github.com/13c37/twOpenOriginalImage).

- the photo viewer is **[furyu](https://github.com/furyutei)**'s twOpenOriginalImage (2016–), maintained by coxxs (0.1.17–0.1.22) and 13c37 (0.1.23+). donations to furyu: <https://memo.furyutei.com/about#send_donation>
- its new-layout detection follows ideas from [control panel for twitter](https://github.com/insin/control-panel-for-twitter) by jonny buchanan (mit).

## license

[mit](LICENSE). the photo viewer's original copyright © 2016 furyu; the libraries the userscript manager loads ([jszip](https://github.com/Stuk/jszip), mit or gplv3, and [filesaver.js](https://github.com/eligrey/FileSaver.js), mit) keep their own licences.
