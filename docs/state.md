# state

## now

- core: module registry, per-module storage, one settings panel with a switch per module, theme, toast, `13c37:settings-open`, second-copy guard.
- modules: **embed** (port of xembed 1.0.1), **save** (port of xsave 1.4.2) and **viewer** (port of twOpenOriginalImage 0.1.51, settings in the shared panel), each with its checks in `tests/<module>/`.
- ci: build check, `node --check`, one playwright suite per module, actionlint. `release.yml` releases every new `@version` (0.1.0 first).
- not on greasy fork yet; `GREASYFORK.md` is ready.

## next

1. **greasy fork**: publish with sync from the raw url and `GREASYFORK.md` as additional info, add the push webhook, set the repo homepage to the listing, and add the greasy fork link to `release.yml`'s install line and contributing.
   - the maintainer's real-browser check (helium + violentmonkey, both layouts) of the bundled script is still to do.
2. optional: build the single scripts from core + one module (`build.js` gets one output per module), so their repos receive the built file instead of a hand-kept copy.
