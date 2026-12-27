// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directionFor,nearest,useNativeArrows} from '../src/client/spatial-navigation.ts';
const rect=(left:number,top:number,width=50,height=50)=>({left,top,right:left+width,bottom:top+height});
test('directional navigation selects the aligned adjacent item, not a diagonal or opposite item',()=>{
 const items=[{value:'diagonal',bounds:rect(52,70)},{value:'right',bounds:rect(100,0)},{value:'left',bounds:rect(-100,0)},{value:'down',bounds:rect(0,100)}];
 assert.equal(nearest(rect(0,0),items,'right'),'right');
 assert.equal(nearest(rect(0,0),items,'left'),'left');
 assert.equal(nearest(rect(0,0),items,'down'),'down');
 assert.equal(nearest(rect(0,0),items,'up'),null);
});
test('native input and legacy arrow behavior remains available',()=>{
 assert.equal(directionFor('ArrowLeft'),'left');assert.equal(directionFor('Unidentified',40),'down');
 assert.equal(directionFor('Enter',13),null);
 assert.equal(useNativeArrows('text','left'),true);assert.equal(useNativeArrows('text','down'),false);
 assert.equal(useNativeArrows('range','right'),true);assert.equal(useNativeArrows('select','up'),true);
 assert.equal(useNativeArrows('select','right'),false);assert.equal(useNativeArrows('textarea','up'),true);
});
