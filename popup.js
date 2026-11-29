/* Social Focus v1.17 — accessible, persistent per-feature switches. */
(() => {
  'use strict';
  const SETTINGS_KEY='sfSettings';
  const defaults={enabled:true,sharedVideos:true,followPosts:true,suggestions:true,
    reelsInFeed:true,blurredPreviews:true,blockShortVideos:true,showCounter:true};
  const fields=[...document.querySelectorAll('input[data-setting]')];
  const badge=document.getElementById('state-pill');
  const headline=document.getElementById('master-heading');
  const description=document.getElementById('master-description');
  const saveStatus=document.getElementById('save-status');
  const total=document.getElementById('removed-count');
  const breakdown=document.getElementById('removed-breakdown');
  const status=document.getElementById('sf-scan-status');
  const reasons={follow:'Follow posts',page:'Pages','shared-video':'Shared videos',
    'blurred-media':'Blurred previews',recommendation:'Suggestions',reels:'Reels',other:'Other'};
  let settings={...defaults};
  let updateQueue=Promise.resolve();
  const render=()=>{
    for (const input of fields) {
      const key=input.dataset.setting;
      input.checked=settings[key] !== false;
      input.disabled=key!=='enabled' && !settings.enabled;
    }
    const active=!!settings.enabled;
    document.body.classList.toggle('is-paused',!active);
    badge.textContent=active?'Active':'Paused';
    badge.classList.toggle('paused',!active);
    headline.textContent=active?'Focus mode is on':'Focus mode is paused';
    description.textContent=active
      ? 'Quietly removing distractions from your feed.'
      : 'No posts, Reels, Shorts or other content are blocked.';
    status.textContent=active?status.textContent:'All Social Focus filters are paused.';
  };
  function displayCount(count, byReason={}) {
    total.textContent=(Number(count)||0).toLocaleString();
    const rows=Object.entries(byReason).filter(([,n])=>Number(n)>0).sort((a,b)=>b[1]-a[1]);
    breakdown.textContent=rows.length
      ? rows.map(([reason,n])=>`${reasons[reason]||'Other'}: ${n}`).join(' · ')
      : 'Only filtered feed posts and Reels sections are counted.';
  }
  const message=data=>new Promise((resolve,reject)=>{
    try {
      chrome.runtime.sendMessage(data,res=>{
        if(chrome.runtime.lastError) reject(Error(chrome.runtime.lastError.message));
        else resolve(res);
      });
    }catch(e){reject(e);}
  });
  async function refresh() {
    try {
      const result=await message({type:'sf:getStats'});
      if (!result || result.ok===false) return;
      displayCount(result.count,result.byReason);
      if (!settings.enabled) {status.textContent='All Social Focus filters are paused.';return;}
      if (!result.status || Date.now()-result.status.time>20000) {
        status.textContent='Open Facebook Home to check live filtering.';
      } else if (result.status.scope==='feed') {
        status.textContent=`● Facebook Home filter running · ${result.status.hidden} hidden in this page view`;
      } else if (result.status.scope==='profile') {
        status.textContent='● Personal profile · intentionally unfiltered';
      } else if (result.status.scope==='disabled') {
        status.textContent='● Filtering paused';
      } else {
        status.textContent='● Outside Facebook Home · filtering idle';
      }
    } catch(_) {status.textContent='Extension unavailable. Try reloading it.';}
  }
  chrome.storage.local.get(SETTINGS_KEY, data=>{
    settings={...defaults,...(data[SETTINGS_KEY]||{})};
    render();
    refresh();
  });
  fields.forEach(input=>input.addEventListener('change',()=>{
    const key=input.dataset.setting;
    const wanted=!!input.checked;
    updateQueue=updateQueue.then(async()=>{
      const old={...settings};
      settings={...settings,[key]:wanted};
      render();
      saveStatus.textContent='Saving changes…';
      saveStatus.classList.remove('error');
      try {
        await chrome.storage.local.set({[SETTINGS_KEY]:settings});
        const result=await message({type:'sf:syncProtection'});
        if (!result?.ok) throw Error('Could not apply network blocking rules');
        saveStatus.textContent='Changes applied immediately';
      } catch(error) {
        settings=old;
        render();
        try {await chrome.storage.local.set({[SETTINGS_KEY]:old});}catch(_){}
        saveStatus.textContent='Could not save settings. Please try again.';
        saveStatus.classList.add('error');
      }
      refresh();
    });
  }));
  document.getElementById('reset-count').addEventListener('click',()=>{
    updateQueue=updateQueue.then(async()=>{
      try {
        const result=await message({type:'sf:resetStats'});
        if (result?.ok) {displayCount(0,{});saveStatus.textContent='Session count reset';}
      } catch(_) {saveStatus.textContent='Could not reset the counter';saveStatus.classList.add('error');}
    });
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local') return;
    if(changes[SETTINGS_KEY]){settings={...defaults,...(changes[SETTINGS_KEY].newValue||{})};render();}
    if(changes.sfSessionRemovedCount||changes.sfSessionBreakdown){refresh();}
  });
  setInterval(refresh,1500);
})();
