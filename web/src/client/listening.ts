// SPDX-License-Identifier: AGPL-3.0-only
// Count real playback intervals, excluding seeks, stalls, pauses and discontinuities.
export type Listening={id:string;playId:string;startedAt:number;seconds:number;lastPosition:number|null;lastClock:number|null;submitted:boolean};
export function newListening(id:string,playId:string,startedAt:number):Listening {
  return {id,playId,startedAt,seconds:0,lastPosition:null,lastClock:null,submitted:false};
}
export function resetSample(state:Listening){state.lastPosition=null;state.lastClock=null;}
export function sample(state:Listening,position:number,clock:number,duration:number,rate=1):boolean {
  if(state.submitted||!Number.isFinite(position)||!Number.isFinite(clock)||!Number.isFinite(rate)||rate<=0)return false;
  if(state.lastPosition!==null&&state.lastClock!==null){
    const delta=position-state.lastPosition,elapsed=(clock-state.lastClock)/1000;
    if(delta>0&&elapsed>0&&elapsed<=5&&delta<=elapsed*rate+0.35)state.seconds+=Math.min(delta/rate,elapsed);
  }
  state.lastPosition=position;state.lastClock=clock;
  if(!Number.isFinite(duration)||duration<=30||state.seconds<Math.min(duration/2,240))return false;
  state.submitted=true;return true;
}
