import { resolve } from 'node:path';
export const DATA_DIR=resolve(process.env.MARKET_DATA_DIR || 'data');
