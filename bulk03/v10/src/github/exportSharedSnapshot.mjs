import {combinedPreview} from './combinedPreview.mjs';
import {sharedAlertSnapshot} from './sharedAlertSnapshot.mjs';
import {writeFile,rename} from 'node:fs/promises';
export async function exportSharedSnapshot({market='BTCUSD',tf='15m',destination='alert-snapshot.json',nowMs=Date.now(),fetchFn=fetch}={}){
 const preview=await combinedPreview({market,tf,nowMs,fetchFn});
 const snapshot=sharedAlertSnapshot(preview,nowMs);
 await writeFile(destination+'.tmp',JSON.stringify(snapshot));
 await rename(destination+'.tmp',destination);
 return snapshot;
}
