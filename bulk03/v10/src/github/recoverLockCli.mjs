import {recoverSharedRunLock} from '../execution/sharedRunLock.mjs';
try {console.log(await recoverSharedRunLock(process.env,{bothStopped:process.env.BOTH_SCANNERS_STOPPED==='true',expectedOwner:process.env.EXPECTED_LOCK_OWNER,expectedSha:process.env.EXPECTED_LOCK_SHA}));} catch(e){console.error(e.message);process.exitCode=1;}
