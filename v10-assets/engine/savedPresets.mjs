// Account-independent research presets. No live alert or order side effects.
const clone = value => JSON.parse(JSON.stringify(value));
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value;
export function savePreset(records, input) {
 if (!Array.isArray(records) || !input || typeof input.name !== 'string' || !input.name.trim() || !input.settings || typeof input.settings !== 'object' || Array.isArray(input.settings)) throw Error('INVALID_PRESET');
 const settings=clone(input.settings);
 const fingerprint=JSON.stringify(canonical(settings));
 const existing=records.find(r=>JSON.stringify(canonical(r.settings))===fingerprint);
 if(existing) return {records:clone(records),id:existing.id,duplicate:true};
 const id=String(input.id??globalThis.crypto.randomUUID());
 if(records.some(r=>r.id===id)) throw Error('DUPLICATE_ID');
 const originalName=input.name.trim();
 let name=originalName;
 if(records.some(r=>r.name===name)) {
 const base=originalName+' ('+String(input.source??'Custom')+')';
 name=base;let n=2;while(records.some(r=>r.name===name))name=base+' '+n++;
 }
 const preset={id,name,originalName,source:String(input.source??'Custom'),settings,results:clone(input.results??[]),archived:false,primary:false,liveAlerts:false};
 return {records:[...clone(records),preset],id,duplicate:false};
}
export function archivePreset(records,id,archived=true){
 if(!records.some(r=>r.id===id))throw Error('UNKNOWN_PRESET');
 return records.map(r=>r.id===id?{...clone(r),archived:!!archived,primary:archived?false:r.primary,liveAlerts:false}:clone(r));
}
export function setPrimary(records,id,primary=true){
 const target=records.find(r=>r.id===id);
 if(!target||target.archived)throw Error('UNAVAILABLE_PRESET');
 if(primary&&!target.primary&&records.filter(r=>r.primary&&!r.archived).length>=2)throw Error('PRIMARY_LIMIT');
 return records.map(r=>r.id===id?{...clone(r),primary:!!primary}:clone(r));
}
export function replacePreset(records,id,input){
 if(!records.some(r=>r.id===id))throw Error('UNKNOWN_PRESET');
 const added=savePreset(records,input);
 if(added.id===id)return added;
 return {...added,records:archivePreset(added.records,id)};
}
