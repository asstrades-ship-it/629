export const INDICATORS=Object.freeze(['WMA12','WMA144','EMA21','EMA50','EMA200','VWAP','AVWAP5m','AVWAP15m','AVWAP30m','AVWAP1h','AVWAP4h','CPRD','CPRW','CPRM','CPRY','FIB','ORB','PREV_OHLC','SR','RSI','ADX','DMI','ATR','VOLUME','SUPERTREND','DONCHIAN','CHOPPINESS','VOLUME_PROFILE','SMART_ZONE','SCORE']);
export const MODES=Object.freeze(['DISPLAY','FILTER','OFF']);
export function normalizeModes(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_INDICATOR_MODES');
 for(const [id,mode] of Object.entries(input))if(!INDICATORS.includes(id)||!MODES.includes(mode))throw Error('INVALID_INDICATOR_MODE:'+id);
 return Object.fromEntries(INDICATORS.map(id=>[id,input[id]??'DISPLAY']));
}
export function validateModes(input,{required=[],supportedFilters=[]}={}){
 const modes=normalizeModes(input);
 const errors=[];
 for(const id of required)if(!INDICATORS.includes(id)||modes[id]==='OFF')errors.push('REQUIRED_INDICATOR:'+id);
 for(const id of INDICATORS)if(modes[id]==='FILTER'&&!supportedFilters.includes(id))errors.push('UNSUPPORTED_FILTER:'+id);
 return {ok:errors.length===0,errors,modes,filters:INDICATORS.filter(id=>modes[id]==='FILTER')};
}
