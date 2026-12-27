// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {pythonCommand,pythonArgs} from '../src/server/tag-preview.ts';
import {fileURLToPath} from 'node:url';
test('Windows transaction journal and backup safety (simulated replacement; native on Windows)',{skip:spawnSync(pythonCommand,[...pythonArgs,'--version']).status!==0},()=>{
 const result=spawnSync(pythonCommand,[...pythonArgs,fileURLToPath(new URL('./windows-write-helper.py',import.meta.url))],{encoding:'utf8'});
 assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
});
