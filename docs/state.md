# state

## now

- core: module registry, per-module storage, one settings panel with a switch per module, theme, toast, `13c37:settings-open`, second-copy guard.
- modules: **embed** (port of xembed 1.0.1, all its checks).
- ci: build check, `node --check`, playwright suite, actionlint. no `release.yml` yet.
- not released, not on greasy fork.

## next

1. **port xsave** as `src/modules/save.js` (id `save`, flag `xsaveLoaded`), with its suite's checks. header gets `GM_download`.
2. **port the viewer** (twOpenOriginalImage) as `src/modules/viewer.js`, keeping its 122 checks green; settle the open point in [decisions.md](decisions.md).
3. **first release** (maintainer's go): copy `release.yml` from xembed (script `xtweaks.user.js`), publish on greasy fork with webhook sync and a `GREASYFORK.md`, add the github settings (description, topics, "protect main" ruleset, webhook).
4. **"also part of xtweaks"** line in the single scripts' readmes and `GREASYFORK.md`, with a version bump each so greasy fork syncs it.
5. optional: build the single scripts from core + one module (`build.js` gets one output per module), so their repos receive the built file instead of a hand-kept copy.
