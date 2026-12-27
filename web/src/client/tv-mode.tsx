// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useState} from 'react';
import {directionFor,nearest,useNativeArrows} from './spatial-navigation.ts';
import './tv.css';
const KEY='primuse.web.tv-mode';
const selector='button,input,select,textarea,a[href],summary,[tabindex],[contenteditable="true"]';
function scope():ParentNode{
  // The most recently opened modal owns the remote; do not focus the page beneath it.
  const dialogs=document.querySelectorAll('dialog[open],[role="dialog"]');
  return dialogs.length?dialogs[dialogs.length-1]:document;
}
function controls(root:ParentNode){
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(el=>{
    const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
    return el.tabIndex>=0&&rect.width>0&&rect.height>0&&style.visibility==='visible'&&!el.matches(':disabled,[aria-disabled="true"]')&&!el.closest('[inert],[aria-hidden="true"]');
  });
}
function focus(el:HTMLElement){
  try{el.focus({preventScroll:true});el.scrollIntoView({block:'nearest',inline:'nearest'});}catch{el.focus();}
}
function kind(el:Element|null){
  if(el instanceof HTMLTextAreaElement)return 'textarea';
  if(el instanceof HTMLSelectElement)return 'select';
  if(el instanceof HTMLInputElement){
    if(el.type==='range')return 'range';
    if(['text','search','password','email','url','tel','number'].includes(el.type))return 'text';
  }
  if(el instanceof HTMLElement&&el.isContentEditable)return 'contenteditable';
  return '';
}
export function useTvMode(){
  const [enabled,setEnabled]=useState(()=>{
    const explicit=new URLSearchParams(location.search).get('tv');
    if(explicit==='1'||explicit==='0')return explicit==='1';
    try{return localStorage.getItem(KEY)==='1';}catch{return false;}
  });
  useEffect(()=>{
    try{localStorage.setItem(KEY,enabled?'1':'0');}catch{}
    if(!enabled){delete document.documentElement.dataset.tvMode;return;}
    document.documentElement.dataset.tvMode='true';
    function keydown(event:KeyboardEvent){
      if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing)return;
      const root=scope(),items=controls(root),active=document.activeElement;
      const back=event.key==='Escape'||event.key==='BrowserBack'||event.key==='GoBack'||event.key==='Back';
      if(back){
        // Native dialog Escape is handled by its existing cancel event.
        if(root instanceof HTMLDialogElement&&event.key==='Escape')return;
        const control=root.querySelector<HTMLElement>('[data-tv-back]');
        if(control&&!control.matches(':disabled')){event.preventDefault();control.click();}
        else if(root instanceof HTMLDialogElement){event.preventDefault();root.dispatchEvent(new Event('cancel',{cancelable:true}));}
        return;
      }
      const direction=directionFor(event.key,event.keyCode);
      if(!direction||useNativeArrows(kind(active),direction))return;
      event.preventDefault();
      if(!(active instanceof HTMLElement)||!items.includes(active)){if(items.length)focus(items[0]);return;}
      const next=nearest(active.getBoundingClientRect(),items.filter(el=>el!==active).map(el=>({value:el,bounds:el.getBoundingClientRect()})),direction);
      if(next)focus(next);
    }
    document.addEventListener('keydown',keydown);
    return()=>{document.removeEventListener('keydown',keydown);delete document.documentElement.dataset.tvMode;};
  },[enabled]);
  return {enabled,toggle:()=>setEnabled(x=>!x)};
}
export function TvModeButton({enabled,toggle}:{enabled:boolean;toggle:()=>void}){
  return <button type="button" className="tv-mode-button" aria-pressed={enabled} onClick={toggle}>TV mode: {enabled?'On':'Off'}</button>;
}
