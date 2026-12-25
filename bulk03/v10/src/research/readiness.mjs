import {verifyProducts} from './verification.mjs';
import {SAFETY_LOCKS} from '../core/constants.mjs';
export async function readiness(fetchFn=fetch){
 const products=await verifyProducts(undefined,fetchFn);
 return {account:'ASSTRADES',researchOnly:true,productionReady:false,liveTelegram:SAFETY_LOCKS.liveTelegram,autoOrders:SAFETY_LOCKS.autoOrders,products,connectivity:products.every(p=>p.status==='PRODUCT_FOUND')?'OK':'WAIT_DATA',blockers:['CONTRACT_FEES_MARGIN_REVIEW','LIVE_HANDOFF_UNVERIFIED','MOBILE_HOSTING_UNVERIFIED']};
}
