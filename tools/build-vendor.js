'use strict';
/**
 * Copies pinned third-party browser assets from node_modules into vendor/ so the
 * Studio works offline. Run with `npm run build:vendor`; commit the vendor/ output.
 * Tailwind CSS is compiled separately (see the build:css script).
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(root, 'vendor', ...p);

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  console.log('vendor/' + path.relative(out(), to).replace(/\\/g, '/'));
}

fs.rmSync(out(), { recursive: true, force: true });

for (const f of ['blockly_compressed.js', 'blocks_compressed.js', 'javascript_compressed.js']) {
  copy(nm('blockly', f), out('blockly', f));
}
copy(nm('blockly', 'msg', 'en.js'), out('blockly', 'msg', 'en.js'));
const blocklyMediaDir = nm('blockly', 'media');
for (const entry of fs.readdirSync(blocklyMediaDir, { withFileTypes: true })) {
  if (entry.isFile()) {
    copy(path.join(blocklyMediaDir, entry.name), out('blockly', 'media', entry.name));
  }
}
copy(nm('lucide', 'dist', 'umd', 'lucide.min.js'), out('lucide', 'lucide.min.js'));

// Self-hosted fonts (latin subset only) plus a generated @font-face stylesheet.
const faces = [];
const fonts = [
  ['jetbrains-mono', 'JetBrains Mono', [400, 500, 600, 700, 800]],
  ['rajdhani', 'Rajdhani', [500, 600, 700]]
];
for (const [pkg, family, weights] of fonts) {
  for (const w of weights) {
    const file = `${pkg}-latin-${w}-normal.woff2`;
    copy(nm('@fontsource', pkg, 'files', file), out('fonts', file));
    faces.push(
      `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${w};` +
        `src:url(${file}) format('woff2');}`
    );
  }
}
fs.writeFileSync(out('fonts', 'fonts.css'), faces.join('\n') + '\n');
console.log('vendor/fonts/fonts.css');

