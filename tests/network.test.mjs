import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSourceUrl, isPublicAddress, fetchPublicSource, retryAfterDate, abortable } from '../lib/network.mjs';
import { parseArticle } from '../lib/article.mjs';

test('kiểm tra URL, chặn IP và cổng nội bộ',()=>{
 for(const value of ['http://127.0.0.1/a','http://[::1]/','http://localhost/','http://internal.local/','http://example.com:8080/','file:///a','https://user:password@example.com/']) assert.throws(()=>validateSourceUrl(value));
 assert.equal(validateSourceUrl('https://example.com/bai#x'),'https://example.com/bai');
 for(const value of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','100.64.0.1','::1','::ffff:127.0.0.1','fe80::1','fc00::1']) assert.equal(isPublicAddress(value),false,value);
 assert.equal(isPublicAddress('8.8.8.8'),true);
 assert.equal(isPublicAddress('192.0.66.108'),true);
});
test('không gửi request tới địa chỉ loopback',async()=>{
 await assert.rejects(fetchPublicSource('http://127.0.0.1/a'));
});
test('thời hạn chờ dừng thao tác chưa hoàn tất và từ chối giá trị không hợp lệ',async()=>{
 const controller=new AbortController();
 const pending=abortable(new Promise(()=>{}),controller.signal);
 controller.abort(new Error('Hết thời gian'));
 await assert.rejects(pending,/Hết thời gian/);
 await assert.rejects(fetchPublicSource('https://example.com',{timeoutMs:0}),/không hợp lệ/);
 await assert.rejects(fetchPublicSource('https://example.com',{timeoutMs:300001}),/không hợp lệ/);
});
test('tính thời điểm đợi khi nguồn trả Retry-After',()=>{
 const now=Date.parse('2026-01-01T00:00:00Z');
 assert.equal(retryAfterDate('120',now),'2026-01-01T00:02:00.000Z');
 assert.equal(retryAfterDate(null,now),'2026-01-01T00:01:00.000Z');
});
test('trích xuất văn bản bài viết, không thực thi script',()=>{
 const html=`<html><head><title>Bản tin thị trường</title><meta property="article:published_time" content="2026-01-01T00:00:00Z"></head><body><article><h1>Bản tin thị trường</h1><p>${'Giá cà phê tăng vì nguồn cung giảm. '.repeat(20)}</p><script>throw new Error('không chạy')</script></article></body></html>`;
 const article=parseArticle(html,'https://example.com/bai');
 assert.match(article.content,/Giá cà phê/); assert.doesNotMatch(article.content,/không chạy/);
 assert.equal(article.publishedAt,'2026-01-01T00:00:00.000Z');
});
