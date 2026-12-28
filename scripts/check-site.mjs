import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Script } from 'node:vm';

const read = file => fs.readFileSync(file, 'utf8');
const { version } = JSON.parse(read('package.json'));
const html = read('docs/index.html');
const graph = JSON.parse(html.split('<script type="application/ld+json">')[1].split('</script>')[0]);
assert.equal(graph['@graph'].find(entry => entry.softwareVersion).softwareVersion, version);
new Script(html.split('<script>')[1].split('</script>')[0]);
const manifest = JSON.parse(read('docs/site.webmanifest'));
const paths = new Set(manifest.icons.map(icon => icon.src));
for (const [,url] of html.matchAll(/(?:src|href|data-img)="([^"]+)"/g)) {
  if (url.startsWith('#')) assert.ok(html.includes('id="' + url.slice(1) + '"'), url);
  else if (!url.startsWith('https://')) paths.add(url);
}
for (const [,url] of html.matchAll(/url\((assets\/[^)]+)\)/g)) paths.add(url);
for (const file of paths) assert.ok(fs.statSync('docs/' + file).isFile(), file);
for (const file of ['docs/index.html', 'README.md', 'README.fa.md']) {
  const source = read(file);
  for (const suffix of ['setup', 'portable']) {
    const link = '/releases/download/v' + version + '/RemoFTP-' + version + '-' + suffix + '-x64.exe';
    assert.ok(source.includes(link), file + ' missing ' + link);
  }
  assert.ok(source.includes('/releases/download/v' + version + '/SHA256SUMS.txt'), file);
}
console.log('Verified release links, scripts, metadata and', paths.size, 'local files for', version);
