// SPDX-License-Identifier: AGPL-3.0-only
export type Direction='left'|'right'|'up'|'down';
export type Bounds={left:number;right:number;top:number;bottom:number};
export function directionFor(key:string,keyCode=0):Direction|null{
  switch(key){
    case 'ArrowLeft':case 'Left':return 'left';
    case 'ArrowRight':case 'Right':return 'right';
    case 'ArrowUp':case 'Up':return 'up';
    case 'ArrowDown':case 'Down':return 'down';
    default:if(key===''||key==='Unidentified')return ({37:'left',38:'up',39:'right',40:'down'} as Record<number,Direction>)[keyCode]??null;return null;
  }
}
// Prefer candidates whose perpendicular projection overlaps the current item,
// and then the shortest directional distance. Never wrap across a screen edge.
export function nearest<T>(origin:Bounds,candidates:readonly {value:T;bounds:Bounds}[],direction:Direction):T|null{
  const vertical=direction==='up'||direction==='down',sign=direction==='up'||direction==='left'?-1:1;
  const main=(r:Bounds)=>vertical?[r.top,r.bottom]:[r.left,r.right];
  const cross=(r:Bounds)=>vertical?[r.left,r.right]:[r.top,r.bottom];
  const [o0,o1]=main(origin),[p0,p1]=cross(origin);
  let best:T|null=null,bestScore=Infinity;
  for(const {value,bounds} of candidates){
    const [a,b]=main(bounds),[c,d]=cross(bounds);
    const forward=sign*((a+b-o0-o1)/2);
    if(forward<=1)continue;
    const gap=Math.max(0,sign>0?a-o1:o0-b);
    const crossGap=Math.max(0,c-p1,p0-d);
    const crossCenter=Math.abs((c+d-p0-p1)/2);
    const score=gap+forward*.15+crossCenter*.35+crossGap*3+(crossGap>0?12:0);
    if(score<bestScore){bestScore=score;best=value;}
  }
  return best;
}
export function useNativeArrows(kind:string,direction:Direction){
  const horizontal=direction==='left'||direction==='right';
  return kind==='textarea'||kind==='contenteditable'||(kind==='text'&&horizontal)||(kind==='range'&&horizontal)||(kind==='select'&&!horizontal);
}
