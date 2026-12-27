// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compile,filename,initialDraft,type Draft} from '../src/core/smart-playlists.ts';
const draft=(patch:Partial<Draft>={}):Draft=>({...initialDraft(),name:'Rock',rules:[{field:'genre',operator:'contains',value:'rock'}],...patch});
test('exports typed, bounded Navidrome rules',()=>{
 assert.deepEqual(compile(draft({match:'any',rules:[{field:'year',operator:'gt',value:'2000'},{field:'loved',operator:'is',value:'true'},{field:'dateAdded',operator:'inTheLast',value:'30'},{field:'playlist',operator:'notInPlaylist',value:'abc'}],sort:'lastPlayed',order:'desc'})),{name:'Rock',any:[{gt:{year:2000}},{is:{loved:true}},{inTheLast:{dateAdded:30}},{notInPlaylist:{id:'abc'}}],sort:'lastPlayed',order:'desc',limit:100});
});
test('rejects invalid, unbounded, and mismatched rules',()=>{
 for(const invalid of [draft({name:''}),draft({limit:'0'}),draft({limit:'5001'}),draft({rules:[]}),draft({rules:Array(21).fill(draft().rules[0])}),draft({rules:[{field:'year',operator:'contains',value:'2020'}]}),draft({rules:[{field:'rating',operator:'gt',value:'6'}]}),draft({rules:[{field:'lastPlayed',operator:'inTheLast',value:'0'}]}),draft({rules:[{field:'loved',operator:'is',value:'maybe'}]}),draft({rules:[{field:'year',operator:'gt',value:'1e3'}]}),draft({sort:'unknown'})])assert.throws(()=>compile(invalid));
});
test('sanitizes downloadable filenames without changing rule name',()=>{
 assert.equal(filename('../Rock:Metal'),'_Rock_Metal.nsp');
 assert.equal(filename('CON'),'smart-playlist.nsp');
 assert.equal(compile(draft({name:'Rock:Metal'})).name,'Rock:Metal');
});
