# state

## now

- core: module registry, per-module storage, one settings panel with a switch per module, theme, toast, `13c37:settings-open`, second-copy guard.
- modules: **embed** (port of xembed 1.0.1), **save** (port of xsave 1.4.2) and **viewer** (port of twOpenOriginalImage 0.1.51, settings in the shared panel), each with its checks in `tests/<module>/`.
- ci: build check, `node --check`, one playwright suite per module, actionlint. no `release.yml` yet.
- not released, not on greasy fork.

## next

1. **first release** (maintainer's go): copy `release.yml` from xembed (script `xtweaks.user.js`), publish on greasy fork with webhook sync and a `GREASYFORK.md`, add the github settings (description, topics, "protect main" ruleset, webhook).
2. **"also part of xtweaks"** line in the single scripts' readmes and `GREASYFORK.md`, with a version bump each so greasy fork syncs it.
3. optional: build the single scripts from core + one module (`build.js` gets one output per module), so their repos receive the built file instead of a hand-kept copy.
