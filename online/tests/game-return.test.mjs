import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {gamePath,exitHref}=createRequire(import.meta.url)('../public/game-return.js');
const origin='https://game.example';
test('Game return preserves the exact room, query and hash, or the home location',()=>{
 for(const path of ['/','/?room=ABC234','/?room=ABC234&view=joined#app','/index.html?room=ABC234#app']){
  assert.equal(gamePath(path,origin),path);
  assert.equal(gamePath(origin+path,origin),path);
 }
});
test('Return targets cannot leave the game origin or loop into an auxiliary page',()=>{
 for(const path of [null,'','https://other.example/?room=ABC234','//other.example/',
  'javascript:alert(1)','data:text/html,x','/admin.html','/support.html',
  'https://user:password@game.example/','/\\other.example/'])assert.equal(gamePath(path,origin),null);
});
test('Both auxiliary links capture the current URL and replace an outdated return target',()=>{
 for(const destination of ['/admin.html','/support.html?topic=game']){
  const first=exitHref(destination,origin+'/?room=ABC234#app');
  const url=new URL(first,origin);
  assert.equal(url.searchParams.get('returnTo'),'/?room=ABC234#app');
  const next=new URL(exitHref(first,origin+'/?room=XYZ789'),origin);
  assert.equal(next.searchParams.get('returnTo'),'/?room=XYZ789');
  if(destination.includes('topic'))assert.equal(next.searchParams.get('topic'),'game');
  assert.equal(new URL(exitHref(first,origin+'/'),origin).searchParams.get('returnTo'),'/');
 }
});
test('Only local admin and support destinations can receive a game return URL',()=>{
 for(const destination of ['https://other.example/admin.html','/account.html','javascript:alert(1)'])
  assert.equal(exitHref(destination,origin+'/?room=ABC234'),null);
 assert.equal(exitHref('/admin.html',origin+'/support.html'),null);
});
