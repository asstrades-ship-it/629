import legacyWorker,{preview629, snapshot629, chart629, deliver629} from './production-entry.legacy.mjs';
import {withV13Controls} from './v13ControlAdapter.mjs';

// Keep existing fetch routes and helper exports; the adapter owns current monitoring and scheduling.
const worker=withV13Controls(legacyWorker);

export {preview629,snapshot629,chart629,deliver629};
export default worker;
