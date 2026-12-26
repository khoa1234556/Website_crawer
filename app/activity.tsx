type Props={label:string;value?:number;total?:number;active?:boolean;compact?:boolean};
export default function Activity({label,value,total,active=true,compact=false}:Props){
 const measured=Number.isFinite(value) && Number.isFinite(total) && (total ?? 0)>0;
 const current=measured?Math.max(0,Math.min(value!,total!)):undefined;
 return <div className={`activity${compact?' activity-compact':''}`}>
  <span className="activity-label">{active && <span className="activity-spinner" aria-hidden="true"/>}{label}</span>
  <progress className="activity-bar" aria-label={label} {...(measured?{value:current,max:total}: {})}/>
 </div>;
}
