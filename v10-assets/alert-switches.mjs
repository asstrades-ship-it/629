export function mountAlertSwitches(call) {
  const box=document.getElementById('alertSwitches');
  const buttons=[...box.querySelectorAll('button[data-lane]')];
  const note=box.querySelector('output');
  let data=null, epoch=0, unlocked=false, busy=false;
  function display(text){
    for(const button of buttons){
      const val=data?.[button.dataset.lane];
      button.disabled=busy||!unlocked||!data;
      button.querySelector('b').textContent=val===true?'ON':val===false?'OFF':'—';
      if(typeof val==='boolean')button.setAttribute('aria-checked',String(val));
      else button.removeAttribute('aria-checked');
    }
    note.textContent=text||(!data?'Unlock alerts to check both switches':
      !data.wma&&!data.zone?'Both alerts muted · Tracking continues':'Synced · PC and mobile');
  }
  function valid(d){
    if(!d||typeof d.wma!=='boolean'||typeof d.zone!=='boolean'||
       !Number.isSafeInteger(d.revision)||d.revision<0)throw Error('Invalid switches');
    return d;
  }
  async function sync(key){
    if(!unlocked||busy||(key&&!data))return;
    const seq=epoch;
    busy=true;
    if(key||!data)display(key?'Saving…':'Loading…');
    let message='';
    try{
      const change=key?{key,enabled:!data[key],revision:data.revision}:undefined;
      if(change){
        const ack=valid(await call('switches',change));
        if(seq!==epoch)return;
        if(ack[key]!==change.enabled||ack.revision!==change.revision+1)throw Error('Change not verified');
      }
      const fresh=valid(await call('switches'));
      if(seq!==epoch)return;
      data=fresh;
      if(change&&fresh[key]!==change.enabled)message='Settings changed elsewhere · Check switches';
    }catch(err){
      if(seq!==epoch)return;
      data=null;
      message='Settings unavailable · Refresh to retry';
      if(key){
        try{
          const check=valid(await call('switches'));
          if(seq!==epoch)return;
          data=check;
          message=err.status===409?'Changed elsewhere · Review and retry':'Save unconfirmed · Showing server settings';
        }catch{}
      }
    }finally{
      if(seq===epoch){busy=false;display(message)}
    }
  }
  for(const b of buttons)b.onclick=()=>sync(b.dataset.lane);
  window.addEventListener('focus',()=>sync());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
  setInterval(()=>{if(!document.hidden)sync()},60000);
  display();
  return {
    lock(){epoch++;busy=false;unlocked=false;data=null;display()},
    ready(){unlocked=true;return sync()}
  };
}
