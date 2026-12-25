// Offline regression child. Tests can replace fetch with fixture transports.
const localFetch=globalThis.fetch;
globalThis.fetch=(input,options)=>{
 const u=new URL(input.url??input);
 if(!['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw Error('External fetch disabled in offline tests');
 return localFetch(input,{...options,redirect:'error'});
};
