import test from 'node:test';
import assert from 'node:assert/strict';
import {waitReason} from '../src/github/waitReason.mjs';

const cases=[
 ['BUY',{}, {},null],
 ['SELL',{}, {},null],
 ['WAIT',{reason:'WAIT_DATA'}, {},
  'DATA UNAVAILABLE'],
 ['WAIT',{reason:'NO_SIGNAL'}, {},
  'NO FRESH ENTRY SIGNAL'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{trend1m:'FAIL'}},
  {trend1m:true},'1M CONFIRMATION'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{trend3m:'FAIL'}},
  {trend3m:true},'3M CONFIRMATION'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{trend15m:'FAIL'}},
  {trend15m:true},'15M MASTER TREND'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{vwapFilter:'FAIL'}},
  {vwapFilter:true},'VWAP'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{adxFilter:'FAIL'}},
  {adxFilter:true},'ADX'],
 ['WAIT',{reason:'LOW_VOLUME'},
  {volumeFilter:true},'LOW VOLUME'],
 ['WAIT',{reason:'LOW_VOLUME'},
  {volumeFilter:false},'NO FRESH ENTRY SIGNAL'],
 ['WAIT',{reason:'MASTER_TREND_LONG_ONLY'},
  {trend15m:false},'NO FRESH ENTRY SIGNAL'],
 ['WAIT',{reason:'WAIT_MASTER_TREND_CONFIRMATION'},
  {trend15m:false},'NO FRESH ENTRY SIGNAL'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{trend1m:'FAIL'}},
  {trend1m:false},'NO FRESH ENTRY SIGNAL'],
 ['WAIT',{reason:'NO_SIGNAL',checks:{trend3m:'WAIT DATA'}},
  {trend3m:true},'3M CONFIRMATION DATA UNAVAILABLE'],
 ['WAIT',{reason:'HOLD',plan:{side:'BUY'}},
  {},null],
 ['WAIT',{reason:'HOLD',plan:{side:'SELL'}},
  {},null],
 ['WAIT',{reason:'WAIT_FOR_EXIT',plan:{side:'BUY'}},
  {},'WAIT FOR EXIT'],
 ['WAIT',{reason:'RECOVERY',plan:{side:'SELL'}},
  {},null],
 ['WAIT',{reason:'WAIT_FOR_RETEST'},
  {},'WAIT FOR RETEST']
];

cases.forEach(([action,details,settings,expected],i)=>{
 test('629 WAIT reason '+(i+1),()=>{
  assert.equal(
   waitReason({action,...details},settings),
   expected
  );
 });
});