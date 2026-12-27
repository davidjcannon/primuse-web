// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assignGroup,decodeGroups,emptyGroups,groupKey,moveGroup,removeGroup,saveGroup} from '../src/client/groups.ts';

test('groups retain unseen playlist references across reload, reorder, rename and deletion',()=>{
  let state=saveGroup(saveGroup(emptyGroups(),'g1','Rock'),'g2','Metal');
  state=assignGroup(assignGroup(state,'visible','g1'),'unseen','g2');
  state=moveGroup(state,'g2',-1);
  state=saveGroup(state,'g2','Heavy');
  state=decodeGroups(JSON.stringify(state));
  assert.deepEqual(state.groups.map(g=>g.name),['Heavy','Rock']);
  assert.equal(state.memberships.unseen,'g2');
  state=removeGroup(state,'g1');
  assert.equal(state.memberships.visible,undefined);
  assert.equal(state.memberships.unseen,'g2');
  state=assignGroup(state,'unseen','');
  assert.equal(state.memberships.unseen,undefined);
});
test('validates saved groups and keeps account keys distinct',()=>{
  const state=saveGroup(emptyGroups(),'g1','Café');
  assert.throws(()=>saveGroup(state,'g2',' CAFE '),/already exists/);
  assert.throws(()=>decodeGroups('{"groups":[],"memberships":{"p":"missing"}}'),/Invalid membership/);
  assert.throws(()=>decodeGroups('null'));
  assert.throws(()=>assignGroup(state,'p','missing'));
  assert.notEqual(groupKey('one'),groupKey('two'));
  const special=assignGroup(state,'__proto__','g1');
  assert.equal(decodeGroups(JSON.stringify(special)).memberships.__proto__,'g1');
});
