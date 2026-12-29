# state

## now

- core: module registry, per-module storage, one settings panel with a switch per module (autosave, per `docs/settings-panel.md`), theme, toast, `13c37:settings-open`, second-copy guard.
- self-check: one console line when a module's spot is missing on x's page, for the filter on the new layout also when x's post data is (`watchSpots()`, see [decisions.md](decisions.md)), checks in `tests/spots/`.
- modules: **embed** (port of xembed 1.0.17), **save** (port of xsave 1.8.11) and **viewer** (port of twOpenOriginalImage 0.1.69, settings in the shared panel), each with its checks in `tests/<module>/`; **drag** (dragging photo carousels, also from twOpenOriginalImage, on its own since 0.5.0); **volume** (native, no single script: the mouse wheel over a video's volume control steps x's slider); **filter** (native: hides ads, suggestions, reposts, verified replies, labelled posts and words).
- ci: build check, `node --check`, one playwright suite per module (in parallel), planted bugs for volume, filter and the self-check (`tests/faults.js`), actionlint. `canary.yml` checks the real x.com weekly. `release.yml` releases every new `@version` (0.1.0 first).
- released as 0.5.0, on [greasy fork](https://greasyfork.org/en/scripts/610378-xtweaks) with sync of the script and `GREASYFORK.md`.
- last recorded real-browser check by the maintainer: 0.3.x works (reported 2026-12-13); before that 0.1.1 on helium + violentmonkey, both layouts.
- 0.4.0 and later: not tested by the maintainer yet. the spots of the 0.4.6 self-check were counted on the real home feed and a post page (new layout, 2026-12-24), the self-check itself only ran on the fixtures. the 0.4.2 build was run inside the real page (new layout, 2026-12-22, with stand-ins for the userscript manager): copy embed and open image on posts with and without counts, the filters for reposts, blue-check replies and suggestions (who to follow), **show**. the save module of 0.4.3 was run the same way (2026-12-23) on posts the capture had missed: a video post, and the video of that post in the media viewer; xsave 1.8.10 also a photo there. the viewer of 0.4.4 and twOpenOriginalImage 0.1.68 too (2026-12-23): a media tab tile with x's page data (whole post) and without (the clicked photo, at once), xtweaks also the post button; no request to the embed service. the star on gifs of 0.4.5 and xembed 1.0.16 on the real new layout, logged out (2026-12-23): a post, a profile, a post with photo, video and gif. direct messages only by fixtures. not checked: those builds in a userscript manager, the old layout.
- the post data check of 0.5.2 was run in violentmonkey on helium on the real x (new layout, 2026-12-29; home feed and a post with replies, word and blue-check filters on): no false alarm. the line it writes when x moves the data only ran on the fixtures. not checked: the old layout.
- drag: the 0.5.0 build was run in violentmonkey on helium on the real home feed (new layout, 2026-12-28): viewer off with dragging on (a click opens x's own photo view), dragging off, both on.
- filter: checked live on the new layout (2026-12-22): reposts, words, ai labels, verified replies, the who-to-follow row. not seen live, only covered by fixtures: ads, discover more, premium offers, the side column cards, hiding a paid partnership post, and the whole old layout.

## next

1. optional: build the single scripts from core + one module (`build.js` gets one output per module), so their repos receive the built file instead of a hand-kept copy.
2. planted bugs for embed, save, viewer and drag too, if the ones for volume and filter prove useful.
3. ideas, not decided: keep the following tab on recent, copy a clean link or the post text, a default video quality, hide view counts.
