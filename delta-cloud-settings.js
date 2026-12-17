(() => {
  'use strict';

  const API =
    'https://629.asstrades.workers.dev/background/monitor';

  const TFS = ['5m', '15m', '30m', '1h'];

  function init() {
    const anchor = document.getElementById('deliverySettings');
    if (!anchor || document.getElementById('deltaCloudSettings')) return;

    const panel = document.createElement('div');
    panel.id = 'deltaCloudSettings';
    panel.className = 'card';
    panel.style.cssText =
      'margin-top:12px;padding:15px;border:1px solid #38bdf8;border-radius:12px';

    panel.innerHTML = `
      <h3>☁ DELTA MONITOR CLOUD</h3>
      <p>Background Telegram Alerts</p>

      <input id="dcToken" type="password"
        autocomplete="off"
        placeholder="Secure access token"
        style="width:100%;box-sizing:border-box;padding:10px">

      <div id="dcTimeframes"></div>

      <button id="dcLoad" type="button">LOAD SETTINGS</button>
      <button id="dcSave" type="button" disabled>SAVE SETTINGS</button>
      <button id="dcLock" type="button">LOCK</button>

      <p id="dcStatus" role="status">Not connected</p>
      <small>IST | Completed candles only</small>
      <p><small>These alert frames do not change the active scheduler.</small></p>
    `;

    anchor.insertAdjacentElement('afterend', panel);

    const get = id => document.getElementById(id);
    const status = get('dcStatus');
    const token = get('dcToken');
    let loaded = false;
    let busy = false;

    TFS.forEach(tf => {
      const row = document.createElement('label');
      row.style.cssText =
        'display:flex;justify-content:space-between;padding:12px 0';

      row.innerHTML = `
        <strong>${tf.toUpperCase()}</strong>
        <input type="checkbox" id="dc-${tf}" disabled>
      `;

      get('dcTimeframes').appendChild(row);
    });

    function refresh() {
      get('dcSave').disabled = !loaded || busy;
      get('dcLoad').disabled = busy;
      get('dcLock').disabled = busy;
      token.disabled = busy;

      TFS.forEach(tf => {
        get('dc-' + tf).disabled = !loaded || busy;
      });
    }

    async function request(method, data) {
      const key = token.value.trim();
      if (!key) throw new Error('Enter secure access token');

      const call=async body=>{
        const response=await fetch(API,{
          method:body?'POST':'GET',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000),
          headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
          body:body?JSON.stringify(body):undefined
        });
        if(!response.ok)throw Error('Cloud API HTTP '+response.status);
        const result=await response.json();
        if(!result.ok||!Array.isArray(result.settings?.alertFrames)||typeof result.telegram!=='boolean')
          throw Error('Invalid cloud settings');
        return result;
      };
      let result=await call();
      if(method==='PUT'){
        const settings=result.settings;
        settings.alertFrames=[...settings.alertFrames.filter(tf=>!TFS.includes(tf)),...TFS.filter(tf=>data[tf])];
        result=await call({settings,telegram:result.telegram});
        if(TFS.some(tf=>data[tf]!==result.settings.alertFrames.includes(tf)))throw Error('Save not confirmed');
      }
      return Object.fromEntries(TFS.map(tf=>[tf,result.settings.alertFrames.includes(tf)]));
    }

    function apply(settings) {
      TFS.forEach(tf => {
        get('dc-' + tf).checked = settings[tf];
      });
    }

    async function run(method) {
      if (busy) return;
      busy = true;
      refresh();
      status.textContent = 'Connecting to Cloudflare...';

      try {
        const settings = {};

        TFS.forEach(tf => {
          settings[tf] = get('dc-' + tf).checked;
        });

        const result = await request(
          method,
          method === 'PUT' ? settings : null
        );

        apply(result);
        loaded = true;

        status.textContent = method === 'PUT'
          ? 'Cloud settings saved successfully'
          : 'Cloud settings loaded successfully';

        status.style.color = '#22c55e';

      } catch (error) {
        loaded = false;
        status.textContent = error.message;
        status.style.color = '#ef4444';
      } finally {
        busy = false;
        refresh();
      }
    }

    get('dcLoad').onclick = () => run('GET');
    get('dcSave').onclick = () => run('PUT');

    function lock() {
      token.value = '';
      loaded = false;
      TFS.forEach(tf => {
        get('dc-' + tf).checked = false;
      });
      status.textContent = 'Locked - load settings again';
      status.style.color = '';
      refresh();
    }

    get('dcLock').onclick = lock;

    token.addEventListener('input', () => {
      loaded = false;
      status.textContent = 'Load cloud settings';
      refresh();
    });

    refresh();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
