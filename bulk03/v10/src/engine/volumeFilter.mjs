import { DEFAULT_VOLUME_FILTER, VOLUME_MA_TYPES, VOLUME_MULTIPLIERS } from "../core/constants.mjs";
export function normalizeVolumeFilter(cfg={}) {
 const {enabled,maType,multiplier}={...DEFAULT_VOLUME_FILTER,...cfg};
 if(typeof enabled!=="boolean" || !VOLUME_MA_TYPES.includes(maType) || !VOLUME_MULTIPLIERS.includes(multiplier)) throw Error("INVALID_VOLUME_SETTINGS");
 return {enabled,maType,multiplier};
}
export function evaluateVolumeFilter({volume,volSma20,volEma20,...cfg}) {
 const {enabled,maType,multiplier}=normalizeVolumeFilter(cfg);
 const baseline=maType==="SMA20"?volSma20:volEma20;
 const valid=Number.isFinite(volume)&&volume>=0&&Number.isFinite(baseline)&&baseline>0;
 const pass=!enabled||(valid&&volume>=baseline*multiplier);
 return {pass,passed:pass,state:!enabled?"DISABLED":!valid?"WAIT_DATA":pass?"PASS":"LOW_VOLUME",baseline:valid?baseline:null};
}
