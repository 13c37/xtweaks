# contributing

userscript that bundles the author's x tweaks (xembed, xsave and twOpenOriginalImage) into one script with one settings panel; usage and changelog in [README.md](README.md), decisions in [docs/decisions.md](docs/decisions.md), what's done and what's next in [docs/state.md](docs/state.md).

## git and prs

- work on a branch, open a pr, squash-merge it once ci is green (title = pr title), then delete the branch.
- ci (`.github/workflows/tests.yml`) checks that `xtweaks.user.js` is what `src/` builds, runs `node --check` and every module's playwright suite on every pr, plants known bugs that the suites must catch, plus actionlint on the workflows.
- pin actions to a commit sha with the version as a comment (`uses: actions/checkout@<sha> # v7.0.1`).
- lasting decisions go into this file or `docs/` in the same pr that makes them.

## writing style: lowercase only

everything written in this repo is lowercase: commit messages, pr titles and bodies, issue and review comments, readmes and other docs, headings.
- this includes names and acronyms: x, twitter, github, discord, ci, pr.
- keep the original case only where changing it would break something: code, identifiers, file names and paths, commands, env vars, urls, ui strings the script shows (`Copy embed link`), and anything inside `backticks` or code blocks.
- commits: conventional commits, lowercase subject, e.g. `fix(embed): find copy link in the new share menu`. the scope is the module id or `core`.

## repo-specific rules

### build

- edit `src/`, never `xtweaks.user.js`: `node build.js` writes it by plain concatenation (header, then core, modules and start inside one function). no dependencies, no bundler.
- commit the built `xtweaks.user.js` with its sources: userscript managers install and update from the raw github url.
- which script gets which modules, and the order they start in, is the `SCRIPTS` map in `build.js`. their order in the settings panel is `PANEL_ORDER` in `src/core.js`.
- the single scripts xsave and xembed are built from here too: `node build.js xsave ../xsave/xsave.user.js` writes core + one module into that repo's checkout, `--check` at the end only compares. their userscript headers, `@version` included, are `src/singles/<script>.js`.
- `APP` (written by `build.js`) tells the core which script it runs in. a single script stores its settings under `settings`, has no module switch, and `build.js` renames `xt-` / `xt-<id>-` to the script's own prefix (`xsave-`, `xembed-`). never change that key or those names: users' settings and custom css depend on them.

### modules

