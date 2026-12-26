import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { Parser as HtmlParser } from 'htmlparser2';

const parser = new XMLParser({ignoreAttributes:false,attributeNamePrefix:'@_',parseTagValue:false,trimValues:true});
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
function textValue(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return value && typeof value === 'object' ? String(value['#text'] ?? '') : '';
}
export function canonicalUrl(value, base) {
  const url = new URL(value, base);
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('URL bài viết không hợp lệ.');
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (/^utm_/i.test(key) || /^(fbclid|gclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  return url.toString();
}
function plainText(html) {
  let output = '', ignored = 0;
  const parser = new HtmlParser({
    onopentag(name) { if (ignored || ['script','style','noscript','template'].includes(name)) ignored++; else if (name === 'br') output += '\n'; },
    ontext(value) { if (!ignored) output += value; },
    onclosetag(name) { if (ignored) ignored--; else if (['p','div','li','h1','h2','h3'].includes(name)) output += '\n'; },
  }, {decodeEntities:true});
  parser.end(html);
  return output.replace(/[\t\r ]+/g,' ').replace(/\n\s*\n+/g,'\n\n').trim();
}
function date(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
export function parseFeed(xml, baseUrl, {onInvalid=()=>{}}={}) {
  if (typeof xml !== 'string' || Buffer.byteLength(xml) > 2_000_000) throw new Error('Feed vượt giới hạn dung lượng.');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Feed chứa DTD hoặc entity không được phép.');
  if (XMLValidator.validate(xml) !== true) throw new Error('Feed XML không hợp lệ.');
  const document = parser.parse(xml);
  const atom = Boolean(document.feed);
  const feed = atom ? document.feed : document.rss?.channel;
  if (!feed) throw new Error('Không nhận diện được RSS hoặc Atom.');
  return list(atom ? feed.entry : feed.item).flatMap((item,index) => {
    try {
    const links = list(item.link);
    const href = atom ? links.find(link => typeof link === 'object' && (!link['@_rel'] || link['@_rel'] === 'alternate'))?.['@_href'] : textValue(item.link);
    if (!href) throw new Error('Mục trong feed thiếu URL.');
    const full = atom ? textValue(item.content) : textValue(item['content:encoded']);
    const summary = atom ? textValue(item.summary) : textValue(item.description);
    return [{url:canonicalUrl(href,baseUrl),title:plainText(textValue(item.title)) || '(Không có tiêu đề)',content:plainText(full || summary),contentKind:full ? 'full' : 'summary',publishedAt:date(textValue(atom ? item.published : item.pubDate)),externalId:textValue(atom ? item.id : item.guid) || null}];
    } catch(error) {onInvalid(`Mục RSS ${index+1}: ${error.message}`);return [];}
  });
}
