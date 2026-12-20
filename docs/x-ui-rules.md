# x ui rules

how every 13c37 script for x.com (xtweaks, xembed, xsave, twOpenOriginalImage, xshadow) hooks into x's pages, so they behave as one set and keep working when x adds pages. a change here goes to every script in the same round; each script's CONTRIBUTING.md links here. the settings window has its own spec: [settings-panel.md](settings-panel.md).

## 1. hook onto x's own controls, not page addresses

a feature attaches to the x control it belongs to, wherever that control shows up: download next to share, the embed link in copy link, the viewer on a photo. no per-route special cases (`/photo/n`, `/video/n`, `/mediaviewer`, …): a new x page with the same control works without new code.

## 2. one way to find the post

every script resolves "which post is this" in the same order:

1. the closest post (`article`, or x-web's `[data-href]` wrapper),
2. a status link inside it,
3. for controls outside any post (media viewer, the `/mediaviewer` feed): the post whose media the control's screen shows, when the script knows it from captured data (xsave matches the media key in the img / poster url), so each slide of a feed gets its own post,
4. the status id in the url: `/<user>/status/<id>` with any suffix (`/photo/n`, `/video/n`, `/mediaviewer`, …).

## 3. one order for added buttons

buttons added to a post's action row go right after share, in this order: download (xsave), copy embed link (xembed), open image (twOpenOriginalImage). each copies share's size, hit area and colour from the live page, so the row looks like x's own, whichever scripts are installed.

## 4. feedback right away, "failed" only when it failed

- every action shows its state the moment it starts (`copying…`, the spinner), so the user can move on.
- data that isn't loaded yet is waited for, not reported as an error. "failed" means a real attempt failed.
- repeated presses while an action runs are ignored, not queued or failed.

## 5. only show it where it works

no media, no download button; no post, nothing. places without a post (profile share, empty states) stay untouched.

## 6. anything on every post is off by default

a setting that adds something to every post or profile starts off, unless it is the script's main feature. saved settings keep their value when a default changes.

## 7. added text looks like x's meta text

notes and labels use x's gray meta colour and font (`var(--x-font-sans, …)`), x's sizes and spacing; colour only for the state itself (a dot, an icon). no hard-coded look that clashes with light, dim or dark.

## 8. find x's elements by meaning

- select by `data-testid`, `data-engagement-action`, `role` and aria labels; never by tailwind or generated class names.
- support the old layout and x-web side by side.
- test fixtures copy x's real markup for both layouts; when x changes its markup, change the fixture first.

## 9. x's own layers work exactly as without the script

whatever x puts on top (reaction picker, its media viewer, menus, popovers, dialogs) behaves as if the script weren't there.

- a click belongs to what is visibly on top at that point. act on an element only when nothing outside it is stacked above it; never pick an element from `elementsFromPoint` that an x layer covers.
- capture-phase handlers that call `preventDefault` / `stopPropagation` check this first, and stay out while x's media viewer or a dialog is open over the element.
- test it: a fixture with an x layer over the script's target, where the click must reach x's layer and the script must not react.

## 10. one settings entry in x's nav for all scripts

every script's settings open from one **scripts** entry in x's left nav, right above x's more, like 7tv and frankerfacez on twitch. the userscript manager's menu command stays as a fallback.

- the entry is a copy of x's more button (`[data-testid="AppTabBar_More_Menu"]` on the old layout, the last `button[aria-haspopup="menu"]` of the nav with the home link on x-web) with a gear icon and the label "Scripts", marked `data-13c37-settings`. a copy looks and collapses like x's own entries without own css.
- whichever script runs first adds it, and puts it back when x re-renders its nav; the others see the attribute and add none.
- a click creates an empty `[data-13c37-menu]` and fires `13c37:settings-menu` on `document`. every script that runs appends one `button[role=menuitem]` with its name that opens its own panel. one row: that panel opens at once; more: the rows show sorted in a menu above the entry; esc, a click elsewhere or the entry again close it.
- reference code: xtweaks `src/core.js` (`navSettings`); checks: xtweaks `tests/nav`. the single scripts carry one self-contained copy, `navSettings(name, open)` with its own `.x13-menu` style, the same in each; checks: their `tests/nav_suite.py` (twOpenOriginalImage: section n of `tests/suite.py`).
