/* User-controllable Shorts/Reels blocker, with a narrow exception when a Facebook
   Reel is deliberately opened from a person's own profile page. */
(() => {
  'use strict';
  if (window.top !== window) return;
  const REEL_PREFIX = /^\/(?:reels?)(?:\/|$)/i;
  const KEY = 'sfProfileReelIntent';
  let blockingEnabled = false;
  let settingsLoaded = false;
  function hostIs(domain) { return location.hostname === domain || location.hostname.endsWith('.' + domain); }
  function isPersonalProfileUrl(url) {
    const p = url.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    if (p === '/profile.php' || p === '/me' || /^\/people\//.test(p)) return true;
    const segment = p.split('/').filter(Boolean);
    const reserved = /^(?:reels?|watch|videos|home\.php|feeds?|groups|friends|pages|share|events|marketplace|gaming|notifications|messages|settings|photo|photos|stories|story\.php|permalink\.php|search|help|login|logout|hashtag|saved|memories|business)$/;
    return segment.length >= 1 && segment.length <= 3 && !reserved.test(segment[0]);
  }
  function rememberProfileReelClick(e) {
    if (!hostIs('facebook.com')) return;
    if (!isPersonalProfileUrl(new URL(location.href))) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a) return;
    try {
      const u = new URL(a.href, location.href);
      if (!hostIs('facebook.com') || !REEL_PREFIX.test(u.pathname)) return;
      sessionStorage.setItem(KEY, JSON.stringify({path:u.pathname, until:Date.now()+6*60*60*1000}));
    } catch (_) { /* no exception */ }
  }
  document.addEventListener('click', rememberProfileReelClick, true);
  function allowedFromProfile() {
    try {
      const item = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      return item && item.path === location.pathname && item.until > Date.now();
    } catch (_) { return false; }
  }
  let redirecting = false;
  function isBlocked() {
    const p = location.pathname.toLowerCase();
    if (hostIs('youtube.com')) return /^\/shorts(?:\/|$)/.test(p);
    if (hostIs('instagram.com')) return /^\/reels?(?:\/|$)/.test(p);
    if (hostIs('facebook.com')) return REEL_PREFIX.test(p) && !allowedFromProfile();
    return false;
  }
  function guard() {
    if (!settingsLoaded || !blockingEnabled || !isBlocked() || redirecting) return;
    redirecting = true;
    document.documentElement?.style.setProperty('visibility', 'hidden', 'important');
    location.replace(chrome.runtime.getURL('blocked.html'));
  }
  function onSettings(next) {
    const s=next && typeof next==='object' ? next : {};
    blockingEnabled=s.enabled!==false && s.blockShortVideos!==false;
    settingsLoaded=true;
    guard();
  }
  chrome.storage.local.get('sfSettings',data=>onSettings(data.sfSettings));
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==='local' && changes.sfSettings) onSettings(changes.sfSettings.newValue);
  });
  // Facebook/Instagram/YouTube navigate within the same page.
  window.addEventListener('popstate', guard);
  window.addEventListener('hashchange', guard);
  setInterval(guard, 150);
})();
