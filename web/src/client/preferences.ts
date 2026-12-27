// SPDX-License-Identifier: AGPL-3.0-only
export type Preferences={density:'comfortable'|'compact'};
export const preferenceKey=(user:string)=>'primuse.web.preferences.v1.'+encodeURIComponent(user);
export const defaultPreferences=():Preferences=>({density:'comfortable'});
export function decodePreferences(raw:string|null):Preferences{
 if(raw===null)return defaultPreferences();
 if(raw.length>1024)throw Error('Invalid saved preferences');
 const value=JSON.parse(raw);
 if(!value||typeof value!=='object'||Array.isArray(value)||!['comfortable','compact'].includes(value.density)||Object.keys(value).length!==1)throw Error('Invalid saved preferences');
 return {density:value.density};
}
