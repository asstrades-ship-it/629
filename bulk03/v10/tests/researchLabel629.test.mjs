import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanTelegramText629} from '../src/github/telegramText629.mjs';
test('automatic research retains explicit non-entry warning',()=>{
 const heading='AUTOMATIC RESEARCH — NOT A LIVE SIGNAL';
 assert.ok(cleanTelegramText629(heading+'\n629 BTCUSD\nRETEST').startsWith(heading));
});
test('actionable signal and manual test labels remain intact',()=>{
 for(const heading of ['SIGNAL ALERT — FRESH BUY — AUTO ORDERS OFF','RESEARCH TEST — NOT A LIVE SIGNAL'])assert.equal(cleanTelegramText629(heading+'\n629 BTCUSD'),heading+'\n629 BTCUSD');
});
