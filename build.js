#!/usr/bin/env node
// builds xtweaks.user.js by plain concatenation: header, then core, modules and start inside one function.
// no dependencies. `node build.js --check` fails if the committed xtweaks.user.js is not what the sources build.
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'xtweaks.user.js');
// order of the settings panel
const MODULES = ['embed', 'save', 'viewer', 'drag', 'volume', 'filter'];

const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const indent = (text) => text.replace(/^(?=.)/gm, '  ');
const parts = ['core.js', ...MODULES.map((m) => `modules/${m}.js`), 'main.js'].map(read).map(indent);
const built = `${read('header.js')}\n\n// built from src/ by build.js, edit the sources there\n\n(() => {\n  'use strict';\n\n${parts.join('\n\n')}\n})();\n`;

if (process.argv.includes('--check')) {
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== built) {
    console.error('xtweaks.user.js is out of date: run `node build.js` and commit the result');
    process.exit(1);
  }
  console.log('xtweaks.user.js is up to date');
} else {
  fs.writeFileSync(OUT, built);
  console.log(`wrote ${path.basename(OUT)} (${built.split('\n').length} lines)`);
}
