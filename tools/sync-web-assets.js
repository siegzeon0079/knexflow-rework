// Synchronize root web assets via the canonical Python sync script
// (python/knexflow_library/web and android/app/src/main/assets/web).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const pyScript = path.join(__dirname, 'sync_web_assets.py');

for (const pyBin of ['python', 'python3', 'py']) {
  try {
    execFileSync(pyBin, [pyScript], { cwd: root, stdio: 'inherit' });
    process.exit(0);
  } catch (err) {
    if (err && err.code === 'ENOENT') continue;
    process.exit(typeof err.status === 'number' ? err.status : 1);
  }
}

// Fallback if Python is unavailable in a pure-Node environment
const dest = path.join(root, 'python', 'knexflow_library', 'web');
fs.mkdirSync(dest, { recursive: true });
for (const fileName of ['index.html', 'favicon.ico']) {
  const srcFile = path.join(root, fileName);
  if (fs.existsSync(srcFile)) fs.copyFileSync(srcFile, path.join(dest, fileName));
}
function copyDirRecursive(src, target) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(target, entry.name);
    if (entry.isDirectory()) copyDirRecursive(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}
for (const dirName of ['css', 'js', 'vendor', 'docs']) {
  copyDirRecursive(path.join(root, dirName), path.join(dest, dirName));
}
console.log('[SYNC] Web assets copied to python/knexflow_library/web');
