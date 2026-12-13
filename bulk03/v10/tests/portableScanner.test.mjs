import test from 'node:test';
import assert from 'node:assert/strict';
import {executePortableScanner} from '../src/github/portableScanner.mjs';
import {executeGitHubScannerGuard} from '../src/github/githubScannerCli.mjs';
test('portable scanner defaults STOP without network',async()=>{const r=await executePortableScanner({fetchFn:()=>assert.fail('network')});assert.equal(r.scanned,false)});
test('portable scanner parity on upstream failure',async()=>{const env={REQUESTED_MODE:'GITHUB_ACTIVE',DRY_RUN:'false',INDEPENDENT_RESEARCH:'true',ACCOUNT_ISOLATION_ID:'ASSTRADES',TELEGRAM_LIVE:'false',AUTO_ORDERS:'false'};const args={env,fetchFn:async()=>({ok:false,status:503}),nowMs:Date.UTC(2026,11,13)};assert.deepEqual(await executePortableScanner(args),await executeGitHubScannerGuard(args));});
