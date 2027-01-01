# decisions

## principles

what the decisions below have in common, as a guide for new ones. a specific decision below wins over a principle; a case no principle covers goes to the maintainer.

1. **build on x's own controls.** a feature sits at the x control it belongs to and copies x's look, and everything of x's keeps working as if the script weren't there. (proof: [x-ui-rules.md](x-ui-rules.md) 1, 3, 7 and 9; volume steps x's own slider)
2. **touch as little as possible; when in doubt, do nothing.** no extra requests, no changed data, no actions on the account. (proof: the filter hides in the dom only and shows a post when in doubt; country and account-age filters rejected)
3. **prefer the plain construction.** no dependency, extra code or rewrite for a rare case or for tidiness alone. (proof: no bundler; module switches need a reload; the viewer keeps its own names)
4. **nothing a user has set up may break.** tweaks don't take each other down; updates keep saved settings and don't push new behaviour on people. (proof: isolated modules; storage per module; every filter off by default)
5. **show the true state of the user's action at once.** "failed" only after a real attempt failed. (proof: [x-ui-rules.md](x-ui-rules.md) 4; failed downloads are named)

## decisions

- **one suite next to the single scripts.** xtweaks bundles the tweaks for people who want all of them; xembed, xsave and twOpenOriginalImage stay maintained on github and greasy fork for people who want just one. their listings get a short "also part of xtweaks" note, not a "moved" one.
- **plain concatenation, no bundler.** `build.js` glues `src/` together with node's standard library only. the output reads like a hand-written userscript, which greasy fork's review and users can follow; no dependencies to update.
- **one source for xtweaks, xsave and xembed** (2026-12-29). `build.js` also writes the two single scripts from core + one module, so a fix is made once; the built file goes to their repos by a normal pr. ci, releases and greasy fork stay as they were.
  - for their users nothing moves: same storage key (`settings`), class names, page flags and greasy fork listing. they gain the self-check.
  - twOpenOriginalImage stays on its own for now: its settings window (gm_config), storage and `@require` libraries differ from the viewer module's.
- **a module per tweak, a switch per module.** each module has its own row in one settings panel, with a switch beside its name. switching a module on or off takes effect after a reload: undoing a running module's listeners and clipboard hook would add code to every module for a rare action.
- **modules are isolated.** the core starts each module in its own `try`; a module that throws logs `[xtweaks] <id> failed to start` and the others keep running.
- **storage per module.** `GM_getValue('<id>')` holds a module's settings in the same shape as its single script; `GM_getValue('modules')` holds the switches (`{ <id>: false }`, missing = on).
- **css and dom names are prefixed** `xt-` (core) and `xt-<id>-` (modules), so they never collide with a single script running next to it.
- **never twice.** a module and its single script share the single script's page flag (`xembedLoaded`, …); whichever runs first does the work, and the panel says so when it is the single script. two copies of xtweaks: the second stays inactive (`xtweaksLoaded`).
- **settings panel: an overview that opens in place, with a search** (2027-01-01). compared: sidebar and detail (windows 11, macos, linear, betterttv, 7tv), one long list (control panel for twitter), tabs, a card grid with a dialog per plugin (vencord), a list of rows that open.
  - six tweaks with up to 15 settings each fit on one screen as rows. a sidebar takes a third of a 560 px window for six words and doesn't fit a phone; one long list hides what there is; a dialog on a dialog is a level too many.
  - people change one tweak at a time, which is the case where collapsed sections work (nn/g). their weak spot, hidden settings, is what the search is for.
  - its own quiet look in one colour instead of x's blue: it is this script's window, not x's. this replaces "looks like x's dialogs" for the panel only; buttons inside x's page still copy x.
  - renaming a tweak or a setting never renames its key.
- **same settings event.** the panel announces itself on `13c37:settings-open`, like the single scripts, so all panels close each other.
- **port order: embed, save, viewer.** smallest and most isolated first; the viewer (twOpenOriginalImage, ~6500 lines with `@require` libraries and `GM_xmlhttpRequest`) last.
- **tests per module.** each module keeps its single script's suite and fixtures in `tests/<module>/`, run against the built `xtweaks.user.js`; the fixtures differ per script, and merging them would mean rewriting checks that already pass.
- **credits stay.** the viewer is furyu's twOpenOriginalImage at its core; the readme credits it.
- **viewer settings in the shared panel, no gm_config.** the viewer's settings keep the single script's keys and defaults; `OPERATION` became the module switch, and the gm_config window's own theme and translucency settings went with it. no `@require` for gm_config, one panel for everything.
- **the viewer applies settings after a reload.** it reads its options once at start (like the single script, which reloaded the page itself after a change); the panel offers a reload when a module without `refresh` had its settings changed.
- **the viewer keeps its own names.** its dom, css and the `#twOpenOriginalImage_touched` guard stay as in twOpenOriginalImage instead of `xt-viewer-…`: only one of the two ever runs, and renaming would touch hundreds of lines and every check, and make fixes harder to copy between them.
- **xtweaks loads jszip and filesaver for everyone** (`@require`, cdnjs, pinned versions), and runs on `pbs.twimg.com/media/*` for the viewer's download button there; the other modules don't start on those pages.
- **dragging carousels is a module of its own** (0.5.0). it was a setting of the viewer, so it was gone for everyone who had the viewer switched off. in twOpenOriginalImage it stays a setting. the code is the same in both. an old `CAROUSEL_DRAG: false` in the viewer's settings becomes `drag: false` in the switches the first time 0.5.0 runs (`startsOff()`); the old key stays in storage unused. when the standalone twOpenOriginalImage runs, dragging is left to it; our own viewer sets the same page flag, so it marks its flag with `data-xtweaks`. no spot for the self-check: few posts have a carousel, too few on a page to tell a change from a quiet feed.
- **volume step is a setting** (0.3.16). 1, 2, 3, 4, 5 or 10 % per notch, like streamtweaks. x's slider is fixed at 5 % (`step=0.05`; checked live 2026-12-20, it ignores values and step attributes set from outside), so 5 and 10 % keep stepping x's slider and 1–4 % set `video.volume`, kept by the module, written to `x-video:volume` and put back when x starts the next video with its own value; a change on x's controls in the last 1.5 s becomes the kept volume.
- **sound while scrolling sets `video.muted` itself** (0.6.0), off by default. x's mute button is only there while the pointer is over the video; x keeps the value and its button follows (checked live 2026-12-30, new layout). the playing video closest to the middle of the screen has sound, one the user unmuted by hand goes first. a video muted by hand is remembered by its poster, because x can build the element anew; until the page is reloaded.
- **settings open from x's more menu** (0.3.20; 0.3.18 to 0.3.19 had the entry in the left nav, above more). settings are opened rarely, so they sit next to x's own settings and not among the pages. one **scripts** entry for all 13c37 x scripts instead of one per script, so the menu gets one row however many are installed; spec in [x-ui-rules.md](x-ui-rules.md), rule 10. the label follows x's own capitalised labels. the icon is x's own `icon-code`: a gear of ours would sit right above x's gear.
- **the filter hides in the dom only** (0.4.0). it reads data x already loaded and never edits responses, sends requests or acts on the account: x's automation rules put accounts at risk for that, and changed responses can break x's paging, threads and the save module. every filter is off by default, because updates reach everyone by themselves.
- **the filter shows a post when in doubt.** missing data, an unknown viewer or an error in x's internals never hides anything; one error switches the filter off until a reload.
- **filter data: relay store on the new layout, xhr on the old one.** the store (`Tweet`, `TimelineTweet`, reached through the row's react fiber) always has what is on screen, whether it came by fetch, from the server page or from a cache, so nothing is captured there. the old layout has no such store, so its graphql responses are read into a bounded map. save keeps its own capture: it also has to work without the filter, in xsave.
- **filter fields on the new layout** (checked live 2026-12-22): row key `data-key` = entry id (`who-to-follow-…`), `promoted_metadata.disclosure_type`, `legacy.retweeted_status_results`, `verification.{is_blue_verified,verified_type}`, `relationship_perspectives.following`, `content_disclosure.ai_generated_disclosure.has_ai_generated_media`, `content_disclosure.advertising_disclosure.is_paid_promotion`, viewer record `client:root:viewer`. ads were only seen in x's client code, not in the timeline.
- **hidden rows on the new layout** (checked live 2026-12-22): x's list measures a hidden row and closes the gap itself. `j` / `k` get stuck on a hidden post unless its `data-navigation-stop` is removed.
- **a run of hidden posts ends in lines.** x loads more while less than about 1.75 screens are left; with everything hidden it would load on and on. after 20 hidden rows in a row the next ones take up a line each.
- **the filter leaves suggestions and labels out on the old layout**: x serves the new layout to the test account, so neither could be checked there.
- **self-check: the script says when x moved something** (0.4.6). a module that no longer finds its spot does nothing and throws nothing, so it went unnoticed. `watchSpots()` in the core asks each running module for its spots every 5 seconds and writes one console line when a spot is missing three times in a row although at least three of its places are there. `start()` returns the spots, so they use the module's own selectors and a module that is off or idle has none.
  - only on the home feed and post pages: lists of notifications, media or bookmarks may have posts without photos, buttons or rows.
  - it stays quiet when in doubt: a missed change is better than a false alarm. so it doesn't see a change that hits only some posts, one that takes away the posts or photos themselves, or the share menu's own rows.
  - filter, new layout (0.5.2): it also looks for x's data behind the posts, with the filter's own reader. one readable post on the page is enough, so posts without data are no alarm. a missing account counts only on the home feed (logged-out visitors see post pages); text, and blue checks with follows, only when a filter that is on needs them.
  - not checked there: ads, reposts and labels. most posts don't have those fields, so a renamed one looks like a post without it. the old layout isn't either: posts loaded before a filter was switched on have no data until a reload.
  - volume has no spot: x only adds the slider while the pointer is over the mute button.
  - console only: no message on the page, no setting, nothing sent. in xsave and xembed too, since they are built from this core; not in twOpenOriginalImage.

## rejected

- **country or account-age filters**: they need an extra request per account.

- **moving the single scripts into xtweaks and retiring them**: their users would have to switch, and some want just one tweak.
- **importing settings from the single scripts**: userscript managers keep `GM_getValue` storage per script, so xtweaks can't read xembed's settings. the embed settings are few; users set them once.
- **a bundler (esbuild, rollup)**: a dependency and a build step that would hide the code greasy fork reviews.
- **switching modules on or off without a reload**: see above.
