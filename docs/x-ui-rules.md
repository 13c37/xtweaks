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

buttons added to a post's action row go right after share, in this order: download (xsave), copy embed link (xembed), open image (twOpenOriginalImage). download stays next to share: the two look and belong together. each copies share's size, hit area and colour from the live page, so the row looks like x's own, whichever scripts are installed.

x-web gives the cells of a row equal shares of what is left. in a narrow row (under 470 px, like the 334 px beside an open photo) an added button would push the counts into the next icon, so there the script that adds one makes the cells as wide as their content and moves the icons closer. a wide row keeps x's own spacing, and a row that loses its added button is x's own again.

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

## 10. one settings entry in x's more menu for all scripts

every script's settings open from one **scripts** entry in x's more menu, right above settings and privacy. the userscript manager's menu command stays as a fallback.

- x builds the menu on every open, outside the nav. the entry goes in front of x's own settings row (`[role="menu"] a[role="menuitem"][href="/settings"]`, the same on both layouts), never by position: x keeps hidden rows for other accounts and screen sizes in the dom.
- it is a copy of that row, so size, colour and hover stay x's, without its `href`, ids and test ids, marked `data-13c37-settings`, with x's `icon-code` and the label "Scripts". x-web wraps each row in a div of its own, the old layout doesn't.
- whichever script runs first adds it, once per open and again when x re-renders its rows; the others see the attribute in the menu and add none.
- a click closes x's menu with a synthetic `esc`, creates an empty `[data-13c37-menu]` and fires `13c37:settings-menu` on `document`. every script that runs appends one `button[role=menuitem]` with its icon (24 × 24, filled, 2-unit strokes like x's) and name that opens its own panel. one row: that panel opens at once; more: the rows show sorted in a list where x's menu was, with x's menu colours, border and radius; esc or a click elsewhere closes it.
- keyboard: x's arrow keys only know x's rows, so the entry handles the steps onto and off itself, enter and space. x hands the focus back to more when its menu is gone; it returns to the list or panel.
- mixed versions: scripts from before this move (xtweaks 0.3.19 and older) put their entry into the left nav when they find no `data-13c37-settings`. the new ones hide it by css (removing it would make the old script add it again) and show the old script's row without an icon.
- reference code: xtweaks `src/core.js` (`navSettings(name, icon, open)`), the same self-contained block in every script; checks: xtweaks `tests/nav`, the single scripts' `tests/nav_suite.py` (twOpenOriginalImage: section n of `tests/suite.py`).
