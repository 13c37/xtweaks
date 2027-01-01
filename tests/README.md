# tests

release checks: the built `xtweaks.user.js` runs on simulated x.com pages in headless chromium. every module has its own folder with its own suite and fixtures, for the old layout (`fixture.html`, `#react-root` with `data-testid`) and the x-web layout (`fixture_new.html`). the userscript manager's `GM_*` functions, the clipboard and x's servers are stand-ins that record what the script copies or downloads. no real x traffic.

```
pip install -r tests/requirements.txt
python -m playwright install chromium
node build.js
python tests/embed/suite.py
python tests/save/suite.py
python tests/viewer/suite.py
python tests/volume/suite.py
python tests/filter/suite.py
python tests/nav/suite.py
python tests/spots/suite.py
python tests/panel/suite.py
```

`python tests/<module>/suite.py path/to/other.user.js` runs the checks against another copy of the script, e.g. the one on `main`, to see whether a check catches a bug.

the viewer suite, by far the longest, is a list of sections (`@section` functions), each with its own browser, so they run in any order. `--part 2/4` runs every 4th section starting with the 2nd; ci runs the four parts side by side, and a new section lands in one of them by itself. `--only carousel,old_post` runs just the named ones.

## planted bugs

```
node build.js
node tests/faults.js          # or one module: node tests/faults.js volume, or half of one: node tests/faults.js viewer 1/2
```

plants one known bug at a time in a copy of the built script and runs that module's suite on it, to see whether the checks notice. there are bugs for every tweak, the self-check (`spots`) and the settings panel (`panel`); the ones for **drag** run on the viewer suite. it fails when

- a bug gets through: add a check that catches it, never drop the bug to get green.
- a bug's code is no longer in the script exactly once: the module changed, so update the entry in `FAULTS`.
- a suite fails without a planted bug, or breaks off instead of failing a check.

`FAULTS` in `tests/faults.js` is a list per module: what breaks, the code as it is, the code with the bug, and for viewer and drag the sections of the viewer suite that check it (all of them would take minutes per bug). pick bugs a user would notice: a change without any effect can't be caught.

## how the suites work

wait for what should happen (`until`, `still`, `quiet`, `moved` at the top of `tests/viewer/suite.py`), not for a fixed time. a fixed wait is right only where the check is that nothing happens (no viewer after ctrl + click) or where the time itself is tested.

