import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('all eight original avatar images are lossless, high-resolution PNG files',()=>{
  const hashes=new Set();
  for(let i=1;i<=8;i++){
    const png=readFileSync(new URL('../public/avatars/'+i+'.png',import.meta.url));
    assert.ok(png.length>=100000,'Avatar '+i+' is unexpectedly tiny/compressed');
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(png.toString('ascii',12,16),'IHDR');
    assert.equal(png.readUInt32BE(16),512);
    assert.equal(png.readUInt32BE(20),512);
    hashes.add(png.toString('base64'));
  }
  assert.equal(hashes.size,8,'All avatar artworks must be different');
});
