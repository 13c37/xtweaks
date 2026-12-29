// ── start ────────────────────────────────────────────────────────────────
GM_addStyle(CORE_CSS);
// photo pages (pbs.twimg.com) only run the modules that work there, and have no settings
if (!IMAGE_PAGE) {
  GM_registerMenuCommand('settings', openSettings);
  navSettings(APP.name, APP.icon, openSettings);
}
startModules();
if (!IMAGE_PAGE) watchSpots();
