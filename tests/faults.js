#!/usr/bin/env node
// plants one bug at a time in a copy of xtweaks.user.js and runs that module's suite on it: every bug must be caught.
// `node tests/faults.js [module]`, after `node build.js`. exit 1: a bug got through, or the list no longer fits the code.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

// [what breaks, code as it stands once in xtweaks.user.js, code with the bug]
const FAULTS = {
  volume: [
    ['ctrl + wheel is taken from the browser', '!e.deltaY || e.ctrlKey || e.shiftKey', '!e.deltaY || e.shiftKey'],
    ['shift + wheel is taken from the browser', '!e.deltaY || e.ctrlKey || e.shiftKey', '!e.deltaY || e.ctrlKey'],
    ['a firefox notch counts three times', 'e.deltaY / 3 * NOTCH', 'e.deltaY * NOTCH'],
    ['the end of a drag is not noted', 'if (dragging) touched = performance.now();', ''],
    ['the volume is not saved', "localStorage.setItem('x-video:volume', String(volume))", 'void 0'],
    ['wheel down unmutes', 'if (!up) return;', ''],
    ['the touchpad rest survives a change of direction', 'if (Math.sign(px) !== Math.sign(rest)) rest = 0;', ''],
    ['a disabled slider moves', '!slider || slider.disabled', '!slider'],
    ['all keys in one tick', 'if (i) await Promise.resolve();', ''],
    ['the volume goes past 100 %', 'Math.min(100, Math.max(0, now', 'Math.min(1000, Math.max(0, now'],
  ],
  filter: [
    ['own posts are hidden', 'same(post.user, viewer) || same(by, viewer)', 'same(by, viewer)'],
    ['own reposts are hidden', 'same(post.user, viewer) || same(by, viewer)', 'same(post.user, viewer)'],
    ['followed blue checks are hidden', '|| post.user.following !== false) return false', ') return false'],
    ['businesses count as blue checks', "&& !(get(user, 'verification', 'verified_type') ?? get(user, 'legacy', 'verified_type'))", ''],
    ['earned posts count as ads', "String(promo.disclosure_type).toLowerCase() !== 'earned'", 'true'],
    ['reposts are hidden on the reposts tab', '&& !/^\\/\\w+\\/reposts\\/?$/.test(location.pathname)', ''],
    ['the likes page is filtered', '|^\\/\\w+\\/likes\\/?$/;', '/;'],
    ['posts above the opened one are hidden', '|| above.has(post.id)', ''],
    ['loading never ends when everything is hidden', 'const MAX_RUN = 20;', 'const MAX_RUN = 1e9;'],
    ['a regex keeps its g flag', "flags.replace(/[gy]/g, '')", 'flags'],
    ['j / k skip a post that is shown again', "stop.setAttribute(STOP, '');", ''],
    ['an error does not stop the filter', "'filter: stopped, reload x to try again', err);", "'filter: stopped, reload x to try again', err); return;"],
    ['&lt; is not decoded', ".replace(/&lt;/g, '<')", ''],
  ],
  // the self-check, in the core and in the filter
  spots: [
    ['posts without data are not noticed', 'inData((posts) => posts.some(Boolean))', 'inData(() => true)'],
    ['one post without data is a false alarm', 'inData((posts) => posts.some(Boolean))', 'inData((posts) => posts.every(Boolean))'],
    ['a missing account is not noticed', '!!findViewer()?.handle : null', 'true : null'],
    ['logged-out post pages are a false alarm', ": null), onHome)]", ': null))]'],
    ['a long post hides that the text is gone', "hasText: typeof full === 'string'", "hasText: typeof (note ?? full) === 'string'"],
    ['own posts are a false alarm about follows', 'post && !same(post.user, me)', 'post'],
    ['blue checks are looked for where the filter does nothing', '}, () => !onHome())]', '})]'],
    ['an error in x\'s data is not noticed', 'posts.some(Boolean))() ?? false', 'posts.some(Boolean))()'],
    ['an error in x\'s data stops the other checks', 'return here() ? test(readPage()) : null;\n        } catch {\n          return null;', 'return here() ? test(readPage()) : null;\n        } catch (err) {\n          throw err;'],
  ],
};

const ROOT = path.dirname(__dirname);
const only = process.argv[2];
if (only && !FAULTS[only]) {
  console.error(`no planted bugs for "${only}", only for: ${Object.keys(FAULTS).join(', ')}`);
  process.exit(1);
}
const source = fs.readFileSync(path.join(ROOT, 'xtweaks.user.js'), 'utf8').replace(/\r\n/g, '\n');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtweaks-faults-'));

/** runs a suite on a script; stops at the first failed check when `quick` */
const suite = (module, script, quick) => new Promise((resolve) => {
  const child = spawn('python', [path.join(ROOT, 'tests', module, 'suite.py'), script], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  let out = '';
  let err = '';
  const failed = () => /^FAIL .*(?=\r?\n)/m.exec(out)?.[0];
  const timer = setTimeout(() => child.kill(), 5 * 60_000);
  child.stdout.setEncoding('utf8').on('data', (text) => {
    out += text;
    if (quick && failed()) child.kill();
  });
  child.stderr.setEncoding('utf8').on('data', (text) => (err += text));
  child.on('error', (e) => (err += e.message));
  child.on('close', (code) => (clearTimeout(timer), resolve({ code, failed: failed(), err: err.trim().split('\n').pop() })));
});

async function main() {
  const modules = only ? [only] : Object.keys(FAULTS);
  const problems = [];
  const report = (ok, text) => {
    if (!ok) problems.push(text);
    console.log(`${ok ? 'CAUGHT' : 'PROBLEM'} ${text}`);
  };

  // a suite that fails without a planted bug would "catch" everything
  for (const module of modules) {
    const { code, failed, err } = await suite(module, path.join(ROOT, 'xtweaks.user.js'));
    if (code === 0) continue;
    console.error(`the ${module} suite fails without a planted bug: ${failed || err}`);
    process.exit(1);
  }

  const jobs = modules.flatMap((module) => FAULTS[module].map((fault, i) => ({ module, fault, file: path.join(dir, `${module}-${i}.user.js`) })));
  const work = async () => {
    for (let job; (job = jobs.shift());) {
      const { module, fault: [name, find, put], file } = job;
      const label = `${module}: ${name}`;
      const found = source.split(find).length - 1;
      if (found !== 1) {
        report(false, `${label}: its code is in the script ${found} times, not once: update tests/faults.js`);
        continue;
      }
      fs.writeFileSync(file, source.replace(find, () => put));
      if (spawnSync(process.execPath, ['--check', file]).status !== 0) {
        report(false, `${label}: the planted bug is no valid javascript`);
        continue;
      }
      const { code, failed, err } = await suite(module, file, true);
      // a crash or a timeout is no catch: only a failed check is
      report(!!failed, failed ? `${label}  <-  ${failed}` : `${label}: ${code === 0 ? 'got through, no check fails' : `the suite broke off: ${err}`}`);
    }
  };
  const total = jobs.length;
  await Promise.all(Array.from({ length: 3 }, work));
  console.log(`\n${total - problems.length}/${total} planted bugs caught${problems.map((p) => `\n  ${p}`).join('')}`);
  process.exitCode = problems.length ? 1 : 0;
}

main().finally(() => fs.rmSync(dir, { recursive: true, force: true }));
