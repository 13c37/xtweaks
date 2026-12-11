// ==UserScript==
// @name         xtweaks
// @namespace    https://github.com/13c37/xtweaks
// @version      0.1.0
// @description  Small tweaks for x.com in one script, each with its own switch: embed links that show the post in Discord and Telegram (fixupx, fxtwitter, vxtwitter, …) and a download button for original-quality photos, videos and GIFs. Works on the old and the new x-web layout.
// @author       13c37
// @license      MIT
// @homepageURL  https://github.com/13c37/xtweaks
// @supportURL   https://github.com/13c37/xtweaks/issues
// @downloadURL  https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @updateURL    https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @exclude      https://x.com/i/flow/*
// @grant        GM_setClipboard
// @grant        GM_download
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @sandbox      JavaScript
// @inject-into  page
// @run-at       document-start
// @noframes
// ==/UserScript==
