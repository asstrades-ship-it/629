// Always calculate and checkpoint both cycles before applying notification preferences.
export function readSwitches629(data){
 if(data?.ok!==true||typeof data.wma!=='boolean'||typeof data.zone!=='boolean'||
    !Number.isSafeInteger(data.revision)||data.revision<0)throw Error('629_SWITCHES_UNVERIFIED');
 return {wma:data.wma,zone:data.zone};
}
export function visible629(source,flags){
 if(flags.wma&&flags.zone)return source;
 if(!flags.wma&&!flags.zone)return null;
 // Filter the delivery copy only. The WMA plan is still needed by the zone calculation.
 return {...source,alertSwitches629:flags,...(flags.wma?{}:{eventReports:[],approvedEvents:[]})};
}
