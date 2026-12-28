// Offline restore only: no network calls, D1 bindings, file-based DB or production mutations.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash,createDecipheriv} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
const candidate='0b59fc5e9199c54b7f330a92508bce24d54edb47',version='4fea1de4-e18a-4db9-acc0-6ec2b249cd12';
const sha=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,code)=>{if(!ok)throw Error(code);};
try{
 check(process.env.GITHUB_REPOSITORY==='asstrades-ship-it/629'&&process.env.GITHUB_REF==='refs/heads/629-alert-color-format-2026-12-28','ISOLATION_GUARD');
 const dir=resolve(process.argv[2]);
 const manifest=JSON.parse(readFileSync(resolve(dir,'manifest.json'),'utf8'));
 const encrypted=readFileSync(resolve(dir,'629-production-backup.enc'));
 check(manifest.candidate===candidate&&manifest.version===version&&manifest.encryptedSHA256==='448dbf9c3e0968ab452130f82caf407ed1d343fb3fc99699925b55b152bc5df7'&&sha(encrypted)===manifest.encryptedSHA256,'BACKUP_IDENTITY');
 const key=Buffer.from(process.env.BACKUP_KEY_629??'','base64');
 check(key.length===32&&encrypted.subarray(0,5).toString()==='629B1','ENCRYPTION_KEY_OR_FORMAT');
 const d=createDecipheriv('aes-256-gcm',key,encrypted.subarray(5,17));d.setAuthTag(encrypted.subarray(-16));
 const payload=JSON.parse(gunzipSync(Buffer.concat([d.update(encrypted.subarray(17,-16)),d.final()])).toString());
 check(payload.candidate===candidate&&payload.previousVersion===version&&sha(JSON.stringify(payload.settings))===manifest.settingsHash,'PAYLOAD_IDENTITY');
 const worker=Buffer.from(payload.workerContentBase64,'base64'),sql=Buffer.from(payload.databaseSqlBase64,'base64');
 check(worker.length===manifest.workerBytes&&sql.length===manifest.d1SqlBytes,'PAYLOAD_SIZE');
 const db=new DatabaseSync(':memory:');
 db.exec(sql.toString('utf8'));
 check(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','SQLITE_INTEGRITY');
 const row=db.prepare("SELECT b.mode,b.tf,n.automatic,n.telegram,n.mobile,m.payload FROM v10_background_settings b JOIN v12_notification_settings n USING(account) JOIN v15_monitor_settings m USING(account) WHERE b.account='ASSTRADES'").get();
 check(row&&Object.keys(payload.settings).every(k=>row[k]===payload.settings[k]),'RESTORED_SETTINGS_MISMATCH');
 const tables=db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'").get().n;
 db.close();
 console.log('629_OFFLINE_RESTORE_VERIFIED '+JSON.stringify({candidate,version,integrity:'ok',settingsMatch:true,workerBytes:worker.length,sqlBytes:sql.length,tables,productionWrites:0,autoOrders:false}));
}catch(e){
 const code=/^[A-Z_0-9]{1,80}$/.test(e?.message??'')?e.message:'OFFLINE_RESTORE_FAILED';
 console.error('629_RESTORE_FAILURE '+code);process.exitCode=1;
}
