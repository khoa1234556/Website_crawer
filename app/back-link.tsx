import Link from 'next/link';
import type { ReactNode } from 'react';

export default function BackLink({href,children}:{href:string;children:ReactNode}) {
  return <Link className="back-link" href={href}><span className="back-link-icon" aria-hidden="true">←</span><span>{children}</span></Link>;
}
