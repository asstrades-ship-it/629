import {rank,csv} from './batch.mjs';
export function summarize(rows){if(!Array.isArray(rows)||rows.some(r=>!r||typeof r!=='object'||!['OK','WAIT_DATA'].includes(r.status)))throw Error('INVALID_REPORT');return {total:rows.length,ok:rows.filter(r=>r.status==='OK').length,blocked:rows.filter(r=>r.status==='WAIT_DATA').length,rows,ranked:rank(rows),csv:csv(rows)};}
