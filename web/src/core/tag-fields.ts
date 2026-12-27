// SPDX-License-Identifier: AGPL-3.0-only
export const tagLabels={
 title:'Title',artist:'Artist',album:'Album',albumArtist:'Album artist',date:'Date / year',comment:'Comment',genres:'Genres',
 composer:'Composer',grouping:'Grouping',copyright:'Copyright',trackNumber:'Track number',discNumber:'Disc number',bpm:'BPM'
} as const;
export type Field=keyof typeof tagLabels;
export const fields=Object.keys(tagLabels) as Field[];
export type Values=Record<Field,string[]>;
export type CustomTag={name:string;values:string[]};
const reserved=new Set(['TITLE','ARTIST','ALBUM','ALBUMARTIST','DATE','YEAR','COMMENT','GENRE','GENRES','COMPOSER','GROUPING','COPYRIGHT','TRACK','TRACKNUMBER','TRACKTOTAL','TOTALTRACKS','DISC','DISCNUMBER','DISCTOTAL','TOTALDISCS','BPM','LYRICS','ARTWORK','COVER','COVERART']);
export function customName(value:unknown):string{
 if(typeof value!=='string'||value.length>64||value!==value.trim()||! /^[A-Za-z][A-Za-z0-9 _.-]{0,63}$/.test(value))throw Error('Use a tag name of 1–64 letters, digits, spaces, dots, underscores or hyphens, starting with a letter.');
 const name=value.toUpperCase(),alias=name.replace(/[ _.-]/g,'');
 if(reserved.has(alias)||alias.startsWith('ITUN'))throw Error('This name is reserved for a standard or playback-critical tag.');
 return name;
}
export function normalizedField(field:Field,values:string[]):string[]{
 if(!['trackNumber','discNumber','bpm'].includes(field))return values;
 if(!values.length)return [];
 if(values.length!==1)throw Error('Enter one numeric value.');
 const value=values[0];
 if(field==='bpm'){
  if(!/^\d{1,5}$/.test(value)||Number(value)<1||Number(value)>65535)throw Error('BPM must be a whole number from 1 to 65,535.');
  return [String(Number(value))];
 }
 if(!/^\d{1,5}(?:\/\d{1,5})?$/.test(value))throw Error('Enter a number or number/total, such as 3/12.');
 const [number,total=0]=value.split('/').map(Number);
 if(number<1||number>65535||total>65535||(total!==0&&total<number))throw Error('Track/disc number or total is out of range.');
 return [total?number+'/'+total:String(number)];
}
