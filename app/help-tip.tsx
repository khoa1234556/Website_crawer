'use client';
import { useId, useState, type ReactNode } from 'react';

export default function HelpTip({children}:{children:ReactNode}) {
  const id=useId();
  const [open,setOpen]=useState(false);
  return <span className={`help-tip${open?' is-open':''}`}>
    <button type="button" className="help-tip-button" aria-label="Xem hướng dẫn" aria-describedby={id} aria-expanded={open} onClick={()=>setOpen(value=>!value)} onKeyDown={event=>{if(event.key==='Escape'){setOpen(false);event.currentTarget.blur();}}}>?</button>
    <span id={id} role="tooltip" className="help-tip-content">{children}</span>
  </span>;
}
