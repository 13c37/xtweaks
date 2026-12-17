// ==UserScript==
// @name         xtweaks
// @namespace    https://github.com/13c37/xtweaks
// @version      0.3.11
// @description  Small tweaks for x.com in one script, each with its own switch: embed links that show the post in Discord and Telegram (vxtwitter, fixupx, …), a download button for original-quality photos, videos and GIFs, an original-size photo viewer (j / k, zip, copy), and the mouse wheel on a video's volume like on YouTube. Works on the old and the new x-web layout.
// @author       13c37
// @license      MIT
// @homepageURL  https://github.com/13c37/xtweaks
// @supportURL   https://github.com/13c37/xtweaks/issues
// @downloadURL  https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @updateURL    https://raw.githubusercontent.com/13c37/xtweaks/main/xtweaks.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://pbs.twimg.com/media/*
// @exclude      https://x.com/i/flow/*
// @grant        GM_setClipboard
// @grant        GM_download
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.9.1/jszip.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js
// @connect      twitter.com
// @connect      x.com
// @connect      twimg.com
// @sandbox      JavaScript
// @inject-into  page
// @run-at       document-start
// @noframes
// ==/UserScript==
