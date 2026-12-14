import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {test} from 'node:test';

const root = resolve(import.meta.dirname, '../public');
const pngs = new Map([
  ['favicon-32x32.png', 32],
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
]);

test('favicon images use PNG format and intended dimensions', () => {
  for (const [name, size] of pngs) {
    const bytes = readFileSync(resolve(root, name));
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', name);
    assert.equal(bytes.readUInt32BE(16), size, name);
    assert.equal(bytes.readUInt32BE(20), size, name);
  }
});

test('root icon has multiple legacy browser sizes', () => {
  const bytes = readFileSync(resolve(root, 'favicon.ico'));
  assert.equal(bytes.subarray(0, 4).toString('hex'), '00000100');
  assert.equal(bytes.readUInt16LE(4), 4);
});

test('main, account and legal pages expose branded favicon links', () => {
  for (const file of ['index.html', 'account.html', 'legal.html']) {
    const html = readFileSync(resolve(root, file), 'utf8');
    for (const name of [...pngs.keys()].filter(x=>x!=='icon-512.png').concat('favicon.ico')) {
      assert.ok(html.includes('/'+name+'?v=20261026a'), file+': '+name);
    }
    assert.match(html, /rel="apple-touch-icon" sizes="180x180"/);
  }
});
