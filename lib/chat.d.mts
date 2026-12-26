export function defaultChatModel(db?: any): string;
export function listChatModels(options?:object): Promise<string[]>;
export function answerQuestion(options:object): Promise<{answer:string; sources:any[]; model:string}>;
export function streamAnswer(options:object): Promise<void>;
