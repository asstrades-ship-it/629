(() => {
  'use strict';

  const API =
    'https://delta-monitor-background.srimatsyatrades.workers.dev/settings';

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
      <p><small>Cloud scanner activation pending.</small></p>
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

      const response = await fetch(API, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json'
        },
        ...(data ? { body: JSON.stringify(data) } : {})
      });

      if (!response.ok) {
        throw new Error('Cloud API HTTP ' + response.status);
      }

      const result = await response.json();

      if (TFS.some(tf => typeof result[tf] !== 'boolean')) {
        throw new Error('Invalid cloud settings');
      }

      return result;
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