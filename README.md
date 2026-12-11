# xtweaks

[![license: mit](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

small tweaks for x (twitter) in one userscript, each with its own switch in one settings panel. works on the new x layout (x-web) and the old one.

| tweak | what it does | also as a single script |
|---|---|---|
| **embed links** | x's **copy link** copies `https://fixupx.com/user/status/123` instead of `https://x.com/user/status/123?s=46&t=…`, so the post shows up in discord, telegram and co. any domain (fixupx.com, fxtwitter.com, vxtwitter.com, custom), ctrl + c on a focused post, photo viewer links, optional copy button | [xembed](https://github.com/13c37/xembed) |

coming next: media downloads ([xsave](https://github.com/13c37/xsave)) and the original-size image viewer ([twOpenOriginalImage](https://github.com/13c37/twOpenOriginalImage)). want only one tweak? the single scripts stay maintained.

## install

1. install a userscript manager: [violentmonkey](https://violentmonkey.github.io/), [tampermonkey](https://www.tampermonkey.net/) or [scriptcat](https://docs.scriptcat.org/en/).
2. chrome / edge only: open `chrome://extensions` (or `edge://extensions`), open your manager's **details** and enable **allow user scripts** (on older versions: turn on **developer mode** instead). without this, manifest v3 browsers don't run userscripts.
3. install [`xtweaks.user.js`](https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js), then reload x.com.

updates arrive automatically through your userscript manager. if you use a single script (xembed, …) too, xtweaks leaves that tweak to it, so nothing runs twice; remove the single script to manage everything here.

## usage

settings: userscript manager menu on x.com → **settings**. every tweak has a switch at the top of its section; switching one on or off takes effect after reloading x. the panel follows x's light / dark theme, and opening it closes the settings panels of the single scripts (and vice versa). **save** applies right away, **reset to defaults** refills the form and still needs a save, and `esc` closes it.

### embed links

share → **copy embed link** on any post, then paste it into discord.

| setting | default | what it does |
|---|---|---|
| embed domain | fixupx.com | the domain links are copied with: fixupx.com, fxtwitter.com ([fxembed](https://github.com/FxEmbed/FxEmbed)), vxtwitter.com ([bettertwitfix](https://github.com/dylanpdx/BetterTwitFix)) or custom |
| custom domain | empty | used when embed domain is custom. a pasted url is cut down to its host; anything that isn't a host name falls back to fixupx.com |
| keep the photo number | on | from the photo viewer, link `/photo/n` so discord shows that photo |
| share menu: copy link | on | turns x's copy link into copy embed link |
| copy button next to share | off | one extra button in every post's action bar |
| ctrl + c on a focused post | on | copies the focused post's embed link when no text is selected |
| show a message after copying | on | the toast |

## troubleshooting

- **nothing happens**: the script isn't running. check that it is enabled for x.com in the manager and, on chrome / edge, that **allow user scripts** is on (install step 2).
- **a tweak does nothing, the others work**: it may be switched off in the settings, or the single script for it is installed too and does the work (see install). a tweak that fails logs an error and leaves the others running.
- **debug**: open devtools (`f12`) → console and filter for `[xtweaks]`.

## changelog

### 0.1.0

- first version: embed links (everything xembed 1.0.1 does), one settings panel with a switch per tweak

## credits

the tweaks come from the single scripts [xembed](https://github.com/13c37/xembed), [xsave](https://github.com/13c37/xsave) and [twOpenOriginalImage](https://github.com/13c37/twOpenOriginalImage) (a fork of [furyu](https://github.com/furyutei)'s original).

## license

[mit](LICENSE)
