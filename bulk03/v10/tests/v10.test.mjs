import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
test('CI template is branch restricted and read only',async()=>{const s=await readFile(new URL('ci/bulk03-research-tests.yml',root),'utf8');assert.match(s,/branches: \[bulk03-research-test\]/);assert.match(s,/contents: read/);assert.match(s,/persist-credentials: false/);assert.match(s,/run: npm test/);assert.doesNotMatch(s,/schedule:|secrets\.|wrangler|deploy|scan:github/);});
test('package contains no enabled workflow or default wrangler configuration',async()=>{const files=await readdir(new URL('.github/workflows/',root)).catch(e=>{if(e.code==='ENOENT')return [];throw e;});assert.ok(files.every(f=>f.endsWith('.disabled')));assert.ok(!(await readdir(root)).some(f=>/^wrangler\.(toml|jsonc?)$/.test(f)));});
