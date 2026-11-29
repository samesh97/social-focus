SOCIAL FOCUS v1.17 — SMART, CUSTOMISABLE FEED FILTERING
=========================================================

NEW IN v1.17
- Master ON/OFF control in the extension popup. When OFF, Facebook feed
  filtering, navigation hiding, and all Reels/Shorts URL blocks are paused.
  Switching it back ON restores your individual preferences.
- Individual ON/OFF controls for shared video posts, author Follow controls,
  suggested/sponsored posts, Facebook Reels carousel/navigation, blurred
  previews, YouTube Shorts/Instagram Reels/Facebook Reels page blocking, and
  the small on-page posts-hidden counter.
- A Reset button for the posts-hidden counter and clearer live status.
- More reliable shared-video detection: removes an entire video RESHARED by
  a friend, including a placeholder-only video preview. Does not remove
  regular shared photos/text/links or original videos posted by friends.
- Keep posts from identifiable group origins even if the author shares a
  video. Posts by Pages you follow are now kept unless a separate rule
  identifies a distraction (such as a Follow button or a Reel).
- Entire posts with sufficiently large blurred media previews are hidden;
  this protection can be turned off separately.

WHAT IS NOT FILTERED
- Original text, photo, and video posts from friends.
- Ordinary shared (non-video) posts.
- Posts shown from groups.
- Your own profile and profiles you intentionally open.
- YouTube long videos and regular Facebook/Instagram pages.

IMPORTANT LIMITATIONS
- The extension filters Facebook's rendered content using visible text and
  the page's DOM; Facebook does not supply a reliable friends/followed-Pages
  relationship to the extension. The classifier uses conservative signals.
- Facebook changes its HTML frequently. Some formats may not be recognised.
  Enable or disable an individual filter when it catches something unwanted.
- Blurred previews may include actual blurred photos, not only video
  placeholders; turn this filter off if you want to keep those posts.
- Direct Reels/Shorts pages on Instagram and YouTube are blocked by Chrome's
  declarativeNetRequest rules, which the master switch also disables.
- Existing Facebook individual-profile Reel navigation exception remains.
- All settings are stored with chrome.storage.local. Counters are kept in
  local storage and deduplicated with storage.session for this browser
  session. No tracking data is transmitted to a server.

INSTALL / UPDATE
1. Extract this ZIP and replace your existing social-focus-extension files.
2. Open chrome://extensions, find Social Focus, and click Reload.
3. Refresh any open Facebook, YouTube, and Instagram tabs.
4. Open the Social Focus popup to configure the switches.

TO VERIFY
- Facebook Home: friend's original video and normal shared photo remain.
- Facebook Home: a post announcing a shared video disappears entirely.
- Facebook Home: identifiable Reels carousel, posts with Follow buttons,
  recommendations, and recognisable blurred previews disappear.
- Facebook profile: no home-feed filtering.
- Master OFF: all removed feed posts reappear; Reels/Shorts URL blocking is
  disabled. Master ON: saved per-feature preferences take effect again.
- The session counter increases only for newly counted filtered posts.

The code has been syntax-checked and its DOM-filtering behaviours tested
against simulated browser fixtures. This is not a live Facebook site test.
