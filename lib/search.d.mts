export class SearchInputError extends Error {}
export function searchArticles(db: any, client: any, input: unknown): Promise<{mode:string;total?:number;results:any[]}>;
