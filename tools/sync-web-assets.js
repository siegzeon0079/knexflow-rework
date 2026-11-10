// Synchronize root web assets to python/knexflow_library/web for wheel packaging
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const dest = path.join(root, 'python', 'knexflow_library', 'web');

fs.mkdirSync(dest, { recursive: true });

// Copy index.html
fs.copyFileSync(path.join(root, 'index.html'), path.join(dest, 'index.html'));

// Recursive copy helper
function copyDirRecursive(src, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

for (const dirName of ['css', 'js', 'vendor']) {
  copyDirRecursive(path.join(root, dirName), path.join(dest, dirName));
}

console.log('[SYNC] Web assets copied to python/knexflow_library/web');