covers:
- **embed** (`tests/embed`, ported from xembed; x-web fixture modelled on x.com in dec 2026: base-ui share menu, `icon-link`, the photo viewer dialog), on both layouts: relabelling and taking over x's copy link (click and enter), the menu closing, the toast, quoted posts, ctrl + c on a focused post and a focused quote, ctrl + c with a text selection, the clipboard fallback for a menu the script can't read, the optional button (also on a post without counts, whose bar has no role on x-web, and in the photo viewer), the star on gifs (placement, quoted gifs, none on videos, a reused player, a redrawn badge, switched off), the narrow row beside an open photo (counts next to added buttons, a row that changes its width or loses the button), everything switched off; the photo viewer, preset, custom and invalid domains.
- **save** (`tests/save`, ported from xsave): one button per post with media on both layouts (none on text posts, quoted posts or outer articles), labels, icon size and colour taken from x's own icons, graphql capture over fetch and xhr in both json shapes, the inline ssr payload, quoted media, highest-bitrate video, the relay store and dom fallbacks, no request to x's embed api, the fail state and its reset, recycled articles, the `GM_download` → blob fallback, file name template and sanitising, gif conversion (frame count, delay, auto and forced fps, mp4 fallback), the narrow row beside an open photo.
- **viewer** (`tests/viewer`, ported from twOpenOriginalImage; 20 canvas-drawn photos in `tests/viewer/.cache`, served with a delay, one only as png): the viewer on both layouts (all photos in order, jump to the clicked photo, j / k, esc, scrolling, size and background), alt / shift / ctrl + click, downloads and zip names, the png fallback, new-tab mode, the japanese ui, the post button and its colours, carousels, dragging and easing to a photo (also with reduced motion), quote posts, the fallback for an unknown layout, key c copying a photo, key v opening the post on screen, the bar on a photo's own page, x's theme and accent colour; its settings in the shared panel (17 fields, lowercase, the label following the button switch, saved under the single script's keys, applied after a reload); the viewer switched off and the standalone twOpenOriginalImage running too.
- **drag** (in `tests/viewer`, as it shares the viewer's carousels): every combination of the viewer's and the drag switch, with the click after a drag going to the viewer or to x; the cursor; the standalone twOpenOriginalImage running too; the update from 0.4.7, where dragging was a viewer setting.
- **filter** (`tests/filter`; x-web modelled on x.com in dec 2026: relay store, react fibers, `li[data-index]` rows, `j` / `k` stops; the old layout on public source code), both on one virtualised list (`list.js`) that measures its rows and loads more near its end: every filter on its own, what is never hidden (opened post, ancestors, own posts, unknown accounts, posts without data, bookmarks), whole words, japanese, regex and broken regex, short links; no gaps while scrolling, an end to loading when everything is hidden, one line with the reason, show; on x-web `j` / `k`, server-drawn posts, only the changed row looked at, a broken data source; its settings.
- **panel** (`tests/panel`, on the embed fixture): the overview and opening a tweak, the line that says what the filter hides, the search (words in any order, from their start, x's old words, nothing found, esc, the keyboard), settings that depend on others, the offer to reload. each module's own settings stay in its suite.
- **nav** (`tests/nav`, x's left nav and more menu; x-web as on x.com in dec 2026, the old layout's menu from control panel for twitter's selectors): the **scripts** entry right above settings and privacy, a copy of that row with its own icon and no link, ids or nav entry; one script: x's menu closes, its panel opens at once and holds the focus; x re-rendering its rows; two scripts: the list where x's menu was, sorted rows, each opening its own panel; arrow keys in x's menu and the list; esc and a click elsewhere closing it; an older script's nav entry staying hidden.
- **self-check** (`tests/spots`, on playwright's clock), both layouts: no line on a page the script knows; one line for the right module when its spot is renamed; on x-web one line when the data behind the posts is (fibers, store, list entry, author, account, text, blue checks and follows), none when only some posts lack it, when logged out, or when no filter needs it; none while posts load, with too few posts, on other pages, in a hidden tab, for modules that are off or whose single script runs; no request and nothing about the posts in the line. it also builds xsave and xembed and checks what the core does differently there: settings read and saved under `settings` only, their own class names, no module switch, the self-check's line under their own name.
- **settings panel** (all suites): defaults, theme (also when x switches it while the panel is open), save, reset, esc, the shared `13c37:settings-open` event.
- **modules** (embed and save suites): one switch per tweak, a tweak switched off greys out its settings, is stored and stays off after a reload; save switched off adds no buttons; the standalone xembed or xsave running too.
- a second copy of the script, and page errors.

`save/clip.mp4` is the gif test clip: 64x48, 20 fps, 2 s. it is vp9 because playwright's chromium has no h264. made with

```
ffmpeg -f lavfi -i testsrc=size=64x48:rate=20:duration=2 -c:v libvpx-vp9 -pix_fmt yuv420p -movflags +faststart -map_metadata -1 -fflags +bitexact tests/save/clip.mp4
```

## live canary

```
node tests/canary.js
```

asks the real servers, read-only and logged out, for what the x scripts rely on: x's new client entry script (how the viewer tells the layouts apart), x's stylesheet with its font, themes and every `--x-*` colour the script uses, the post text from each embed domain as discord's crawler sees it, an animated avif from vxtwitter's gif converter (the star on gifs), and each module's `in sync with` marker against the single script's `@version` on `main`. what to look for is read from `xtweaks.user.js`. it can't see anything behind the login (post markup, menus, the photo viewer).

exit 1 means something changed; exit 2 means a site refused some requests, which says nothing about the scripts. `.github/workflows/canary.yml` runs it on mondays and opens an issue when it fails. github switches scheduled workflows off after 60 days without repo activity; turn it back on under actions → canary.
