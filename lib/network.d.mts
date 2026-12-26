export function validateSourceUrl(value: unknown): string;
export function isPublicAddress(value: string): boolean;
export function fetchPublicSource(url: string, options?: {timeoutMs?:number}): Promise<{url:string;body:string}>;
