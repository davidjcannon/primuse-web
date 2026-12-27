// SPDX-License-Identifier: AGPL-3.0-only
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePreferences,preferenceKey} from '../src/client/preferences.ts';
test('appearance preferences are bounded and account-scoped',()=>{
 assert.deepEqual(decodePreferences(null),{density:'comfortable'});
 assert.deepEqual(decodePreferences('{"density":"compact"}'),{density:'compact'});
 for(const raw of ['null','{}','{"density":"invalid"}','{"density":"compact","secret":"x"}','x'.repeat(1025)])assert.throws(()=>decodePreferences(raw));
 assert.notEqual(preferenceKey('Alice'),preferenceKey('Bob'));
});
