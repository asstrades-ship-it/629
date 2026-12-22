import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import assert from 'node:assert/strict';

const outfile='src/worker/production-entry.mjs';
const result=await build({
 entryPoints:['src/worker/production-entry.source.mjs'],
 bundle:true,
 format:'esm',
 platform:'browser',
 target:'es2022',
 outfile,
 write:false
});
const bundled=readFileSync(outfile,'utf8');
assert.equal(result.outputFiles.length,1);
assert.equal(result.outputFiles[0].text,bundled,'Production Worker bundle is stale; run npm run build:worker.');
assert.doesNotMatch(bundled,/^import\s/m,'Production Worker must be a self-contained module.');
console.log('Production Worker bundle is current. SHA-256 '+createHash('sha256').update(bundled).digest('hex'));
