export default function TableDate({value,empty='Không rõ',inline=false}:{value:string|null|undefined;empty?:string;inline?:boolean}) {
  if(!value)return <>{empty}</>;
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return <>{value}</>;
  const time=date.toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const day=date.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric'});
  return <time dateTime={date.toISOString()} className={inline?'table-date table-date-inline':'table-date'}><span>{time}</span>{inline && <span aria-hidden="true"> · </span>}<span>{day}</span></time>;
}
