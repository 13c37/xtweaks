# state

## now

- core: module registry, per-module storage, one settings panel with a switch per module, theme, toast, `13c37:settings-open`, second-copy guard.
- modules: **embed** (port of xembed 1.0.1), **save** (port of xsave 1.4.2) and **viewer** (port of twOpenOriginalImage 0.1.51, settings in the shared panel), each with its checks in `tests/<module>/`.
- ci: build check, `node --check`, one playwright suite per module, actionlint. `release.yml` releases every new `@version` (0.1.0 first).
- released as 0.1.0, on [greasy fork](https://greasyfork.org/en/scripts/610378-xtweaks) with sync of the script and `GREASYFORK.md`.

## next

1. the maintainer's real-browser check (helium + violentmonkey, both layouts) of the bundled script.
2. optional: build the single scripts from core + one module (`build.js` gets one output per module), so their repos receive the built file instead of a hand-kept copy.
