import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFeed, canonicalUrl } from '../lib/rss.mjs';

test('đọc RSS fixture, phân biệt toàn văn và tóm tắt',()=>{
 const articles=parseFeed(readFileSync(new URL('../fixtures/feed.xml',import.meta.url),'utf8'),'https://example.com/feed');
 assert.equal(articles.length,2); assert.equal(articles[0].url,'https://example.com/thi-truong/1');
 assert.equal(articles[0].contentKind,'full'); assert.equal(articles[1].contentKind,'summary');
 assert.equal(articles[0].publishedAt,'2026-01-01T00:00:00.000Z');
 assert.match(articles[0].content,/Nông dân/);
});
test('đọc Atom và bỏ mã HTML không an toàn',()=>{
 const xml=`<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>abc</id><title>Tin mới</title><link href="/bai?id=2&amp;utm_source=x"/><summary type="html">&lt;p&gt;Nội dung&lt;/p&gt;&lt;script&gt;bad()&lt;/script&gt;</summary><published>không rõ</published></entry></feed>`;
 const [article]=parseFeed(xml,'https://example.com/feed');
 assert.equal(article.url,'https://example.com/bai?id=2'); assert.equal(article.publishedAt,null);
 assert.equal(article.content,'Nội dung'); assert.equal(article.externalId,'abc');
});
test('ngày cập nhật Atom không thay thế ngày đăng bị thiếu',()=>{
 const xml='<feed><entry><id>1</id><title>Tin</title><link href="/a"/><updated>2020-01-01T00:00:00Z</updated></entry></feed>';
 assert.equal(parseFeed(xml,'https://example.com/feed')[0].publishedAt,null);
});
test('không chấp nhận DTD và URL không phải HTTP',()=>{
 assert.throws(()=>parseFeed('<!DOCTYPE rss><rss/>','https://example.com'),/DTD/);
 assert.throws(()=>canonicalUrl('file:///etc/passwd','https://example.com'));
});
test('bỏ qua mục thiếu URL và tiếp tục đọc các liên kết hợp lệ',()=>{
 const errors=[];
 const xml='<rss><channel><item><title>Không link</title></item><item><link>https://example.com/a</link></item></channel></rss>';
 const result=parseFeed(xml,'https://example.com/feed',{onInvalid:message=>errors.push(message)});
 assert.equal(result.length,1);assert.match(errors[0],/thiếu URL/);
});
