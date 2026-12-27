// SPDX-License-Identifier: AGPL-3.0-only
export class ApiError extends Error {
  constructor(readonly status:number,message:string){super(message);}
}
export async function request<T>(path:string,init:RequestInit = {}):Promise<T>{
  const response=await fetch('/api/'+path,{...init,credentials:'same-origin'});
  if(!response.ok){
    const data=await response.json().catch(()=>null);
    throw new ApiError(response.status,typeof data?.error==='string'?data.error:'Request failed');
  }
  return response.json() as Promise<T>;
}
export const mediaURL=(kind:'stream'|'cover',id:string)=>'/api/'+kind+'?'+new URLSearchParams({id});
