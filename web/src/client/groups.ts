// SPDX-License-Identifier: AGPL-3.0-only
export type Groups={groups:{id:string;name:string}[];memberships:Record<string,string>};
export const emptyGroups=():Groups=>({groups:[],memberships:Object.create(null)});
const normal=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase();
const validId=(id:unknown):id is string=>typeof id==='string'&&id.length>0&&id.length<=512;
export function decodeGroups(raw:string|null):Groups{
  if(raw===null)return emptyGroups();
  const data=JSON.parse(raw);
  if(!data||!Array.isArray(data.groups)||data.groups.length>100||!data.memberships||typeof data.memberships!=='object'||Array.isArray(data.memberships))throw Error('Invalid saved groups.');
  let out=emptyGroups();
  for(const group of data.groups){if(!group||!validId(group.id))throw Error('Invalid group ID.');out=saveGroup(out,group.id,group.name);}
  if(out.groups.length!==data.groups.length)throw Error('Duplicate group ID.');
  const entries=Object.entries(data.memberships);
  if(entries.length>10000)throw Error('Too many saved memberships.');
  for(const [playlist,group] of entries){if(!validId(playlist)||!validId(group)||!out.groups.some(g=>g.id===group))throw Error('Invalid membership.');out.memberships[playlist]=group;}
  return out;
}
export function saveGroup(state:Groups,id:string,name:string):Groups{
  if(!validId(id)||typeof name!=='string'||!name.trim()||name.trim().length>80)throw Error('Use a group name of 1–80 characters.');
  name=name.trim();
  if(state.groups.some(g=>g.id!==id&&normal(g.name)===normal(name)))throw Error('A group with this name already exists.');
  const exists=state.groups.some(g=>g.id===id);
  if(!exists&&state.groups.length>=100)throw Error('Group limit reached.');
  return {...state,groups:exists?state.groups.map(g=>g.id===id?{id,name}:g):[...state.groups,{id,name}]};
}
export function moveGroup(state:Groups,id:string,delta:-1|1):Groups{
  const groups=[...state.groups],i=groups.findIndex(g=>g.id===id),j=i+delta;
  if(i<0||j<0||j>=groups.length)return state;
  [groups[i],groups[j]]=[groups[j]!,groups[i]!];return {...state,groups};
}
export function assignGroup(state:Groups,playlist:string,group:string):Groups{
  if(!validId(playlist)||group&&!state.groups.some(g=>g.id===group))throw Error('Invalid group selection.');
  const memberships=Object.assign(Object.create(null),state.memberships) as Record<string,string>;
  if(group){if(!Object.hasOwn(memberships,playlist)&&Object.keys(memberships).length>=10000)throw Error('Group membership limit reached.');memberships[playlist]=group;}
  else delete memberships[playlist];
  return {...state,memberships};
}
export function removeGroup(state:Groups,id:string):Groups{
  const memberships=Object.create(null) as Record<string,string>;
  for(const [playlist,group] of Object.entries(state.memberships))if(group!==id)memberships[playlist]=group;
  return {groups:state.groups.filter(g=>g.id!==id),memberships};
}
export const groupKey=(user:string)=>'primuse.web.groups.v1.'+encodeURIComponent(user);
