type SortableSource = {id:number;name:string;url:string;kind:string;paused:number;last_status:string|null;last_crawled_at:string|null};
export function sourceStatus(source:SortableSource):string;
export function sourceKind(source:SortableSource):string;
export function sortSources<T extends SortableSource>(sources:T[],column:string|null,direction?:string):T[];
