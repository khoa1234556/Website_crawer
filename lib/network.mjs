import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import robotsParser from 'robots-parser';
import { setTimeout as delay } from 'node:timers/promises';

const AGENT = 'MarketNewsCrawler';
const lastRequests = new Map();
export function retryAfterDate(value, now=Date.now()) {
  const string=String(value ?? '').trim();
  let timestamp;
  if (/^\d+$/.test(string)) timestamp=now+Number(string)*1000;
  else timestamp=Date.parse(string);
  if (!Number.isFinite(timestamp) || timestamp<=now) timestamp=now+60000;
  return new Date(Math.min(timestamp,253402300799000)).toISOString();
}
export function validateSourceUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('URL không hợp lệ hoặc quá dài.');
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('URL không hợp lệ. Hãy nhập URL đầy đủ bắt đầu bằng http:// hoặc https://.'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('Chỉ chấp nhận URL HTTP(S) không có thông tin đăng nhập.');
  if (url.port || isIP(url.hostname.replace(/^\[|\]$/g,'')) || !url.hostname.includes('.') || /\.(local|localhost|internal)$/i.test(url.hostname)) throw new Error('Chỉ chấp nhận tên miền công khai trên cổng mặc định.');
  url.hash='';
  return url.toString();
}
export function isPublicAddress(address) {
  try {
    let ip=ipaddr.parse(address);
    if (ip.kind()==='ipv6' && ip.isIPv4MappedAddress()) ip=ip.toIPv4Address();
    if (ip.range() !== 'unicast') return false;
    if (ip.kind()==='ipv4') {
      const [a,b,c]=ip.octets;
      if (a===0 || a>=224 || (a===100 && b>=64 && b<=127) || (a===198 && (b===18 || b===19)) || (a===192 && b===0 && c===0)) return false;
    }
    return true;
  } catch { return false; }
}
export function abortable(promise,signal){
  if(signal.aborted)return Promise.reject(signal.reason);
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    promise.then(value=>{signal.removeEventListener('abort',abort);resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}
async function waitForHost(host,signal) {
  const now=Date.now(), at=Math.max(now,lastRequests.get(host) ?? now);
  lastRequests.set(host,at+1000);
  if(at>now) await delay(at-now,undefined,{signal});
}
async function requestOnce(url, maxBytes,signal) {
  const addresses=await abortable(lookup(url.hostname,{all:true,verbatim:true}),signal);
  if (!addresses.length || addresses.some(item=>!isPublicAddress(item.address))) throw new Error(`Tên miền ${url.hostname} trỏ tới địa chỉ không công khai hoặc không an toàn.`);
  const address=addresses[0];
  await waitForHost(url.hostname,signal);
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const transport=url.protocol==='https:'?https:http;
    const request=transport.get(url,{signal,family:address.family,autoSelectFamily:false,headers:{'User-Agent':`${AGENT}/1.0`,Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.1'},lookup:(_host,_options,callback)=>callback(null,address.address,address.family)},response=>{
      const parts=[]; let size=0;
      response.on('data',part=>{size+=part.length;if(size>maxBytes){request.destroy(new Error('Phản hồi vượt giới hạn dung lượng.'));return;}parts.push(part);});
      response.on('error',reject);
      response.on('end',()=>resolve({status:response.statusCode,headers:response.headers,body:Buffer.concat(parts).toString('utf8')}));
    });
    request.on('error',reject);
  });
}
async function fetchChecked(raw, allowedOrigin, maxBytes, allow,signal) {
  let url=new URL(validateSourceUrl(raw));
  for(let i=0;i<=4;i++) {
    if(url.origin!==allowedOrigin) throw new Error('Chuyển hướng sang origin khác bị từ chối. Hãy thêm trực tiếp URL chính thức của nguồn đó.');
    if(!allow(url.toString())) throw new Error('robots.txt không cho phép URL này hoặc URL chuyển hướng.');
    const response=await requestOnce(url,maxBytes,signal);
    if ([301,302,303,307,308].includes(response.status)) {
      if(!response.headers.location || i===4) throw new Error('Chuyển hướng không hợp lệ hoặc quá nhiều lần.');
      url=new URL(validateSourceUrl(new URL(response.headers.location,url).toString()));
      continue;
    }
    if(response.status===429) {
      const retryAfterAt=retryAfterDate(response.headers['retry-after']);
      const error=new Error(`Nguồn giới hạn truy cập (HTTP 429). Thử lại sau ${retryAfterAt}.`);
      error.retryAfterAt=retryAfterAt; throw error;
    }
    if([401,403].includes(response.status)) throw new Error(`Nguồn từ chối truy cập (HTTP ${response.status}); có thể cần đăng nhập, CAPTCHA hoặc quyền truy cập. Hãy dùng feed/API chính thức nếu có.`);
    if(response.status<200 || response.status>=300) throw new Error(`Nguồn trả HTTP ${response.status}.`);
    return {...response,url:url.toString()};
  }
  throw new Error('Quá nhiều chuyển hướng.');
}
export async function fetchPublicSource(raw,{timeoutMs=60000}={}) {
  if(!Number.isSafeInteger(timeoutMs) || timeoutMs<1 || timeoutMs>300000)throw new Error('Thời gian chờ không hợp lệ.');
  const signal=AbortSignal.timeout(timeoutMs);
  try{
  const url=new URL(validateSourceUrl(raw));
  const robotsUrl=new URL('/robots.txt',url.origin).toString();
  const robots=await fetchChecked(robotsUrl,url.origin,512_000,()=>true,signal);
  const rules=robotsParser(robots.url,robots.body);
  if(rules.isAllowed(url.toString(),AGENT)!==true) throw new Error('robots.txt không cho phép hoặc không xác định quyền thu thập URL này.');
  const result=await fetchChecked(url.toString(),url.origin,2_000_000,next=>rules.isAllowed(next,AGENT)===true,signal);
  return result;
  }catch(error){if(signal.aborted)throw new Error(`Kết nối nguồn quá thời gian cho phép (${timeoutMs/1000} giây).`,{cause:error});throw error;}
}
