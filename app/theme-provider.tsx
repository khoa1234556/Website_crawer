'use client';
import { useEffect } from 'react';

export default function ThemeProvider(){
 useEffect(()=>{
  const media=window.matchMedia('(prefers-color-scheme: dark)');let selected='system';let active=true;
  function apply(){document.documentElement.dataset.theme=selected==='system'?(media.matches?'dark':'light'):selected;}
  function change(event:Event){selected=(event as CustomEvent<string>).detail;apply();}
  media.addEventListener('change',apply);window.addEventListener('market-theme',change);
  void fetch('/api/settings?view=appearance',{cache:'no-store'}).then(response=>response.json()).then(data=>{if(active){selected=['light','dark','system'].includes(data.theme)?data.theme:'system';apply();}}).catch(()=>apply());
  return()=>{active=false;media.removeEventListener('change',apply);window.removeEventListener('market-theme',change);};
 },[]);
 return null;
}
