import test from 'node:test';
import assert from 'node:assert/strict';
import { sortSources } from '../app/source-sort.mjs';

const sources=[
  {id:1,name:'Báo Z',url:'https://z.example',kind:'rss',paused:0,last_status:'error',last_crawled_at:'2026-01-01T10:00:00.000Z'},
  {id:2,name:'Báo A',url:'https://a.example',kind:'article',paused:1,last_status:null,last_crawled_at:null},
  {id:3,name:'Báo B',url:'https://b.example',kind:'fixture-rss',paused:0,last_status:'running',last_crawled_at:'2026-02-01T10:00:00.000Z'},
];
const ids=rows=>rows.map(source=>source.id);
test('sắp xếp nguồn và loại theo thứ tự hiển thị, không thay đổi danh sách gốc',()=>{
  assert.deepEqual(ids(sortSources(sources,'source','asc')),[2,3,1]);
  assert.deepEqual(ids(sortSources(sources,'source','desc')),[1,3,2]);
  assert.deepEqual(ids(sortSources(sources,'kind','asc')),[2,3,1]);
  assert.deepEqual(ids(sources),[1,2,3]);
});
test('sắp xếp trạng thái và ngày, giữ nguồn chưa thu thập ở cuối',()=>{
  assert.deepEqual(ids(sortSources(sources,'status','asc')),[3,1,2]);
  assert.deepEqual(ids(sortSources(sources,'last_crawled_at','asc')),[1,3,2]);
  assert.deepEqual(ids(sortSources(sources,'last_crawled_at','desc')),[3,1,2]);
  assert.deepEqual(ids(sortSources(sources,null)),[3,2,1]);
});
