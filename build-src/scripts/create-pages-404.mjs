import { copyFile } from 'node:fs/promises';

await copyFile('dist/index.html', 'dist/404.html');
console.log('Created GitHub Pages fallback at dist/404.html.');
