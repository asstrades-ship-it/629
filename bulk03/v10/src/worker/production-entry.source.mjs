import legacyWorker,{preview629, snapshot629, deliver629, chart629 as legacyChart629} from './production-entry.legacy.mjs';
import {workerChartPng as currentChart629} from '../github/workerChartPng.mjs';

function chart629(chart){
 return [1,2,3].includes(chart?.pageNumber)
  ? currentChart629(chart)
  : legacyChart629(chart);
}
import {withV13Controls} from './v13ControlAdapter.mjs';

// Keep existing fetch routes and helper exports; the adapter owns current monitoring and scheduling.
const worker=withV13Controls(legacyWorker);

export {preview629,snapshot629,chart629,deliver629};
// Offline compatibility only; scheduled and manual alerts never request product metadata.
export {offlineProduct09} from './production-entry.legacy.mjs';
export {telegramMonitor as currentMonitor629, monitorSettings as currentSettings629} from '../github/telegramMonitor.mjs';
export default worker;
