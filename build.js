#!/usr/bin/env node
// builds the scripts by plain concatenation: header, then core, modules and start inside one function.
//   node build.js                          writes xtweaks.user.js
//   node build.js --check                  fails if the committed xtweaks.user.js is not what the sources build
//   node build.js xsave ../xsave/xsave.user.js [--check]   the same for a single script, in its own repo's checkout
// no dependencies.
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
// modules: order they start in (the panel has its own, PANEL_ORDER in core.js). icon: the script's row in x's "Scripts" menu
const SCRIPTS = {
  xtweaks: {
    header: 'header.js',
    modules: ['embed', 'save', 'viewer', 'drag', 'volume', 'filter'],
    icon: 'M15 9.5A5.5 5.5 0 0 0 9.25 4l1.46 1.3a3.83 3.83 0 1 1-5.42 5.4L4 9.26q0-.05 0 0C4 12.29 6.46 15 9.5 15q1.14 0 2.12-.42l.61-.26 5.23 5.22a1.48 1.48 0 0 0 2.08-2.08l-5.22-5.23.26-.61q.41-.99.42-2.12m2 0a8 8 0 0 1-.34 2.24l4.3 4.3a3.47 3.47 0 1 1-4.92 4.92l-4.3-4.3A7.5 7.5 0 0 1 2 9.5C2 8.1 2.5 7 3 6l3.7 3.3a1.83 1.83 0 0 0 2.6-2.6L6 3c1-.5 2.1-1 3.5-1A7.5 7.5 0 0 1 17 9.5',
  },
  xsave: {
    header: 'singles/xsave.js',
    modules: ['save'],
    icon: 'M13 3v8.59l3.3-3.3 1.4 1.42-5.7 5.7-5.7-5.7 1.4-1.42 3.3 3.3V3zM5 15v3c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3h2v3a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-3z',
  },
  xembed: {
    header: 'singles/xembed.js',
    modules: ['embed'],
    icon: 'M1 12a7 7 0 0 1 7-7h2v2H8a5 5 0 1 0 0 10h2v2H8a7 7 0 0 1-7-7m20 0a5 5 0 0 0-5-5h-2V5h2a7 7 0 1 1 0 14h-2v-2h2a5 5 0 0 0 5-5m-4-1v2H7v-2z',
  },
};

const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const indent = (text) => text.replace(/^(?=.)/gm, '  ');

/** a single script keeps its own class and property names (xt-save-btn → xsave-btn, xt-panel → xsave-panel): users'
 *  css and the other scripts know them. another module's names stay, they are xtweaks' buttons on the same page */
function ownNames(text, name, id) {
  const others = SCRIPTS.xtweaks.modules.filter((m) => m !== id).join('|');
  const Id = id[0].toUpperCase() + id.slice(1);
  return text
    .replace(new RegExp(`\\bxt-${id}\\b|\\bxt${Id}`, 'g'), name)
    .replace(new RegExp(`\\bxt-(?!(?:${others})\\b)`, 'g'), `${name}-`)
    .replace(/\bxt(?=[A-Z])/g, name);
}

function build(name) {
  const { header, modules, icon } = SCRIPTS[name];
  const single = name !== 'xtweaks';
  const app = `const APP = { name: '${name}', single: ${single},\n  icon: '${icon}' };`;
  let code = [app, ...['core.js', ...modules.map((m) => `modules/${m}.js`), 'main.js'].map(read)].map(indent).join('\n\n');
  if (single) code = ownNames(code, name, modules[0]);
  const from = single ? 'src/ in github.com/13c37/xtweaks' : 'src/';
  return `${read(header)}\n\n// built from ${from} by build.js, edit the sources there\n\n(() => {\n  'use strict';\n\n${code}\n})();\n`;
}

const args = process.argv.slice(2).filter((arg) => arg !== '--check');
const name = args[0] || 'xtweaks';
if (!SCRIPTS[name] || (name !== 'xtweaks' && !args[1])) {
  console.error('usage: node build.js [--check] | node build.js <xsave|xembed> <path to its .user.js> [--check]');
  process.exit(2);
}
const OUT = args[1] ? path.resolve(args[1]) : path.join(__dirname, 'xtweaks.user.js');
const built = build(name);

if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== built) {
    console.error(`${path.basename(OUT)} is out of date: run \`node build.js${args.length ? ` ${args.join(' ')}` : ''}\` and commit the result`);
    process.exit(1);
  }
  console.log(`${path.basename(OUT)} is up to date`);
} else {
  fs.writeFileSync(OUT, built);
  console.log(`wrote ${path.basename(OUT)} (${built.split('\n').length} lines)`);
}
