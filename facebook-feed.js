/* Social Focus 1.17 — Facebook home-feed cleanup.
 * Only home/feeds are filtered. No filtering on individual profiles (including
 * your own), group pages or specific photo/video/post permalinks.
 * This deliberately does NOT attempt to determine Facebook friendships.
 * It hides identified distractions rather than hiding ambiguous personal posts.
 */
(() => {
  'use strict';
  if (window.top !== window || !/(^|\.)facebook\.com$/i.test(location.hostname)) return;
  const HIDE = 'data-sf-post-hidden';
  const NAV_HIDE = 'data-sf-nav-hidden';
  const FEED_ROOTS = '[role="feed"], [data-pagelet*="MainFeed" i], [data-pagelet*="FeedUnit" i]';
  const POSTS = '[role="article"], article, [data-pagelet*="FeedUnit" i], [data-pagelet*="FeedStory" i], [data-testid*="feed_story" i], [aria-posinset]';
  const MAIN = 'main,[role="main"]';
  const REEL_PATH = /^\/(?:reels?)(?:\/|$)/i;
  const REEL_HEADING = /^(?:reels?|reels? for you|suggested reels?|recommended reels?|short videos?)$/i;
  const SUGGESTED = /^(?:suggested for you|recommended for you|people you may know|sponsored|promoted|pages you may like)$/i;
  const PAGE_LABEL = /\b(?:follow page|like page)\b/i;
  // Strong author-row signal: do NOT match comments/captions saying e.g. "I shared a video".
  const SHARED_VIDEO = /\b(?:shared|reposted|reshared)\s+(?:(?:a|an|the|this|his|her|their|your|someone[’']s|[\w.’'-]+[’']s)\s+){0,4}(?:videos?|reels?|clips?|shorts?)\b/i;
  const RESHARED_POST = /\b(?:shared|reposted|reshared)\s+(?:(?:a|an|the|this|his|her|their|your|someone[’']s|[\w.’'-]+[’']s)\s+){0,4}(?:posts?|links?|photos?|updates?|content|stories?)\b/i;
  const VIDEO_URL = /\/(?:watch|shorts|reels?|videos|video\.php|share\/v|share\/r)(?:\/|\?|$)|(?:youtu\.be\/|youtube\.com\/(?:watch|embed|shorts)|vimeo\.com\/\d+)/i;
  const SKIP_REGION = 'nav,[role="navigation"],header[role="banner"],[role="banner"],aside,[role="complementary"],footer,[role="dialog"]';
  const countedNodes = new WeakSet();
  let currentScope = '';
  let lastUrl = '';
  let scheduled = false;
  let scanCount = 0;
  let hiddenThisPage = 0;
  let lastStatusAt = 0;
  let scanning = false;
  let rescanQueued = false;
  let scanFrame = 0;
  let loadingTimer = 0;
  let loadingSince = 0;
  let feedReady = false;
  let visibleCount = 0;
  let counterHost = null;
  let counterText = null;
  const SETTINGS_KEY = 'sfSettings';
  const DEFAULT_SETTINGS = {
    enabled: true, sharedVideos: true, followPosts: true,
    suggestions: true, reelsInFeed: true, blurredPreviews: true,
    blockShortVideos: true, showCounter: true
  };
  let settings = {...DEFAULT_SETTINGS};
  let settingsLoaded = false;
  const PENDING = 'data-sf-pending';
  const LOADING = 'data-sf-feed-loading';

  // Run before Facebook paints the first feed. A brief neutral loading view
  // prevents the user's eye from catching posts while we classify them.
  const bootPath = location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const isFeedPath = p => p === '/' || p === '/home.php' || p === '/feeds' ||
    p === '/groups/feed' || /^\/feeds\/(?:friends|all|home|most_recent)(?:\/|$)/.test(p);
  if (document.documentElement && isFeedPath(bootPath)) {
    document.documentElement.setAttribute('data-sf-scope', 'feed');
    document.documentElement.setAttribute(LOADING, 'yes');
    loadingSince = performance.now();
  }

  function norm(text) { return String(text || '').replace(/\s+/g, ' ').trim(); }

  // Tiny corner counter: lives in an isolated shadow tree so Facebook's
  // styles do not affect it, and it cannot change the layout of the feed.
  function ensureCounter() {
    if (counterHost || !document.body || !settingsLoaded || !settings.enabled || !settings.showCounter) return;
    counterHost = document.createElement('div');
    counterHost.id = 'social-focus-counter';
    const shadow = counterHost.attachShadow({mode:'closed'});
    const style = document.createElement('style');
    style.textContent = `:host{all:initial} .pill{position:fixed;bottom:18px;right:18px;
      z-index:2147483646;padding:8px 12px;border:1px solid rgba(255,255,255,.13);
      border-radius:999px;background:rgba(29,38,48,.91);color:#fff;
      font:500 12px/1.2 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
      box-shadow:0 3px 12px rgba(0,0,0,.15);pointer-events:none;
      white-space:nowrap;user-select:none}
      .dot{display:inline-block;width:6px;height:6px;border-radius:50%;
      background:#8ce2b8;margin-right:7px;vertical-align:2px}
      .count{font-variant-numeric:tabular-nums;font-weight:750}
      @media(prefers-reduced-motion:reduce){*{animation:none!important}}`;
    const badge = document.createElement('div');
    badge.className = 'pill';
    badge.setAttribute('aria-label','Social Focus hidden posts this session');
    counterHost.setAttribute('role','status');
    counterHost.setAttribute('aria-label','Social Focus: 0 posts hidden this session');
    counterHost.setAttribute('data-sf-count','0');
    badge.innerHTML = '<span class="dot"></span><span class="count">0</span> hidden this session';
    counterText = badge.querySelector('.count');
    shadow.append(style,badge);
    document.body.appendChild(counterHost);
    updateCounterVisibility();
    syncCounter();
  }
  function setCounter(count) {
    visibleCount = Math.max(0,Math.floor(Number(count)||0));
    if (counterText) counterText.textContent = visibleCount.toLocaleString();
    if (counterHost) {
      counterHost.setAttribute('data-sf-count',String(visibleCount));
      counterHost.setAttribute('aria-label',`Social Focus: ${visibleCount} posts hidden this session`);
    }
  }
  function syncCounter() {
    if (!chrome?.runtime?.id) return;
    try {
      chrome.runtime.sendMessage({type:'sf:getStats'},response=>{
        if (chrome.runtime.lastError || !response || !response.ok && response.count == null) return;
        setCounter(response.count);
      });
    } catch (_) { /* extension may be reloading */ }
  }
  function updateCounterVisibility() {
    if (!counterHost) return;
    const active = settingsLoaded && settings.enabled && settings.showCounter && currentScope === 'feed' && !document.hidden && document.hasFocus();
    counterHost.style.display = active ? '' : 'none';
  }
  function beginLoading() {
    feedReady = false;
    clearTimeout(loadingTimer);
    loadingSince = performance.now();
    document.documentElement?.setAttribute(LOADING,'yes');
    // Fail open in case Facebook takes unusually long or changes its markup.
    loadingTimer = setTimeout(endLoading,2600);
  }
  function endLoading() {
    feedReady = true;
    clearTimeout(loadingTimer);
    document.documentElement?.removeAttribute(LOADING);
  }
  function clearPending() {
    document.querySelectorAll('['+PENDING+']').forEach(el=>el.removeAttribute(PENDING));
  }
  function releasePending() {
    clearPending();
    if (currentScope !== 'feed' || feedReady || !settings.enabled) return;
    const main = document.querySelector(MAIN) || document.querySelector(FEED_ROOTS);
    if (!main) return;
    // Keep the first feed under a neutral loading layer until its initial
    // set of cards has settled for a fraction of a second.
    if (performance.now() - loadingSince >= 280 &&
       (main.querySelector(POSTS+', [role="feed"] > *, [data-pagelet*="MainFeed" i]') ||
        performance.now()-loadingSince > 1000)) endLoading();
    else setTimeout(scheduleScan, 85);
  }
  function stageAddedContent(records) {
    if (!settingsLoaded || !settings.enabled || currentScope !== 'feed') return false;
    let relevant = false;
    const main = document.querySelector(MAIN) || document.querySelector(FEED_ROOTS);
    if (!main) return false;
    for (const record of records) {
      if (record.type !== 'childList' || !record.addedNodes.length) continue;
      for (const node of record.addedNodes) {
        if (!(node instanceof Element) || node === counterHost ||
            node.id === 'social-focus-counter') continue;
        if (node.closest('#social-focus-counter')) continue;
        // Any change to main may be meaningful (including late metadata).
        if (!main.contains(node) && !node.contains(main)) continue;
        relevant = true;
        let item = node.closest('[role="feed"] > *');
        if (!item) {
          const feed = node.matches('[role="feed"]') ? node : node.querySelector('[role="feed"]');
          if (feed) {
            // A just-inserted entire feed is shielded by the loading state.
            if (!feedReady) document.documentElement?.setAttribute(LOADING,'yes');
            continue;
          }
          item = node.closest('[role="article"],article,[data-pagelet*="FeedUnit" i],[aria-posinset]');
          if (!item && node.matches(POSTS)) item = node;
        }
        if (item && !item.hasAttribute(HIDE) && !item.matches('main,[role="main"],[role="feed"]')) {
          item.setAttribute(PENDING,'');
        }
      }
    }
    return relevant;
  }
  function pathScope() {
    const path = location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    if (path === '/' || path === '/home.php' || path === '/feeds' || path === '/groups/feed' ||
        /^\/feeds\/(?:friends|all|home|most_recent)(?:\/|$)/.test(path)) return 'feed';
    if (path === '/profile.php' || path === '/me' || /^\/people\//.test(path)) return 'profile';
    const segs = path.split('/').filter(Boolean);
    const known = /^(?:watch|videos|reels?|share|story\.php|permalink\.php|posts|photos?|stories|groups|pages|friends|feeds?|home\.php|events|marketplace|settings|search|saved|business|gaming|memories|messages|notifications|help|hashtag)$/;
    if (segs.length && segs.length <= 3 && !known.test(segs[0])) return 'profile';
    return 'other';
  }
  function refreshScope() {
    const next = pathScope();
    if (next === currentScope && location.href === lastUrl) return;
    const previousScope = currentScope;
    currentScope = next;
    lastUrl = location.href;
    document.documentElement?.setAttribute('data-sf-scope', next);
    document.documentElement?.setAttribute('data-sf-filter-version', '1.17');
    if (next === 'feed' && previousScope !== next && settings.enabled) {
      beginLoading();
    } else if (next !== 'feed') {
      endLoading();
      clearPending();
    }
    updateCounterVisibility();
    if (next !== 'feed') {
      document.querySelectorAll('['+HIDE+']').forEach(node => node.removeAttribute(HIDE));
    }
    if (next === 'profile') {
      document.querySelectorAll('['+NAV_HIDE+']').forEach(node => node.removeAttribute(NAV_HIDE));
    }
  }
  function inMain(node) {
    return node instanceof Element && !!(node.closest(MAIN) || node.closest(FEED_ROOTS));
  }
  function notGlobalUI(node) {
    return node instanceof Element && !node.closest(SKIP_REGION) && inMain(node);
  }
  function isRootBoundary(el) {
    return !el || el.matches('html,body,main,[role="main"],[role="feed"]') ||
      el.matches('[data-pagelet*="MainFeed" i]');
  }
  function geometry(el) {
    try { return el.getBoundingClientRect(); }
    catch (_) { return {width:0,height:0,top:0,bottom:0}; }
  }
  function containsOtherStory(el, original) {
    // Never climb past a wrapper containing independent posts/shelves.
    const markers = Array.from(el.querySelectorAll('[role="article"],[data-pagelet*="FeedUnit" i], [data-testid*="feed_story" i]'));
    const independent = markers.filter(node => !node.contains(original) && !original.contains(node));
    if (independent.length) return true;
    // Fallback for div-only feeds. Multiple header-level Follow buttons or
    // Reels headings inside the parent suggest more than one story.
    const largeChildren = Array.from(el.children).filter(c => geometry(c).height > 145);
    if (largeChildren.length >= 2 && largeChildren.some(c => !c.contains(original))) return true;
    const follows = Array.from(el.querySelectorAll('a,button,[role="button"],span'))
      .filter(node => node.children.length === 0 && /^follow$/i.test(norm(node.textContent)));
    return follows.length > 1 && follows.some(node => !original.contains(node));
  }
  function promoteEmptyShell(card) {
    // Add only decorative one-child wrappers to avoid leftover gutters.
    let node = card;
    for (let i=0; i<4 && node.parentElement; i++) {
      const p = node.parentElement;
      if (isRootBoundary(p) || p.matches(POSTS) || p.querySelector('[role="feed"]')) break;
      const meaningful = Array.from(p.children).filter(c => !c.matches('script,style') &&
        (!!norm(c.textContent) || c.querySelector('img,video,[role="button"],a')));
      if (meaningful.length !== 1 || meaningful[0] !== node) break;
      if (containsOtherStory(p, node)) break;
      node = p;
    }
    return node;
  }
  function postCard(source) {
    if (!notGlobalUI(source)) return null;
    const feed = source.closest('[role="feed"]');
    if (feed) {
      let unit = source;
      while (unit.parentElement && unit.parentElement !== feed) unit = unit.parentElement;
      if (unit.parentElement === feed) {
        // Sometimes the feed has a single giant wrapper containing *all*
        // stories; never hide that wrapper.
        if (feed.children.length > 1 || !containsOtherStory(unit, source)) return unit;
      }
    }
    let explicit = source.closest('[data-pagelet*="FeedUnit" i],[data-pagelet*="FeedStory" i],[role="article"],article,[data-testid*="feed_story" i]');
    if (explicit) return promoteEmptyShell(explicit);
    // Some Comet layouts only provide aria-posinset (others provide none).
    let pos = source.closest('[aria-posinset]');
    if (pos && !pos.matches('[role="listitem"]') && geometry(pos).height > 120) return promoteEmptyShell(pos);
    // Div-only fallback: walk toward main and choose the largest reasonable
    // post-shaped container. This is intentionally bounded to avoid hiding
    // the entire feed if Facebook radically changes its markup.
    let result = null;
    for (let el = source, depth=0; el && depth<25 && !isRootBoundary(el); el=el.parentElement, depth++) {
      if (el.closest(SKIP_REGION)) break;
      const r = geometry(el);
      if (r.width < 260 || r.height < 105 || r.height > 2350) continue;
      if (el.querySelector('[role="feed"]')) break;
      if (result && containsOtherStory(el, result)) break;
      result = el;
      if (el.parentElement && el.parentElement.children.length >= 2 &&
          Array.from(el.parentElement.children).filter(x=>geometry(x).height>125).length >= 2) break;
    }
    return result ? promoteEmptyShell(result) : null;
  }
  function reelCard(source) {
    if (!notGlobalUI(source)) return null;
    const region = source.closest('[role="region"][aria-label*="reel" i]');
    if (region) return postCard(region) || promoteEmptyShell(region);
    let choice = null;
    for (let el = source, depth=0; el && depth<18 && !isRootBoundary(el); el=el.parentElement, depth++) {
      const r = geometry(el);
      const links = el.querySelectorAll('a[href*="/reel/"] ,a[href*="/reels/"]').length;
      const media = el.querySelectorAll('img,video,[role="img"]').length;
      if (r.width >= 260 && r.height >= 130 && (links >= 2 || media >= 2)) {
        choice = el;
        break; // Smallest wrapper containing heading AND cards.
      }
    }
    return choice ? (postCard(choice) || promoteEmptyShell(choice)) : null;
  }
  function fastHash(value, seed) {
    let h = seed;
    for (let i=0; i<value.length; i++) { h ^= value.charCodeAt(i); h = Math.imul(h,16777619)>>>0; }
    return h.toString(16).padStart(8, '0');
  }
  function fingerprint(card, reason) {
    const id = card.getAttribute('data-story-id') || card.getAttribute('data-ft') ||
      card.querySelector('[data-story-id],[data-ft]')?.getAttribute('data-story-id') || '';
    const link = Array.from(card.querySelectorAll('a[href]')).map(a=>a.getAttribute('href'))
      .find(h=>/\/(?:posts\/|permalink|story\.php|reels?\/|groups\/[^/]+\/posts\/)/i.test(h||'')) || '';
    const lead = norm(card.textContent).slice(0,700);
    const images = Array.from(card.querySelectorAll('img[src]')).slice(0,2).map(x=>x.getAttribute('src')?.slice(0,120)).join('|');
    const text = id ? `${reason}|id:${id}` : link ? `${reason}|link:${link}` :
      `${reason}|fallback:${lead}|${images}`;
    return fastHash(text,2166136261)+fastHash(text,1013904223);
  }
  function send(msg) {
    try {
      const result=chrome.runtime.sendMessage(msg);
      if (result && typeof result.then==='function') {
        result.then(response=>{
          // Keep the visible total correct even if the very first filtered
          // posts were counted before our storage listener was attached.
          if (msg.type==='sf:postHidden' && Number.isFinite(Number(response?.count))) {
            setCounter(response.count);
          }
        }).catch(()=>{});
      }
    } catch (_) { /* extension may be reloading */ }
  }
  function hide(card, reason) {
    if (!settings.enabled || !card || !card.isConnected || !inMain(card) || isRootBoundary(card)) return;
    if (card.matches('[role="feed"],[role="main"]') || card.querySelector('[role="feed"]')) return;
    // Don't change article visibility outside of home feed, even during SPA navigation.
    if (currentScope !== 'feed') return;
    card.setAttribute(HIDE,'');
    card.setAttribute('data-sf-reason',reason);
    if (!countedNodes.has(card)) {
      countedNodes.add(card);
      hiddenThisPage++;
      send({type:'sf:postHidden',key:fingerprint(card,reason),reason});
    }
  }
  function isReelsHeading(node) {
    if (!node || !node.isConnected || !notGlobalUI(node)) return false;
    const value=norm(node.textContent);
    if (value.length >= 60 || !REEL_HEADING.test(value)) return false;
    return !node.querySelector('a,button,[role="button"],img');
  }
  function filterReels(main) {
    if (!settings.reelsInFeed) return;
    const regions = main.querySelectorAll('[role="region"][aria-label*="reel" i]');
    for (const region of regions) { const card = reelCard(region); if(card) hide(card,'reels'); }
    // Screenshot regression: the heading is an ordinary span, not an h2,
    // and the carousel cards need not use normal <a href="/reel/..."> links.
    const candidates = main.querySelectorAll('h1,h2,h3,h4,[role="heading"],span,div');
    for (const label of candidates) {
      if (!isReelsHeading(label)) continue;
      const card = reelCard(label);
      if (card) hide(card,'reels');
    }
  }
  function followLabel(node) {
    if (!node || !(node instanceof Element)) return false;
    const label = norm(node.getAttribute('aria-label') || node.getAttribute('title') || '');
    if (/^follow(?:\s+(?:page|person|profile|author))?$/i.test(label)) return true;
    const text = norm(node.textContent).replace(/^[·•]\s*/,'');
    return /^follow$/i.test(text) && !Array.from(node.children).some(c=>/^follow$/i.test(norm(c.textContent)));
  }
  function besideAuthor(node, card) {
    const a=geometry(node), b=geometry(card);
    // The inline blue Follow link shown in the supplied screenshot is in the
    // very first author row; ignore buttons in comments or linked content.
    const offset=a.top-b.top;
    if (b.height>0 && a.height>0 && offset>=-12 && offset<175) return true;
    const header = node.closest('header,[data-ad-rendering-role="profile_name"],[data-sf-fixture-header]');
    if (header && card.contains(header)) return true;
    // Geometry can be missing for offscreen/lazy cards: check the relative
    // text position, not the whole card's text (which may contain Follow).
    const needle=norm(node.textContent);
    const before=norm(card.textContent).slice(0,300);
    return /^follow$/i.test(needle) && before.indexOf(needle)>=0 && before.indexOf(needle)<125;
  }
  function filterFollows(main) {
    if (!settings.followPosts) return;
    // Include span and links: Facebook often renders the blue Follow control
    // as nested spans rather than a semantic button.
    const nodes = main.querySelectorAll('a,button,[role="button"],[aria-label*="Follow" i],span');
    for (const node of nodes) {
      if (!followLabel(node) || !notGlobalUI(node)) continue;
      const card=postCard(node);
      if (card && !groupPost(card) && besideAuthor(node,card)) hide(card,'follow');
    }
  }
  function headerText(card) {
    const heading=card.querySelector('[data-ad-rendering-role="profile_name"],header,[data-testid*="story_header" i],[role="heading"],h2,h3,h4');
    return norm(heading?.innerText || heading?.textContent || card.innerText || card.textContent).slice(0,350);
  }
  function groupPost(card) {
    // Leave group-origin stories alone, even when a group member shares a video.
    // Don't mistake a link TO a group in an ordinary post for a group post.
    const lead=norm(card.innerText || card.textContent).slice(0,300);
    const head=headerText(card);
    const groupLinks=Array.from(card.querySelectorAll('a[href*="/groups/"]'));
    if (!groupLinks.length) return false;
    if (/\b(?:posted (?:in|to)|in the group|group post)\b/i.test(head+' '+lead)) return true;
    const top=geometry(card).top;
    return groupLinks.some(a => {
      const y=geometry(a).top;
      return y >= top-12 && y < top+120;
    });
  }
  function announcement(card) {
    // Facebook authors commonly say "Alice shared a video" in the top row.
    // A normal caption such as "I shared a video last week" is NOT an author
    // announcement and must not trigger deletion.
    const header=card.querySelector('header,[data-testid*="story_header" i],[data-sf-fixture-header]');
    const profile=card.querySelector('[data-ad-rendering-role="profile_name"]');
    const area=header || (profile && profile.parentElement?.parentElement);
    const named=norm(area?.innerText || area?.textContent).slice(0,220);
    const opening=norm(card.innerText || card.textContent).slice(0,190);
    return {named,opening};
  }
  function shareAction(card) {
    const {named,opening}=announcement(card);
    // The strongest signal explicitly says "shared a video" or "shared a Reel".
    if (SHARED_VIDEO.test(named)) return 'video';
    // Div-only posts can have no author element. Use the start of the story,
    // require a name/other words before "shared", and exclude first person.
    const beforeAction=opening.split(/\b(?:shared|reposted|reshared)\b/i)[0] || '';
    const firstPerson=/\b(?:I|we|my|our)\s*$/i.test(beforeAction);
    if (!firstPerson && SHARED_VIDEO.test(opening.slice(0,145))) return 'video';
    // General shares require independent proof of VIDEO media below.
    if (RESHARED_POST.test(named)) return 'post';
    if (!firstPerson && RESHARED_POST.test(opening.slice(0,145))) return 'post';
    if (card.querySelector('[data-testid*="reshared_story" i],[data-testid*="shared_story" i]')) return 'post';
    return null;
  }
  function videoEvidence(card) {
    if (card.querySelector('video,[data-video-id],iframe[src*="youtube.com/embed" i],iframe[src*="player.vimeo" i],[data-testid*="video_player" i],[aria-label*="play video" i]')) return true;
    if (Array.from(card.querySelectorAll('a[href]')).some(a=>VIDEO_URL.test(a.getAttribute('href')||''))) return true;
    // Video preview sometimes exists only as a thumbnail and play icon.
    const playable=card.querySelector('[aria-label="Play" i],[title="Play" i],[data-testid*="video_preview" i]');
    return !!(playable && card.querySelector('img,[role="img"],[style*="background-image" i]'));
  }
  function sharedVideo(card) {
    if (groupPost(card)) return false;
    const action=shareAction(card);
    if (action==='video') return true; // placeholder needn't load first
    if (action==='post' && videoEvidence(card)) return true;
    const nested=card.querySelector('blockquote a[href], [data-testid*="shared" i] a[href]');
    return !!(nested && VIDEO_URL.test(nested.getAttribute('href')||'') && videoEvidence(card));
  }
  function blurredMedia(card) {
    // A blurred full-size media preview can remain where Facebook is still
    // loading a blocked video. Remove the card, never an innocent tiny avatar.
    const media=card.querySelectorAll('img,video,[role="img"],[style*="background-image" i]');
    for (const el of media) {
      const r=geometry(el);
      const w=r.width || Number(el.getAttribute('width')) || 0;
      const h=r.height || Number(el.getAttribute('height')) || 0;
      if (w<140 || h<100) continue;
      try {
        const css=getComputedStyle(el);
        const parent=el.parentElement && getComputedStyle(el.parentElement);
        if (/blur\s*\(\s*(?:[2-9]|[1-9]\d)\s*px/i.test((css.filter||'')+' '+(css.backdropFilter||'')+' '+(parent?.filter||''))) return true;
      } catch (_) { /* element detached */ }
    }
    return !!(media.length && card.querySelector('[aria-label*="blurred" i],[aria-label*="sensitive content" i],[data-testid*="blurred" i]'));
  }
  function classifyCard(card) {
    if (groupPost(card)) return null;
    const head=headerText(card);
    const start=norm(card.innerText || card.textContent).slice(0,225);
    if (settings.suggestions && (SUGGESTED.test(head) || /^(?:suggested for you|sponsored|recommended for you)\b/i.test(start))) return 'recommendation';
    if (settings.reelsInFeed && REEL_HEADING.test(head) && card.querySelector('a[href*="/reel/"],a[href*="/reels/"]')) return 'reels';
    if (settings.sharedVideos && sharedVideo(card)) return 'shared-video';
    if (settings.blurredPreviews && blurredMedia(card)) return 'blurred-media';
    // Only hide an identifiable Page post if there is an actual Follow action
    // beside the author (handled by filterFollows). Followed Pages are kept.
    return null;
  }
  function filterUnmarkedPosts(main) {
    // Some Facebook timelines contain no role=article or data-pagelet markers.
    // Use high-confidence header signals to find the surrounding story anyway.
    const candidates = main.querySelectorAll('span,a,button,[role="heading"],h2,h3,div');
    for (const el of candidates) {
      if (!notGlobalUI(el)) continue;
      const txt=norm(el.textContent);
      if (!txt || txt.length>130) continue;
      const signal = (settings.sharedVideos && (SHARED_VIDEO.test(txt) || RESHARED_POST.test(txt))) ||
        (settings.suggestions && SUGGESTED.test(txt)) ||
        (settings.followPosts && PAGE_LABEL.test(txt));
      if (!signal) continue;
      if (Array.from(el.children).some(c=>norm(c.textContent)===txt)) continue;
      const card=postCard(el);
      if (!card || !besideAuthor(el,card)) continue;
      const reason=classifyCard(card);
      if (reason) hide(card,reason);
    }
  }
  function filterUnmarkedBlurred(main) {
    if (!settings.blurredPreviews) return;
    for (const el of main.querySelectorAll('img,video,[role="img"],[style*="background-image" i]')) {
      if (!notGlobalUI(el)) continue;
      const card=postCard(el);
      if (card && !card.hasAttribute(HIDE) && !groupPost(card) && blurredMedia(card)) hide(card,'blurred-media');
    }
  }
  function filterExplicitCards(main) {
    const posts = main.querySelectorAll(POSTS);
    for (const el of posts) {
      if (!notGlobalUI(el) || (el.closest(POSTS) && el.closest(POSTS)!==el)) continue;
      const card=postCard(el);
      if (!card || !card.isConnected || card.hasAttribute(HIDE)) continue;
      const reason=classifyCard(card);
      if (reason) hide(card,reason);
      // Never cache visible card classification permanently: it can load later.
    }
  }
  function navFilter() {
    if (!settings.enabled || !settings.reelsInFeed || currentScope === 'profile') return;
    for (const link of document.querySelectorAll('a[href]')) {
      let url;
      try { url=new URL(link.getAttribute('href'),location.href); } catch (_) { continue; }
      if (!/(^|\.)facebook\.com$/i.test(url.hostname) || !REEL_PATH.test(url.pathname)) continue;
      if (!link.closest('nav,[role="navigation"],[role="tablist"],aside,[role="menu"],header')) continue;
      const item = link.closest('li,[role="tab"],[role="menuitem"]') ||
        (link.parentElement && link.parentElement.children.length<=3 && geometry(link.parentElement).width<260 ? link.parentElement : link);
      item.setAttribute(NAV_HIDE,'');
    }
  }
  function status() {
    if (Date.now()-lastStatusAt < 3500) return;
    lastStatusAt=Date.now();
    send({type:'sf:filterStatus', scope:settings.enabled ? currentScope : 'disabled', scans:scanCount, hidden: hiddenThisPage});
  }
  function scan() {
    if (scanning) { rescanQueued = true; return; }
    scanning = true;
    try {
      refreshScope();
      if (!settingsLoaded || !settings.enabled) {
        endLoading();
        return;
      }
      ensureCounter();
      navFilter();
      if (currentScope === 'feed') {
        const main=document.querySelector(MAIN) || document.querySelector(FEED_ROOTS);
        if (main) {
          filterReels(main);
          filterFollows(main);
          filterUnmarkedPosts(main);
          filterExplicitCards(main);
          filterUnmarkedBlurred(main);
        }
      }
      scanCount++;
      status();
    } finally {
      // Revealing acceptable cards only AFTER classification prevents most
      // video/Follow/recommendation flashes during infinite scrolling.
      releasePending();
      scanning = false;
      if (rescanQueued) { rescanQueued = false; scheduleScan(); }
    }
  }
  function scheduleScan() {
    if (scanFrame || scheduled) return;
    scheduled = true;
    // A requestAnimationFrame callback runs before paint, unlike a delayed
    // 130ms timeout. Pending units stay invisible until the scan completes.
    if (document.hidden) {
      setTimeout(()=>{scheduled=false;scan();},100);
    } else {
      scanFrame=requestAnimationFrame(()=>{
        scanFrame=0;
        scheduled=false;
        try {scan();} catch(e) {console.warn('[Social Focus] Feed scan failed',e);clearPending();endLoading();}
      });
    }
  }
  function loadSettings(next) {
    settings={...DEFAULT_SETTINGS,...(next && typeof next === 'object' ? next : {})};
    settingsLoaded=true;
    const enabled=!!settings.enabled;
    document.documentElement?.setAttribute('data-sf-enabled',enabled?'on':'off');
    // Restore any previously hidden items and rescan against the NEW settings.
    document.querySelectorAll('['+HIDE+'],['+NAV_HIDE+']').forEach(node=>{
      node.removeAttribute(HIDE);
      node.removeAttribute(NAV_HIDE);
      node.removeAttribute('data-sf-reason');
    });
    clearPending();
    if (!enabled) endLoading();
    if (!enabled || !settings.showCounter) {
      counterHost?.remove();
      counterHost=null;
      counterText=null;
    }
    updateCounterVisibility();
    scheduleScan();
  }
  function start() {
    chrome.storage.local.get(SETTINGS_KEY, data=>loadSettings(data[SETTINGS_KEY]));
    if (currentScope !== 'feed' && pathScope() === 'feed') beginLoading();
    // A mutation observer fires before the browser paints appended nodes.
    // Stage new feed cards immediately, then classify before the next paint.
    new MutationObserver(records=>{
      const childChanged = records.some(r=>r.type==='childList' && (r.addedNodes.length || r.removedNodes.length));
      const attrChanged = records.some(r=>r.type==='attributes' && !r.attributeName.startsWith('data-sf-'));
      if (!childChanged && !attrChanged) return;
      if (childChanged) {
        if (stageAddedContent(records)) scheduleScan();
        else if (location.href !== lastUrl) scheduleScan();
      } else if (attrChanged && currentScope === 'feed') scheduleScan();
    }).observe(document.documentElement,{subtree:true,childList:true,attributes:true,
      attributeFilter:['href','aria-label','role','data-pagelet','data-testid','title']});
    window.addEventListener('popstate',scheduleScan);
    window.addEventListener('hashchange',scheduleScan);
    window.addEventListener('pageshow',scheduleScan);
    document.addEventListener('DOMContentLoaded',()=>{ensureCounter();scheduleScan();},{once:true});
    document.addEventListener('visibilitychange',()=>{updateCounterVisibility();scheduleScan();});
    window.addEventListener('focus',updateCounterVisibility);
    window.addEventListener('blur',updateCounterVisibility);
    // Keep the on-page counter in sync with changes from OTHER Facebook tabs.
    chrome.storage.onChanged.addListener((changes,area)=>{
      if (area !== 'local') return;
      if (changes.sfSessionRemovedCount) setCounter(changes.sfSessionRemovedCount.newValue);
      if (changes[SETTINGS_KEY]) loadSettings(changes[SETTINGS_KEY].newValue);
    });
    // Help with missed SPA navigations or attributes changing without nodes.
    setInterval(()=>{ if (location.href!==lastUrl || (currentScope === 'feed' && !document.hidden)) scheduleScan(); },2000);
  }
  if (document.documentElement) start();
  else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
