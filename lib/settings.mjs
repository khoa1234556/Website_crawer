export const RETENTION_DAYS=[7,14,21,30];
export const DEFAULT_CRAWL_TIMEOUT_SECONDS=60;
export const MIN_CRAWL_TIMEOUT_SECONDS=5;
export const MAX_CRAWL_TIMEOUT_SECONDS=300;
export const DEFAULT_CRAWL_MAX_AGE_DAYS=30;
export function validCrawlMaxAge(value){return Number.isInteger(value) && value>=0 && value<=3650;}
export function validCrawlTimeout(value){return Number.isInteger(value) && value>=MIN_CRAWL_TIMEOUT_SECONDS && value<=MAX_CRAWL_TIMEOUT_SECONDS;}
export function getSetting(db,key,fallback=''){return db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? fallback;}
export function setSetting(db,key,value){db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,String(value));}
export function readSettings(db){
 const retention=Number(getSetting(db,'retention_days','0'));
 const crawlTimeoutSeconds=Number(getSetting(db,'crawl_timeout_seconds',String(DEFAULT_CRAWL_TIMEOUT_SECONDS)));
 const crawlMaxAgeDays=Number(getSetting(db,'crawl_max_age_days',String(DEFAULT_CRAWL_MAX_AGE_DAYS)));
 return {retentionDays:RETENTION_DAYS.includes(retention)?retention:0,theme:getSetting(db,'theme','system'),chatModel:getSetting(db,'chat_default_model',process.env.OLLAMA_CHAT_MODEL || 'qwen3:0.6b'),crawlTimeoutSeconds:validCrawlTimeout(crawlTimeoutSeconds)?crawlTimeoutSeconds:DEFAULT_CRAWL_TIMEOUT_SECONDS,crawlMaxAgeDays:validCrawlMaxAge(crawlMaxAgeDays)?crawlMaxAgeDays:DEFAULT_CRAWL_MAX_AGE_DAYS};
}
