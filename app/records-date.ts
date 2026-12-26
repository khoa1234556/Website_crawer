export function formatRecordDate(value:string|null|undefined):string {
  if (!value) return 'Không rõ';
  const date=new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN');
}