- one tweak = one file `src/modules/<id>.js` that calls `defineModule({ id, name, hint, defaults, fields, load, clean, sync, helper, start })` (documented in `src/core.js`).
- `id` is the storage key (`GM_getValue(id)`) and the css prefix (`xt-<id>-…`): never rename it, users' settings live under it. exception: the viewer keeps twOpenOriginalImage's own dom and css names (see [docs/decisions.md](docs/decisions.md)).
- everything a module does happens inside `start(settings)`; nothing at load time. the core starts each module in its own `try`, so one broken module can't take the others down.
- a module returns `{ refresh }` when saved settings should apply without a reload; without it, the panel offers a reload after a change.
- a module also returns `spots` for what it must find on x's pages (`[message, place, found]`, see `watchSpots()` in `src/core.js`), so the console says when x changed it.
- the settings panel follows [docs/settings-panel.md](docs/settings-panel.md), the shared layout and behaviour for all 13c37 script panels (xtweaks, xembed, xsave, twOpenOriginalImage); change it there first, then in every script.
- how modules hook into x's pages (where buttons go, finding the post, feedback, defaults, selectors) follows [docs/x-ui-rules.md](docs/x-ui-rules.md), shared by all 13c37 x scripts; change it there first, then in every script.
- a module that should also run on photo pages (`pbs.twimg.com/media/…`) sets `imagePages: true`; there the others don't start and there is no settings menu.
- a module without a single script (volume, filter) lives only here and has no sync marker.
- embed and save are the source of their single scripts, the viewer and drag stay a faithful port of theirs; how fixes move between them: [fixes between xtweaks and the single scripts](#fixes-between-xtweaks-and-the-single-scripts).
- a module and its single script never run together: the module checks the single script's flag (`unsafeWindow.xembedLoaded`, …, for the viewer the `#twOpenOriginalImage_touched` element) and sets it itself, so whichever runs first wins.
- the viewer module is twOpenOriginalImage's code unchanged inside `viewer()`; only its settings moved into the shared panel, and its `start_carousel_drag()` into the drag module (`src/modules/drag.js`), so dragging works without the viewer. copy fixes between the two as they are, in the single script's style.

### fixes between xtweaks and the single scripts

- **xsave and xembed** are built files: fix `src/modules/{save,embed}.js` or `src/core.js` here, never the `.user.js` in their repos. in the same round: bump `@version` in `src/singles/<script>.js` and the module's marker, build into the other repo's checkout, and open a pr there with the built file, its changelog line and the check. one pr per repo, this one is merged first. a fix in core that users of the single scripts notice goes to both.
- **twOpenOriginalImage** is still ported by hand, in both directions and in the same round: to or from `src/modules/viewer.js` and `src/modules/drag.js`, a panel fix to or from `src/core.js`. its own pr, `@version` bump and changelog line in each repo, and the new check in `tests/viewer/`.
- the viewer is copied as is, in the single script's style (see above).
- drag has no marker of its own: its code comes from twOpenOriginalImage too, so the viewer's marker covers both. a carousel drag fix there is ported to `src/modules/drag.js`.
- each module's top comment ends with `in sync with <script> <version>`: set it to the single script's `@version` in the same pr. twOpenOriginalImage releases without anything to port (only its own header, menu or settings window) still move the marker, in a `docs:` pr without a version bump.
- the weekly live canary (see tests) fails when a single script's `@version` is not its marker's.

### tests

- run `node build.js`, then every `tests/<module>/suite.py` (all pass) before every push (setup in [tests/README.md](tests/README.md)).
- a bug fix comes with a check that fails without it; new behaviour comes with checks. a ported module brings its single script's checks along. the fixtures copy how x builds its pages: when x changes its markup, change the fixture first.
- a rule or an exception new in a tweak also gets its planted bug in `tests/faults.js` ([tests/README.md](tests/README.md#planted-bugs)): a suite that passes shows nothing about what it doesn't check.
- `.github/workflows/canary.yml` checks the real x.com and the embed domains once a week, for all of the author's x scripts, and opens an issue labelled `canary` when something they rely on changed (what it checks: [tests/README.md](tests/README.md#live-canary)). only add checks for things that break a script; no feature switch, release or feedback watching.
- the suite cannot see the real x: check user-facing changes in the real browser on both layouts before merging (see testing setup).

### releases

- every user-facing change bumps `@version` in `src/header.js` and adds a `### <version>` entry under `## changelog` in [README.md](README.md), in the same commit. userscript managers update from the raw github url (`@updateURL`), so a merge to `main` is a release.
- the changelog lists user-facing changes only, in plain words; no refactors, tests or ci.
- `.github/workflows/release.yml` turns a new `@version` on `main` into tag `v<version>` and a github release with that changelog entry as notes and the script attached. never tag or release by hand; a push without a version bump releases nothing.

### greasy fork

published as [script 610378](https://greasyfork.org/en/scripts/610378-xtweaks). it syncs from `https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js`, so a merged version bump reaches greasy fork without manual steps. the additional info syncs from `https://raw.githubusercontent.com/13c37/xtweaks/main/GREASYFORK.md`; update that file when user-facing text changes. the push webhook syncs both files on every push to `main`, so a change to `GREASYFORK.md` alone needs no version bump.

### demo

the demo is one film in two cuts: `docs/demo.webp` (16:9, 800 px) and `docs/demo-phone.webp` (4:5, for screens up to 560 px and for greasy fork, which shows one plain picture), each with a `-still` for people who turn motion off. it shows dragging the photo row, the photo viewer, saving all photos, the embed link and volume by mouse wheel; the filter is not in it. `docs/settings.webp` is a real capture from a normal browser on x's new layout, dark theme.

- the look: the post is a floating card with coloured light behind it, one colour per feature, and a short caption under it. things the script opens or saves come out in front of the card. xsave and xembed use the same look.
- the pictures come from the real page with the real script: post, buttons, viewer bar, menu, message and volume slider are captures. pointer, captions, light, the `esc` key and the tray with the 20 saved photos are added. never more than 3 flashes a second.
- in the webps the light behind the card stands still between two features: drifting light makes the files too big, and stronger compression shows blocks in it. go narrower before going below quality 78, and convert the colours from bt.709 to bt.601 (webp expects that), or greens and blues shift.
- the artwork is credited under it, and no account name of ours shows.
- animated webp, not gif or video: github and greasy fork both show it inline (greasy fork through the `raw.githubusercontent.com` link in `GREASYFORK.md`). replace all four files together and keep each under 5 mb.
- re-capture when the visible ui of a script changes.

### x's two layouts

x serves the old react native client (`#react-root`, `data-testid`) or the new one (x-web: entry script `abs.twimg.com/x-web/x-web/entry-client*.js`, no `data-testid`). both must keep working. notes and selectors: twOpenOriginalImage's [docs/x-new-ui-notes.md](https://github.com/13c37/twOpenOriginalImage/blob/main/docs/x-new-ui-notes.md).

### testing setup

maintainer: violentmonkey on helium (chromium, windows), 1440p at 125 % and 1080p, dark and light themes.

### related

- [xembed](https://github.com/13c37/xembed), [xsave](https://github.com/13c37/xsave) and [twOpenOriginalImage](https://github.com/13c37/twOpenOriginalImage) are the single scripts. they stay maintained for people who want just one tweak.
- all of the author's userscripts (xembed, xsave, twOpenOriginalImage, xtweaks, [xshadow](https://github.com/13c37/xshadow), [streamtweaks](https://github.com/13c37/streamtweaks)) talk through one document event, `13c37:settings-open`: opening one settings panel closes the others. the name is a contract: change it in all of them in the same release, never in one.
- all four repos follow one shape: readme sections (install, usage, troubleshooting, changelog, credits, license), contributing sections, `tests.yml` and `release.yml`, and the github settings (description style, greasy fork as homepage, topics, the "protect main" ruleset, the greasy fork push webhook). change shared conventions in all four repos together.
