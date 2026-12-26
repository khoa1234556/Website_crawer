import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

test('nhiều tiến trình có thể cùng mở cơ sở dữ liệu mới', async () => {
  const dir=mkdtempSync(join(tmpdir(),'market-migration-'));
  try {
    const script=`await import(${JSON.stringify(pathToFileURL(resolve('lib/db.mjs')).href)})`;
    const run=()=>new Promise((resolveProcess,reject)=>{
      const child=spawn(process.execPath,['--input-type=module','-e',script],{cwd:dir});
      let errors=''; child.stderr.on('data',chunk=>errors+=chunk);
      child.on('error',reject); child.on('exit',code=>resolveProcess({code,errors}));
    });
    const results=await Promise.all([run(),run(),run(),run()]);
    for(const result of results) assert.equal(result.code,0,result.errors);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
