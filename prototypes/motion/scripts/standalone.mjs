import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../',import.meta.url);
const read = name => readFileSync(new URL(name,root),'utf8');
function embed(file, mime) {
  return 'data:' + mime + ';base64,' + readFileSync(new URL(file,root)).toString('base64');
}

function css(_,file) {
  const sheet = read(file).replace('../assets/nocturne.webp',embed('assets/nocturne.webp','image/webp'));
  return '<style>\n'+sheet+'\n</style>';
}
function script(_,file) {
  // The library constructs cover thumbnails at runtime.
  const code = read(file).replaceAll('assets/moon.svg',embed('assets/moon.svg','image/svg+xml'));
  return '<script defer src="data:text/javascript;base64,'+Buffer.from(code).toString('base64')+'"></script>';
}
const packed = read('index.html')
  .replace(/^  <link rel="preload".*\n/m,'')
  .replace(/<link rel="stylesheet" href="([^"]+)">/g,css)
  .replace(/<script defer src="([^"]+)"><\/script>/g,script)
  .replaceAll('assets/mark.svg',embed('assets/mark.svg','image/svg+xml'))
  .replaceAll('assets/moon.svg',embed('assets/moon.svg','image/svg+xml'));

mkdirSync(new URL('dist/',root),{recursive:true});
const output = new URL('dist/Piano.html',root);
writeFileSync(output,packed);
console.log(fileURLToPath(output),Buffer.byteLength(packed),'bytes');
