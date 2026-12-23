import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const srcDir = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
const destDir = path.join(root, 'public', 'draco');

if (!fs.existsSync(srcDir)) {
  console.error('Draco decoder directory not found in node_modules:', srcDir);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });
for (const file of fs.readdirSync(srcDir)) {
  const from = path.join(srcDir, file);
  const to = path.join(destDir, file);
  if (fs.statSync(from).isFile()) {
    fs.copyFileSync(from, to);
  }
}

console.log('Copied Draco decoder files to public/draco/');
