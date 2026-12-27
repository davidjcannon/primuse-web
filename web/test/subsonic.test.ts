// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subsonicURL,searchParameters,responseEnvelope} from '../src/core/subsonic.ts';

test('salted authentication, encoded query and path prefix',()=>{
  const url = subsonicURL('https://example.invalid/music/','search3',{username:'alice',password:'secret'},{query:'A & B + #',p:'bad',apiKey:'bad'},'salt');
  assert.equal(url.pathname,'/music/rest/search3.view');
  assert.equal(url.searchParams.get('t'),'99cd2e5a95d555ee7be3b038a4a84625');
  assert.equal(url.searchParams.get('query'),'A & B + #');
  assert.equal(url.searchParams.has('p'),false);
  assert.equal(url.searchParams.has('apiKey'),false);
  assert.equal(url.searchParams.get('u'),'alice');
});
test('reject unsafe URL and endpoint',()=>{
  const auth={username:'a',password:'b'};
  assert.throws(()=>subsonicURL('file:///tmp','ping',auth));
  assert.throws(()=>subsonicURL('https://example.invalid','../ping',auth));
});
test('bounded pages and successful envelope',()=>{
  assert.deepEqual(searchParameters('x',100,50),{query:'x',songOffset:'100',songCount:'50',artistCount:'0',albumCount:'0'});
  assert.throws(()=>searchParameters('',0,101));
  assert.throws(()=>searchParameters('',-1));
  assert.equal(responseEnvelope({'subsonic-response':{status:'ok'}}).status,'ok');
  assert.throws(()=>responseEnvelope({'subsonic-response':{status:'failed',error:{code:40}}}));
});
