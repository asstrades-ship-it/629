import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshotCandleFresh as fresh} from '../src/github/sharedAlertSnapshot.mjs';
const t=1800000000000;
test('closed aligned 5m candle accepted',()=>assert.equal(fresh({tf:'5m',candleTs:t},t+300000),true));
test('open candle rejected',()=>assert.equal(fresh({tf:'5m',candleTs:t},t+299999),false));
test('stale candle rejected',()=>assert.equal(fresh({tf:'5m',candleTs:t},t+660001),false));
test('misaligned timestamp rejected',()=>assert.equal(fresh({tf:'5m',candleTs:t+1},t+300001),false));
test('15m candle accepted',()=>assert.equal(fresh({tf:'15m',candleTs:t},t+900000),true));
