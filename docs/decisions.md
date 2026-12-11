# decisions

## decisions

- **one suite next to the single scripts.** xtweaks bundles the tweaks for people who want all of them; xembed, xsave and twOpenOriginalImage stay maintained on github and greasy fork for people who want just one. their listings get a short "also part of xtweaks" note, not a "moved" one.
- **plain concatenation, no bundler.** `build.js` glues `src/` together with node's standard library only. the output reads like a hand-written userscript, which greasy fork's review and users can follow; no dependencies to update.
- **one source, later one source for all outputs.** the modules are faithful ports today. once all three are in, `build.js` can also write the single scripts from core + one module, so a fix lands once (see [state.md](state.md)).
- **a module per tweak, a switch per module.** each module has its own section in one settings panel, with a switch at the top. switching a module on or off takes effect after a reload: undoing a running module's listeners and clipboard hook would add code to every module for a rare action.
- **modules are isolated.** the core starts each module in its own `try`; a module that throws logs `[xtweaks] <id> failed to start` and the others keep running.
- **storage per module.** `GM_getValue('<id>')` holds a module's settings in the same shape as its single script; `GM_getValue('modules')` holds the switches (`{ <id>: false }`, missing = on).
- **css and dom names are prefixed** `xt-` (core) and `xt-<id>-` (modules), so they never collide with a single script running next to it.
- **never twice.** a module and its single script share the single script's page flag (`xembedLoaded`, …); whichever runs first does the work. two copies of xtweaks: the second stays inactive (`xtweaksLoaded`).
- **same settings event.** the panel announces itself on `13c37:settings-open`, like the single scripts, so all panels close each other.
- **port order: embed, save, viewer.** smallest and most isolated first; the viewer (twOpenOriginalImage, ~6500 lines with `@require` libraries and `GM_xmlhttpRequest`) last.
- **tests per module.** each module keeps its single script's suite and fixtures in `tests/<module>/`, run against the built `xtweaks.user.js`; the fixtures differ per script, and merging them would mean rewriting checks that already pass.
- **credits stay.** the viewer is furyu's twOpenOriginalImage at its core; the readme credits it.

## rejected

- **moving the single scripts into xtweaks and retiring them**: their users would have to switch, and some want just one tweak.
- **importing settings from the single scripts**: userscript managers keep `GM_getValue` storage per script, so xtweaks can't read xembed's settings. the embed settings are few; users set them once.
- **a bundler (esbuild, rollup)**: a dependency and a build step that would hide the code greasy fork reviews.
- **switching modules on or off without a reload**: see above.

## open

- the viewer module needs `@require` (jszip, filesaver, gm_config) and `GM.*` / `GM_xmlhttpRequest` grants in the suite's header, so everyone gets them even with the viewer off. decide when porting it whether to keep gm_config or move its settings into the shared panel.
