# tests

release checks: the built `xtweaks.user.js` runs on simulated x.com pages in headless chromium, for the old layout (`fixture.html`, `#react-root` with `data-testid`) and the x-web layout (`fixture_new.html`, modelled on x.com in dec 2026: base-ui share menu, `icon-link`, the photo viewer dialog). the userscript manager's `GM_*` functions and the page's clipboard are stand-ins that record what gets copied. no real x traffic.

```
pip install -r tests/requirements.txt
python -m playwright install chromium
node build.js
python tests/suite.py
```

`python tests/suite.py path/to/other.user.js` runs the checks against another copy of the script, e.g. the one on `main`, to see whether a check catches a bug.

covers:
- **embed** (ported from xembed), on both layouts: relabelling and taking over x's copy link (click and enter), the menu closing, the toast, quoted posts, ctrl + c on a focused post and a focused quote, ctrl + c with a text selection, the clipboard fallback for a menu the script can't read, the optional button, everything switched off; the photo viewer, preset, custom and invalid domains.
- **settings panel**: defaults, theme, save, reset, esc, the shared `13c37:settings-open` event.
- **modules**: one switch per tweak, a tweak switched off greys out its settings, is stored and stays off after a reload; the standalone xembed running too.
- a second copy of the script, and page errors.
