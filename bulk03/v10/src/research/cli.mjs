import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {runBatch,rank,csv} from './batch.mjs';
const cfg=JSON.parse(await readFile(process.argv[2],'utf8'));const rows=await runBatch(cfg);await mkdir('research-results',{recursive:true});await writeFile('research-results/all.csv',csv(rows));await writeFile('research-results/ranked.csv',csv(rank(rows)));console.log(JSON.stringify({total:rows.length,ok:rows.filter(r=>r.status==='OK').length,blocked:rows.filter(r=>r.status!=='OK').length}));
