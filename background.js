/* Social Focus 1.17 — session counter, with only opaque post fingerprints.
 * Count is kept in chrome.storage.local (on this device); seen keys and the
 * browser-session marker are in chrome.storage.session. No network calls.
 */
'use strict';
const COUNT_KEY = 'sfSessionRemovedCount';
const BREAKDOWN_KEY = 'sfSessionBreakdown';
const SEEN_KEY = 'sfSessionSeen';
const READY_KEY = 'sfSessionReady';
const STATUS_KEY = 'sfFilterStatus';
const SETTINGS_KEY = 'sfSettings';
const CATEGORIES = ['follow','page','shared-video','blurred-media','recommendation','reels'];
let taskQueue = Promise.resolve();
function serialized(fn) {
  const next = taskQueue.then(fn, fn);
  taskQueue = next.catch(() => {});
  return next;
}
function badgeText(count) {
  if (!count) return '';
  if (count > 9999) return '9k+';
  if (count > 999) return Math.floor(count / 1000) + 'k+';
  return String(count);
}
async function setBadge(count) {
  await chrome.action.setBadgeBackgroundColor({color:'#166c60'});
  await chrome.action.setBadgeText({text: badgeText(count)});
  await chrome.action.setTitle({title: `Social Focus · ${count} posts removed this session`});
}
async function syncProtection() {
  const data=await chrome.storage.local.get(SETTINGS_KEY);
  const s=data[SETTINGS_KEY] || {};
  const blocked=s.enabled!==false && s.blockShortVideos!==false;
  const active=await chrome.declarativeNetRequest.getEnabledRulesets();
  const already=active.includes('short_video_block');
  if (blocked===already) return {ok:true,blocking:blocked};
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds:blocked?['short_video_block']:[],
    disableRulesetIds:blocked?[]:['short_video_block']
  });
  return {ok:true,blocking:blocked};
}
async function init() {
  const state = await chrome.storage.session.get(READY_KEY);
  if (!state[READY_KEY]) {
    // session storage automatically clears on browser restart, extension
    // update, disable or reload. Reset local counter for that new session.
    await chrome.storage.local.set({[COUNT_KEY]:0,[BREAKDOWN_KEY]:{}});
    await chrome.storage.session.set({[READY_KEY]:true,[SEEN_KEY]:[],[STATUS_KEY]:null});
    await setBadge(0);
  }
}
async function readStats() {
  await init();
  const data = await chrome.storage.local.get({[COUNT_KEY]:0,[BREAKDOWN_KEY]:{}});
  const count = Number(data[COUNT_KEY]) || 0;
  const status = (await chrome.storage.session.get(STATUS_KEY))[STATUS_KEY] || null;
  return {count, byReason:data[BREAKDOWN_KEY] || {}, status};
}
async function recordHidden(message) {
  await init();
  if (typeof message.key !== 'string' || !/^[a-f0-9]{16}$/.test(message.key)) return {ok:false};
  const { [SEEN_KEY]: keys = [] } = await chrome.storage.session.get(SEEN_KEY);
  if (keys.includes(message.key)) return {ok:true, ...(await readStats()), duplicate:true};
  const stats = await readStats();
  const reason = CATEGORIES.includes(message.reason) ? message.reason : 'other';
  const byReason = {...stats.byReason, [reason]:(stats.byReason[reason] || 0)+1};
  const count = stats.count + 1;
  // Stored in the memory-backed session area to avoid retaining any post
  // identities between browser sessions. Typical sessions are far below 10k.
  keys.push(message.key);
  if (keys.length > 20000) keys.splice(0, keys.length - 20000);
  await chrome.storage.session.set({[SEEN_KEY]:keys});
  await chrome.storage.local.set({[COUNT_KEY]:count,[BREAKDOWN_KEY]:byReason});
  await setBadge(count);
  return {ok:true,count,byReason,duplicate:false};
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || !['sf:postHidden','sf:getStats','sf:filterStatus','sf:syncProtection','sf:resetStats'].includes(message.type)) return;
  // Only accept post counters from our content script on facebook.com.
  if ((message.type === 'sf:postHidden' || message.type === 'sf:filterStatus') &&
      (!sender.tab || !/^https?:\/\/(?:[^/]+\.)?facebook\.com\//i.test(sender.url || sender.tab.url || ''))) {
    reply({ok:false});
    return false;
  }
  serialized(async () => {
    if (message.type === 'sf:syncProtection') return syncProtection();
    if (message.type === 'sf:resetStats') {
      await init();
      await chrome.storage.session.set({[SEEN_KEY]:[]});
      await chrome.storage.local.set({[COUNT_KEY]:0,[BREAKDOWN_KEY]:{}});
      await setBadge(0);
      return {ok:true};
    }
    if (message.type === 'sf:postHidden') return recordHidden(message);
    if (message.type === 'sf:filterStatus') {
      await init();
      const info={scope:['feed','profile','other','disabled'].includes(message.scope)?message.scope:'other',
        scans:Math.max(0,Number(message.scans)||0), hidden:Math.max(0,Number(message.hidden)||0),
        time:Date.now()};
      await chrome.storage.session.set({[STATUS_KEY]:info});
      return {ok:true};
    }
    return readStats();
  })
    .then(reply, () => reply({ok:false}));
  return true;
});
chrome.runtime.onStartup.addListener(() => serialized(async()=>{await init(); await syncProtection();}));
chrome.runtime.onInstalled.addListener(() => serialized(async()=>{await init(); await syncProtection();}));
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==='local' && changes[SETTINGS_KEY]) serialized(syncProtection);
});
// Reconcile persisted settings when a sleeping Manifest V3 worker wakes.
serialized(syncProtection);
