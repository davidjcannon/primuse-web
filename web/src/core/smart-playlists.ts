// SPDX-License-Identifier: AGPL-3.0-only
// Bounded subset of Navidrome's .nsp format; no remote mutations.
export const fields={
 title:'text',artist:'text',album:'text',genre:'text',year:'number',
 playCount:'number',rating:'number',loved:'boolean',dateAdded:'days',lastPlayed:'days',playlist:'playlist'
} as const;
export type Field=keyof typeof fields;
export const sortFields=['title','artist','album','year','playCount','rating','dateAdded','lastPlayed','random'] as const;
export type Rule={field:Field;operator:string;value:string};
export type Draft={name:string;match:'all'|'any';rules:Rule[];sort:string;order:'asc'|'desc';limit:string};
const operators={
 text:['contains','notContains','is','isNot','startsWith','endsWith'],
 number:['is','isNot','gt','lt'],
 boolean:['is','isNot'],
 days:['inTheLast','notInTheLast'],
 playlist:['inPlaylist','notInPlaylist']
} as const;
export const options=(field:Field):readonly string[]=>operators[fields[field]];
export const newRule=(field:Field='genre'):Rule=>({field,operator:options(field)[0],value:field==='loved'?'true':''});
export const initialDraft=():Draft=>({name:'',match:'all',rules:[newRule()],sort:'title',order:'asc',limit:'100'});
const own=(o:object,key:string)=>Object.hasOwn(o,key);
export function compile(draft:Draft){
 const name=draft.name.trim();
 if(!name||name.length>160||/[\x00-\x1f]/.test(name))throw Error('Enter a playlist name (1–160 characters).');
 if(draft.match!=='all'&&draft.match!=='any')throw Error('Invalid match mode.');
 if(draft.rules.length<1||draft.rules.length>20)throw Error('Use 1–20 rules.');
 const rules=draft.rules.map((rule,i)=>{
  if(!own(fields,rule.field)||!options(rule.field).includes(rule.operator))throw Error('Unsupported rule '+(i+1)+'.');
  const value=rule.value.trim(),kind=fields[rule.field];
  if(!value||value.length>256||/[\x00-\x1f]/.test(value))throw Error('Enter a valid value for rule '+(i+1)+'.');
  let converted:string|boolean|number=value;
  if(kind==='boolean'){
   if(value!=='true'&&value!=='false')throw Error('Choose true or false.');
   converted=value==='true';
  }else if(kind==='number'||kind==='days'){
   if(!/^\d+$/.test(value))throw Error('Rule '+(i+1)+' requires a whole nonnegative number.');
   const n=Number(value),max=kind==='days'?36500:rule.field==='rating'?5:rule.field==='year'?9999:1000000000;
   if(!Number.isSafeInteger(n)||n>max||(kind==='days'&&n===0))throw Error('Rule '+(i+1)+' is outside the allowed range.');
   converted=n;
  }
  return {[rule.operator]:{[kind==='playlist'?'id':rule.field]:converted}};
 });
 if(!(sortFields as readonly string[]).includes(draft.sort)||!['asc','desc'].includes(draft.order))throw Error('Invalid sorting.');
 const limit=Number(draft.limit);
 if(!/^\d+$/.test(draft.limit)||!Number.isInteger(limit)||limit<1||limit>5000)throw Error('Limit must be 1–5,000 tracks.');
 return {name,[draft.match]:rules,sort:draft.sort,order:draft.order,limit};
}
export function filename(name:string){
 const clean=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(0,120);
 return (clean&&!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean)?clean:'smart-playlist')+'.nsp';
}
