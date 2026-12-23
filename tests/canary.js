// live check of what the x scripts need from x.com and the embed domains, read-only and logged out.
// usage: node tests/canary.js
// exit 0: all fine, 1: something changed, 2: nothing changed, but a site refused some of the requests
//
// what to look for comes from the built script itself (colour tokens, embed domains, sync markers),
// so there is no second list to keep up to date. x's embed api is left out: since december 2026
// it answers x's own embed widget only, and no script asks it any more.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RAW = process.env.CANARY_RAW || 'https://raw.githubusercontent.com/13c37';
const X = process.env.CANARY_X || 'https://x.com/';
const RETRY_MS = Number(process.env.CANARY_RETRY_MS ?? 30000);
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const TEXT_POST = { path: 'jack/status/20', text: 'just setting up my twttr' };

const script = fs.readFileSync(path.join(ROOT, 'xtweaks.user.js'), 'utf8');

/** the site didn't answer us properly (bot check, rate limit, network): says nothing about the scripts */
class Blocked extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(url, agent = BROWSER) {
  let res;
  try {
    res = await fetch(url, { headers: { 'user-agent': agent, 'accept-language': 'en' }, signal: AbortSignal.timeout(20000) });
  } catch (err) {
    throw new Blocked(`${url}: ${err.cause?.code || err.message}`);
  }
  const body = await res.text();
  if ([401, 403, 429].includes(res.status) || /<title>\s*just a moment/i.test(body)) throw new Blocked(`${url}: http ${res.status}`);
  if (!res.ok) throw new Error(`${url}: http ${res.status}`);
  return body;
}

function need(ok, message) {
  if (!ok) throw new Error(message);
}

const checks = {
  // is_new_x_client() in src/modules/viewer.js tells the two layouts apart by this script
  async 'x: new client entry script'() {
    const page = await get(X);
    need(/\/x-web\/[^"'?#]*entry-client[^"'\/?#]*\.js/.test(page), 'no x-web entry-client script in the page');
  },

  async 'x: stylesheet has the font, themes and colours the scripts use'() {
    const page = await get(X);
    const urls = [...new Set(page.match(/https:\/\/abs\.twimg\.com\/x-web\/[^"'\s]+\.css/g))];
    need(urls.length, 'no x-web stylesheet in the page');
    const css = (await Promise.all(urls.map((url) => get(url)))).join('\n');
    const tokens = [...new Set(script.match(/var\(--x-[a-z-]+/g))].map((token) => `${token.slice(4)}:`);
    need(tokens.length, 'found no --x- tokens in xtweaks.user.js, fix this check');
    const missing = ['TwitterChirp', '[data-theme=dark]', '[data-theme=light]', ...tokens]
      .filter((part) => !css.replaceAll('"', '').includes(part));
    need(!missing.length, `missing in the stylesheet: ${missing.join(' ')}`);
  },
};

const domains = (/const DOMAINS = \[([\s\S]*?)\n\s*\];/.exec(script)?.[1].match(/\['[^']+'/g) || [])
  .map((entry) => entry.slice(2, -1)).filter((domain) => domain !== 'custom');
if (!domains.length) checks['embed domains'] = async () => need(false, 'found no DOMAINS in xtweaks.user.js, fix this check');
for (const domain of domains) {
  checks[`embed domain: ${domain}`] = async () => {
    const page = await get(`https://${domain}/${TEXT_POST.path}`, DISCORD);
    const description = (page.match(/<meta[^>]*og:description[^>]*>/g) || []).join();
    need(description.includes(TEXT_POST.text), 'no post text in og:description');
  };
}

checks['gif converter: gifconvert.vxtwitter.com'] = async () => {
  const id = 'FedW-7_WIAExgJ3'; // a gif from 2022, x.com/CarinCamen/status/1578325840995442689
  const link = /https:\/\/gifconvert\.[^`'"]*\$\{id\}[^`'"]*/.exec(script)?.[0];
  need(link, 'found no gifconvert link in xtweaks.user.js, fix this check');
  const body = await get(link.replace('${id}', id), DISCORD);
  need(body.slice(0, 40).includes('ftypavis'), 'no animated avif');
};

const markers = [...script.matchAll(/in sync with (\w+) ([\d.]+)/g)];
if (!markers.length) checks['sync markers'] = async () => need(false, 'found no sync markers in xtweaks.user.js, fix this check');
for (const [, name, version] of markers) {
  checks[`in sync with ${name}`] = async () => {
    const latest = /@version\s+([\d.]+)/.exec(await get(`${RAW}/${name}/main/${name}.user.js`))?.[1];
    need(latest === version, `${name} is at ${latest}, the module's marker says ${version}`);
  };
}

/** three tries, so a short outage doesn't open an issue */
async function run(check) {
  for (let tries = 1; ; tries++) {
    try {
      return await check();
    } catch (err) {
      if (tries === 3) throw err;
      await sleep(RETRY_MS);
    }
  }
}

(async () => {
  const results = await Promise.all(Object.entries(checks).map(async ([name, check]) => {
    try {
      await run(check);
      return ['PASS', name];
    } catch (err) {
      return [err instanceof Blocked ? 'SKIP' : 'FAIL', `${name}: ${err.message}`];
    }
  }));
  for (const [state, text] of results) console.log(state, text);
  const states = results.map(([state]) => state);
  process.exitCode = states.includes('FAIL') ? 1 : states.includes('SKIP') ? 2 : 0;
})();
