import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { groupTrending, readTrending, topicForArticles } from '../lib/trending.mjs';

test('gom bài theo vector, đếm nguồn khác nhau và bỏ vector lỗi',()=>{
 const articles=[
  {id:1,title:'Giá cà phê tăng',content:'',eventAt:'2026-01-02T00:00:00Z',source_ids:'1,2',sources:'A, B'},
  {id:2,title:'Cà phê tiếp tục tăng',content:'',eventAt:'2026-01-01T00:00:00Z',source_ids:'2,3',sources:'B, C'},
  {id:3,title:'Bóng đá Việt Nam',content:'',eventAt:'2025-12-31T00:00:00Z',source_ids:'4',sources:'D'},
  {id:4,title:'Thiếu vector',content:'',eventAt:'2025-12-30T00:00:00Z',source_ids:'5',sources:'E'},
 ];
 const points=[{payload:{articleId:1},vector:[1,0]},{payload:{articleId:2},vector:[0.99,0.01]},{payload:{articleId:3},vector:[0,1]},{payload:{articleId:4},vector:[0,0]}];
 const result=groupTrending(articles,points);
 assert.equal(result.missingVectors,1);assert.deepEqual(result.groups.map(group=>group.count),[2,1]);assert.equal(result.groups[0].sourceCount,3);assert.equal(result.groups[0].topic,'cà phê');assert.equal(result.groups[1].topic,'Chưa xác định');
});

test('chọn chủ đề SpaceX từ các tiêu đề liên quan',()=>{
 const titles=[
  "Vì sao cú bắt kép Starship được ví như 'Chén Thánh' ngành tên lửa?",
  "Bước đột phá của SpaceX trên đường đến 'chén thánh của ngành tên lửa'",
  'SpaceX lập kỳ tích thu hồi thành công cả hai tầng tên lửa Starship sau khi phóng',
  'SpaceX lập kỳ tích lần đầu bắt thành công cả hai tầng tên lửa Starship',
  'SpaceX thu hồi thành công tầng đẩy Starship, chờ cú bắt kép lịch sử',
  'SpaceX hoãn phóng tên lửa lớn nhất thế giới vì rò rỉ nhiên liệu',
 ];
 assert.equal(topicForArticles(titles.map(title=>({title}))),'SpaceX');
});

test('chuẩn hóa từ và đếm theo tiêu đề, ưu tiên tên riêng và cụm dài khi hòa',()=>{
 assert.equal(topicForArticles([{title:'Cà phê cà phê tăng'},{title:'CA PHE giảm'}]),'Cà phê');
 assert.equal(topicForArticles([{title:'SpaceX và Starship'},{title:'spacex cùng STARSHIP'}]),'SpaceX');
 assert.equal(topicForArticles([{title:'giá cà phê'},{title:'cà phê tăng'}]),'cà phê');
 assert.equal(topicForArticles([{title:'Chén thánh SpaceX'},{title:'thành công SpaceX'},{title:'thành tựu SpaceX'}]),'SpaceX');
 assert.equal(topicForArticles([{title:'Cà phê cà phê'},{title:'Giá vàng'}]),'Chưa xác định');
 assert.equal(topicForArticles([{title:'SpaceX phóng tên lửa'}]),'Chưa xác định');
});

test('chủ đề ưu tiên cụm có ý nghĩa từ các tiêu đề thực tế',()=>{
 const topic=titles=>topicForArticles(titles.map(title=>({title})));
 assert.equal(topic(['So sánh giá vé máy bay của một số hãng những ngày cao điểm Tết Đinh Mùi 2027','Vé máy bay Tết cao nhất 3,5 triệu, thấp nhất 49.000 đồng']),'vé máy bay');
 assert.equal(topic(['Hoa Đà Lạt tìm không gian phát triển mới',"'Đấu giá ngược' hoa Đà Lạt theo kiểu sàn hoa Hà Lan: Đề xuất làm ngay, không chờ"]),'Hoa Đà Lạt');
 assert.equal(topic(["Cựu Tổng giám đốc VTM 'lũng đoạn' hai đầu, nhận hối lộ hơn 62 tỉ đồng",'Hôm nay xét xử cựu phó chủ tịch tỉnh Lào Cai và nhiều cựu lãnh đạo ngành thép','Những cựu lãnh đạo liên tiếp ra tòa trong hai đại án ngành thép']),'ngành thép');
});

test('lọc theo ngày đăng, dùng ngày phát hiện nếu thiếu, không tính trùng và báo bài thiếu chỉ mục',async()=>{
 const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE articles(id INTEGER PRIMARY KEY,title TEXT,url TEXT,content TEXT,published_at TEXT,first_seen_at TEXT,index_status TEXT);
 CREATE TABLE sources(id INTEGER PRIMARY KEY,name TEXT);CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER);CREATE TABLE settings(key TEXT,value TEXT);
 INSERT INTO sources VALUES(1,'A'),(2,'B');INSERT INTO settings VALUES('embedding_model','model');
 INSERT INTO articles VALUES(1,'Bài 1','https://example.com/1','x','2026-01-07T11:30:00Z','2026-01-07T11:40:00Z','indexed'),(2,'Bài 2','https://example.com/2','x',NULL,'2026-01-07T11:00:00Z','indexed'),(3,'Bài 3','https://example.com/3','x','2026-01-05T12:00:00Z','2026-01-07T11:50:00Z','indexed'),(4,'Bài 4','https://example.com/4','x','2026-01-07T11:45:00Z','2026-01-07T11:50:00Z','pending'),(5,'Bài tương lai','https://example.com/5','x','2026-01-07T13:00:00Z','2026-01-07T11:00:00Z','indexed');
 INSERT INTO article_sources VALUES(1,1),(1,2),(2,1);`);
 const vector={model:'model',articleVectors:async ids=>ids.map(id=>({payload:{articleId:id},vector:[1,0]}))};
 try{
  const result=await readTrending(db,vector,{window:'hour',now:Date.parse('2026-01-07T12:00:00Z')});
  assert.equal(result.total,3);assert.equal(result.grouped,2);assert.equal(result.unavailable,1);assert.equal(result.groups[0].count,2);assert.equal(result.groups[0].sourceCount,2);assert.equal(result.groups[0].articles.find(a=>a.id===2).dateFallback,true);
  const other=await readTrending(db,{...vector,model:'different'},{window:'hour',now:Date.parse('2026-01-07T12:00:00Z')});assert.equal(other.unavailable,3);
  const monthly=await readTrending(db,vector,{window:'month',now:Date.parse('2026-01-07T12:00:00Z')});
  assert.equal(monthly.from,'2025-12-08T12:00:00.000Z');assert.equal(monthly.total,4);
  const defaultWindow=await readTrending(db,vector,{now:Date.parse('2026-01-07T12:00:00Z')});
  assert.equal(defaultWindow.window,'week');assert.equal(defaultWindow.from,'2025-12-31T12:00:00.000Z');
  await assert.rejects(readTrending(db,vector,{window:'year'}),/không hợp lệ/);
 }finally{db.close();}
});
