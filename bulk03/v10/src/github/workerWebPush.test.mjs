import test from 'node:test';
import assert from 'node:assert/strict';
import {workerWebPush} from './workerWebPush.mjs';
import {createECDH,hkdfSync,createDecipheriv,createPublicKey,verify} from 'node:crypto';
test('encrypted push roundtrip and VAPID signature',async()=>{
 const ua=createECDH('prime256v1');ua.generateKeys();
 const vapid=createECDH('prime256v1');vapid.generateKeys();
 const auth=Buffer.alloc(16,7),pub=ua.getPublicKey();
 const env={VAPID_PUBLIC_KEY:vapid.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:vapid.getPrivateKey().toString('base64url')};
 const payload='{"title":"ASSTRADES test"}';
 await workerWebPush(env,{fetchFn:async(url,o)=>{
  const body=Buffer.from(o.body),salt=body.subarray(0,16),server=body.subarray(21,86);
  const hk=(secret,salt,info,n)=>Buffer.from(hkdfSync('sha256',secret,salt,info,n));
  const ikm=hk(ua.computeSecret(server),auth,Buffer.concat([Buffer.from('WebPush: info\0'),pub,server]),32);
  const key=hk(ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16);
  const nonce=hk(ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12);
  const c=body.subarray(86),d=createDecipheriv('aes-128-gcm',key,nonce);
  d.setAuthTag(c.subarray(-16));
  assert.deepEqual(Buffer.concat([d.update(c.subarray(0,-16)),d.final()]),Buffer.concat([Buffer.from(payload),Buffer.from([2])]));
  const jwt=o.headers.Authorization.split('t=')[1].split(',')[0],parts=jwt.split('.');
  const vp=vapid.getPublicKey();
  const pk=createPublicKey({key:{kty:'EC',crv:'P-256',x:vp.subarray(1,33).toString('base64url'),y:vp.subarray(33).toString('base64url')},format:'jwk'});
  assert.ok(verify('sha256',Buffer.from(parts.slice(0,2).join('.')),{key:pk,dsaEncoding:'ieee-p1363'},Buffer.from(parts[2],'base64url')));
  return new Response(null,{status:201});
 }})({endpoint:'https://fcm.googleapis.com/test',keys:{p256dh:pub.toString('base64url'),auth:auth.toString('base64url')}},payload);
});
