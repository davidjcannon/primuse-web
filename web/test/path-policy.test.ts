// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateMapping,mappedPath,sameCanonicalPath} from '../src/server/path-policy.ts';
const policy=(mountRoot:string)=>validateMapping({sourcePrefix:'/music',mountRoot,username:'admin'},'windows');
test('Windows mapping uses explicit UNC shares and drive folders with a segment-aware upstream prefix',()=>{
 assert.equal(mappedPath(policy(String.raw`\\NAS\Music\Library`),'/music/2026/Example.m4a').target,String.raw`\\NAS\Music\Library\2026\Example.m4a`);
 assert.equal(mappedPath(policy(String.raw`Z:\Library`),'/music/Artist/Track.flac').target,String.raw`Z:\Library\Artist\Track.flac`);
 assert.equal(mappedPath(policy(String.raw`\\NAS\Music`),'/music/Track.mp3').target,String.raw`\\NAS\Music\Track.mp3`);
 assert.equal(sameCanonicalPath(String.raw`Z:\Songs\Track.m4a`,String.raw`z:\songs\TRACK.M4A`,'windows'),true);
 assert.equal(sameCanonicalPath(String.raw`Z:\Songs\Track.m4a`,String.raw`\\NAS\Music\Songs\Track.m4a`,'windows'),false);
});
test('Windows mapping rejects device paths, administrative shares, root ambiguity, traversal and alternate streams',()=>{
 for(const root of ["Z:\\",String.raw`Z:Library`,String.raw`\Library`,String.raw`\\?\UNC\NAS\Music`,String.raw`\\.\C:\Music`,String.raw`\\NAS\C$\Music`,String.raw`\\NAS\Music\..\Other`,String.raw`\\NAS\Music\CON`,String.raw`\\NAS\Music\Folder.`,String.raw`\\NAS\Music\Foo:bar`]) assert.throws(()=>policy(root),root);
 const config=policy(String.raw`\\NAS\Music\Library`);
 for(const path of ['/music-other/track.m4a','/music/../secret.m4a','/music//track.m4a','/music/./track.m4a','/music/track.m4a:stream','/music/CON.m4a','/music/COM¹.m4a','/music/Folder./track.m4a','/music/Folder /track.m4a','/music/Track?.m4a','/music/Folder\\Track.m4a'])assert.throws(()=>mappedPath(config,path),path);
});
