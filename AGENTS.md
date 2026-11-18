# AGENTS.md — fb-unsend-viewer

Chrome/Chromium MV3 extension: passively captures Facebook Messenger traffic, remembers messages, and re-draws them where Facebook shows *"đã thu hồi một tin nhắn"*. Version 1.2.4, commit `87a9653`.

No build step, no bundler, no package.json, no tests. Files are loaded as-is by Chrome. All code comments and log strings are Vietnamese; identifiers are English.

---

## 1. Working loop

1. **Locate before reading.** `graphify query "<câu hỏi>"` (graph in `graphify-out/`, see §11) returns node names + line numbers in ~700 tokens. Fall back to `grep` for strings/selectors the AST does not name. Finish when you have `file:line` for the symbol you will edit.
2. **Read the neighbourhood**, not just the function: `graphify explain "<symbol>"` or `graphify path "A" "B"` shows callers/callees before you change a signature. Finish when every caller of the edited function is accounted for (the two `dlog`/`postMessage` protocols in §3 are the usual casualties).
3. **Edit** in the file's own style (§10). Finish when the diff touches only the files listed in §9's recipe for that change type.
4. **Syntax gate:** `node --check background.js` (repeat per edited `.js`). All files are classic scripts, so `--check` is valid. Finish when every edited file passes with exit 0.
5. **Graph gate** if you added/renamed/deleted a function: `graphify update .`. Finish when node count moves the expected direction (adding a function without edges means the parser could not see it).
6. **Manual browser gate** — the only real test:
   - `chrome://extensions/` → **Reload** the extension (an updated extension leaves old tabs dead, see Landmine 1).
   - F5 the Facebook tab so both content scripts re-inject.
   - Send a message from a second account, then **unsend** it; the bubble must be replaced in place with the original text/media and an `[ĐÃ GỠ]` label.
   - F5 again: the restoration must re-appear (anchor matching, §5).
   - Open the popup: record present, filter tab counts correct, media plays, export/import round-trips.
   - On failure press `Alt+Shift+D` on the Facebook tab → `fb-unsend-debug-<ts>.json` → inspect `contentWorld.contentLogs` first.

---

## 2. Runtime topology

| Context | File | World / timing | Job |
| --- | --- | --- | --- |
| Page MAIN | `injected.js` | `world:"MAIN"`, `document_start` | Hook Facebook internals, scrape payloads, decrypt view-once, emit records |
| Content (isolated) | `content.js` + `styles.css` | `document_start` | Persist records, scan chat DOM, restore bubbles, debug export |
| Service worker | `background.js` | MV3 SW | Unread badge + GitHub release check |
| Popup | `popup.html/js/css` | 400×580 popup | History list, filters, media, export/import, update banner |

```
injected.js (MAIN)                content.js (ISOLATED)            background.js (SW)
  __d wrapper, WS/XHR, IDB  --postMessage-->  storage + DOM scan     badge / release
  TextDecoder, ReStore, Fiber  <--postMessage--  SCAN_FIBER, DEBUG   ^
                        chrome.storage.local  <--------------------+ |
                                              popup.js <--------------+
```

The two worlds share **no** variables; only `window.postMessage` with the `source` envelope in §3.

---

## 3. File map (line counts at `87a9653`)

| File | Lines | Contains |
| --- | --- | --- |
| `injected.js` | 3545 | §1 log/serializers/module resolver (`1-332`), §2 text/media classification + capture+unsend state machine (`333-1042`), `TextDecoder.decode` hook (`1043-1094`), FB module instrumentation + view-once decrypt (`1095-2387`), recursive payload miners (`2388-2781`), WS/XHR/IDB hooks (`2782-3044`), React Fiber DOM scraping + inbound listener (`3045-3545`) |
| `content.js` | 4579 | Bootstrap/constants/log/storage (`1-1285`), MAIN-world message router (`1286-1325`), identity+capture+unsend upsert (`1326-1941`), E2EE revoke linking (`1943-2044`), row/thread analysis (`2046-3101`), scan engine (`3103-3715`), community-chat restore (`3717-3988`), renderers/lightbox/toast (`3990-4467`), MutationObserver boot (`4469-4579`) |
| `popup.js` | 1638 | constants+state (`9-36`), DOM cache (`38-75`), normalize/DASH (`77-238`), time+media helpers (`240-332`), toast/lightbox (`334-411`), counts/filters (`413-501`), render (`503-971`), render signature (`973-997`), storage mutations (`999-1047`), export/import (`1049-1319`), event wiring (`1321-1463`), attribution guard (`1465-1525`), update banner (`1527-1619`), `init` (`1621-1638`) |
| `background.js` | 177 | badge + release check; no message capture |
| `popup.css` | 1250 | tokens `9-29`, dark mode `31-52`, layout/cards/media |
| `styles.css` | 442 | in-chat injected UI (bubble, toast, lightbox), z-index 2147483640/2147483646 |
| `popup.html` | 247 | SVG sprite `#i-*`, `#unsent-list`, `<template>`s (`188-243`) |

---

## 4. Message protocol

Envelope, both directions: `{source, type, payload}`. MAIN→CONTENT uses `source:'FB_UNSEND_EXTENSION_MAIN'` (`injected.js:636`), CONTENT→MAIN uses `source:'FB_UNSEND_EXTENSION_CONTENT'` (`content.js:1153`). Receivers validate `event.source === window` and the `source` field (`content.js:1290`, `injected.js:3454`).

| Type | Direction | Payload | Emitted at | Consumed at |
| --- | --- | --- | --- | --- |
| `FB_MSG_CAPTURED` | MAIN→CONTENT | `{messageId,text,senderId,threadId,isSelf,senderName,personName,threadName,avatarUrl,attachments[],timestamp,capturedAt,source,isUnsent}` | `injected.js:958` | `content.js:1296` |
| `FB_MSG_UNSENT` | MAIN→CONTENT | same record, or signal-only `{isSignalOnly:true,rawMessageId,unsendNotice}` | `injected.js:1005,1040` | `content.js:1298` |
| `FB_CONTACT_AVATARS_UPDATED` | MAIN→CONTENT | `{byId:{<userId>:<url>}}` | `injected.js:694` | `content.js:1302` |
| `FB_E2EE_REVOKE_RESOLVED` | MAIN→CONTENT | `{revokeMsgId,revokedMsgId,originalMsgId,originalStanzaId,senderId,threadId,personName,threadName,senderName,avatarUrl,timestampMs,isSelf}` | `injected.js:2128` | `content.js:1943` |
| `FB_FIBER_UPDATED` | MAIN→CONTENT | `{updatedCount,msgId?}` | `injected.js:1682,3427` | `content.js:1300` |
| `FB_MEDIA_BLOB_RESULT` | MAIN→CONTENT | `{blobUrl,msgId,dataUrl?}` hoặc `{blobUrl,msgId,error}` | `injected.js` `handleBlobFetchRequest` | `content.js` `handleBlobMediaResult` |
| `FETCH_MEDIA_BLOB` | CONTENT→MAIN | `{blobUrl,msgId,mediaKind}` | `content.js` `requestBlobMediaFetch` | `injected.js` `handleBlobFetchRequest` |
| `FB_WS_RECONNECTED` | MAIN→CONTENT | `{url,time}` | `injected.js:2982` | `content.js:1313` |
| `FB_MAIN_DEBUG_DUMP` | MAIN→CONTENT | `{logs,maps,fiberDump}` | `injected.js:3527` | `content.js:1318` |
| `SCAN_FIBER` | CONTENT→MAIN | none | `content.js:1155` | `injected.js:3456` |
| `REQUEST_MAIN_DEBUG_DUMP` | CONTENT→MAIN | none | `content.js:1252` | `injected.js:3458` |

`chrome.runtime` messages:

| Type | Direction | Handler |
| --- | --- | --- |
| `INCREMENT_UNREAD_BADGE` | content→SW | `background.js:152` |
| `CLEAR_UNREAD_BADGE` | popup→SW | `background.js:163` |
| `CHECK_GITHUB_RELEASE_UPDATE` (`{force?}`) | popup→SW | `background.js:171` |
| `TRIGGER_DEBUG_EXPORT` | popup→Facebook tab | `content.js:1277` |

Renaming a `type` or payload field means editing **both** sides plus §7's popup readers; grep the literal first.

---

## 5. Storage

`chrome.storage.local` only. No IndexedDB, no network, no analytics.

| Key | Shape | Read | Written |
| --- | --- | --- | --- |
| `fb_captured_messages_v2` | `MessageRecord[]`, capped at **500** newest | `content.js:9,870` | `content.js:1131` |
| `fb_unsent_messages_v2` | `MessageRecord[]`, uncapped | `content.js:10,870` | `content.js:1132` |
| `fb_unsend_schema_v4_cleaned` | `true` migration flag | `content.js:11` | `content.js:879` |
| `fb_unsend_toast_enabled` | boolean | `content.js:12,4488` | popup toggle |
| `fb_unread_unsent_count_v2` | number | `background.js:9` | SW + content |
| `fb_unsend_update_info_v1` | `{checkedAt, latestVersion, hasUpdate, releaseUrl, releaseName?, dismissedVersion}` | `background.js:10` | `background.js:112` |
| `fb_unsend_orphaned_bridge_v1` | localStorage escape hatch, ≤200 records | `content.js:891,1068` | `content.js:1094` |

`MessageRecord` fields (built at `content.js:1573`, `1732`, `1798`, `3309`):

| Field | Meaning |
| --- | --- |
| `messageId`, `originalMessageId`, `revokeMessageId`, `fiberMsgId` | identity aliases; only `mid.$…`/`wmid.`/`otid.`/E2EE ids are authoritative (`content.js:100`) |
| `isSelf`, `senderId`, `threadId` | who/where |
| `text`, `attachments[]`, `avatarUrl` | content; images are inline WebP data URLs (§6) |
| `linkUrl` | link bài viết/video/reel khi message là share XMA (`facebook.com/reel\|watch\|share\|posts…`, `fb.watch`); render link thay cho thumbnail card |
| `personName`, `threadName`, `senderName` | display names |
| `anchorAboveText`, `anchorAboveSender`, `anchorAboveIsSelf` | the normal row directly above the unsent one (§5) |
| `timestamp`, `unsentAt`, `updatedAt`, `rowIndex`, `isUnsent` | ordering + matching |

Writes are debounced 300 ms and strip DOM references (`content.js:75`, `1110`, `1125`). Quota/exception falls back to the localStorage bridge.

---

## 6. Restore algorithm (the core)

Two passes, both in `content.js`:

**A. Map saved history onto placeholder rows** — `matchUnsentRowsFromSavedHistory()` `content.js:2883`, called from `scanChatMessagesInDom()` `content.js:3103`.

| Rule | Value | Line |
| --- | --- | --- |
| Group key | `SELF\|OTHER__person__thread__anchor` | `2932` |
| Reject record if unsent newer than row's first-seen + 3 s | `+3000 ms` | `2959` |
| Recent unsend skips anchor equality | `≤ 8000 ms` | `2971` |
| Anchor comparison | exact, lowercased | `2974` |
| Ordering inside a group | `timestamp`, then `rowIndex` | `3000` |
| Placeholder first-seen = "newly unsent" | `≤ 6000 ms` | `3457` |
| Disappeared-row buffer TTL | `25000 ms` | `3108` |
| Community-chat chain merge | `≤ 90000 ms`, skip <350 ms old | `3937`, `3837` |

**B. Render** — `renderRestoredContentInDom()` `content.js:4201` replaces the placeholder leaf with `span.fb-unsend-inline-text` + `div.fb-unsend-media-list` inside the nearest bordered bubble (`findOriginalBubbleElement()` `3990`), then flags the node: `data-fb-unsend-restored`, `-restored-mid`, `-matched-id`.

Loop protection: `alreadyRestored` short-circuit reset when mid changes (`2454-2501`), `domRowMessages` WeakMap for recycled nodes (`3213`), serialized-media comparison before re-render (`4164`).

Community chats take a different path: `restoreCommunityUnsentInDom()` `3717` inserts synthetic items under the anchor row instead of rewriting the bubble.

---

## 7. Capture side (`injected.js`) — what is hooked

| Target | Mechanism | Line |
| --- | --- | --- |
| FB module loader `window.__d` | `defineProperty` getter/setter + wrapped define | `2376`, wrapper `2292` |
| Module exports | `safeWrapFunction` (copies `name`/`length`/`toString`) | `1511` |
| `TextDecoder.prototype.decode` | prototype patch, E2EE plaintext sniff | `1046` |
| `WebSocket` ctor + `.send` | full ctor replacement + prototype patch | `2972`, `2876` |
| `XMLHttpRequest.open/send` | prototype patch, `load` listener | `2908` |
| `IDBObjectStore.put/add` | prototype patch | `3008` |
| FB ReStore tables | per-instance `put/upsert/add/replace/delete` patch | `1484` |
| React Fiber on chat rows | DOM `__reactFiber$` walk | `3340` |

View-once media: `resolveFullViewOnceMedia()` `1777` tries `MAWBridgeSendAndReceive('backend','getBlobDataUrlByPlaintextHash',…)` `1799`, else HKDF-SHA256(zero salt, `"WhatsApp Image/Video/Audio Keys"`, 112 B) + AES-CBC `1714`, strips a trailing 10-byte MAC `1755`, then probes `mmg.whatsapp.net` / `scontent.xx.fbcdn.net` / `rupload.facebook.com` `1742`.

E2EE: text sniffed in `TextDecoder` (`1043`), revocations from `applicationData.revoke` `2105` with an ASCII regex fallback `2112`; synthetic ids `e2ee_<ts>_<rand>` are later re-mapped to `mid.$` via `aliasIdMap` (`804`).

---

## 8. Media + popup contracts

- Images: captured DOM `img` → canvas resize **max 360 px** → `toDataURL('image/webp', 0.82)` → stored inline (`content.js:2327-2356`). This is why storage quota is the main scaling risk.
- Video/audio: original CDN URL kept; DASH `.mpd`/`efg=…dash_` URLs are resolved to the highest-bandwidth `<BaseURL>` (`content.js:716`, `popup.js:136`).
- Expired CDN: the popup replaces a failing `<audio>/<video>` with `.media-expired-notice` on `error` (`popup.js:539,555`); download link hidden.
- Popup record filters: `all|others|self|media` tab + thread select + free-text keyword, then day grouping (`popup.js:933-969`).
- Export payload: `{app, author, schemaVersion:4, exportedAt, unsentCount, capturedCount, unsentMessages, capturedMessages}` (`popup.js:1071`); import accepts a bare array, that object, or raw storage keys, merges by `messageId` or (same `isSelf` + same text/media length + Δt<30 s), then caps captured at 2000 (`popup.js:1266-1310`).
- Render throttling: `computeUnsentRenderSignature()` (`popup.js:973`) skips re-render when nothing visible changed — keep it in sync when adding a field that affects display.

---

## 9. Landmines

| # | Trap | Where | Rule |
| --- | --- | --- | --- |
| 1 | After reload/update, already-open tabs have no content script | manifest reload | Test only after F5; `isExtensionContextValid()` `content.js:287` degrades to the localStorage bridge |
| 2 | `safeWrapFunction` refuses classes (proto with >1 own prop) | `injected.js:1513` | Class-exported FB modules are never instrumented; hook a different export |
| 3 | `__d` may be redefined non-configurably by FB | `injected.js:2371` | Silent failure; check `window.__FB_UNSEND_MAIN_STATE__` still fills |
| 4 | E2EE text hook keys off `Error().stack.includes('Array.reduce')` | `injected.js:1058` | Pure stack-shape guess; changing V8/React breaks capture silently |
| 5 | DOM selectors are FB-generated: `div[data-scope="messages_table"]`, `div[dir="auto"]`, `h4/h5/h6`, `.x6s0dn4.x78zum5`, `data-pagelet*="ChatTab"` | `content.js:2366,2576,2185,2615,2805` | Centralise new selectors next to the existing constant; never add a one-off selector inside a loop |
| 6 | `popup.js repairPopupListsIdsAndAvatars()` heals ids/avatars **and writes storage** every load | `popup.js:578-764` | Treat as data migration; a heuristic change can blank real `senderId`/`avatarUrl` |
| 7 | `repairPollutedIdsAndAvatarsInLists()` does the same on the content side | `content.js:361` | Same caution; ids of 1-6 digits and lengths ≥14 are "suspicious" magic |
| 8 | `parseSemVer`/`isNewerVersion` duplicated | `background.js:16`, `popup.js:1527` | Change both; fallback version `'1.2.5'` is hard-coded at `popup.js:1551,1593` |
| 9 | Lightbox only renders `<img>` | `popup.html:163` | `applyDownloadLink` accepts audio/video but the lightbox does not; keep lightbox image-only |
| 10 | Cross-origin CDN links cannot use `download` | `popup.js:391` | External URLs open a new tab by design |
| 11 | Observer deliberately waits 1 s | `content.js:4470` | Avoids React error #418; do not "optimise" the delay away |
| 12 | SVG icons are built with DOM calls, not `innerHTML` | `content.js:4013` | CSP on facebook.com blocks inline SVG strings |
| 13 | React re-renders wipe `data-fb-*` flags and recycle row nodes | `injected.js:3361`, `content.js:3213` | Restoration must survive a wiped node: rely on the WeakMap + mid comparison |
| 14 | Storage has no byte cap, only 500 records of inline WebP | `content.js:14` | Any new per-record blob multiplies quota risk; measure before adding |
| 15 | Lightbox z-index (100) > confirm modal (90) | `popup.css:1061,1118` | A modal opened from the lightbox sits underneath |
| 16 | `clearAllUnsentMessages` keeps captured history | `popup.js:1356` | Footer counters still show captured; not a bug |

---

## 10. Conventions

- **Comments/log text Vietnamese, identifiers English.** Section dividers: `// ====`, `// ===== Tên =====`, `// ── … ──`. 2-space indent, single quotes, semicolons, `function` declarations for top-level code.
- **Logging**: `dlog(tag, '#hexcolor', message, obj)` → in-memory ring buffer (`MAX_LOG_ENTRIES = 600`), never `console.*`. Tags are bare uppercase (`INIT`, `CAPTURED`, `UNSENT-HIT`, `RESTORE-MISS`). Colours: `#4cd137/#00b894` success, `#fdcb6e` warn, `#e84118/#d63031` error, `#00cec9` merge.
- **Errors**: `try { … } catch (_) {}` everywhere by design (a thrown hook would break Facebook). Only storage failures log.
- **Storage keys** are versioned `fb_*_vN`; bumping the schema means a migration branch in `loadFromStorage()` `content.js:863` plus a fresh `_cleaned` flag — never reuse an old key with a new shape.
- **New DOM flags** use `data-fb-unsend-*` / `data-fb-*` and are stripped before persistence (`stripDomReferences` `content.js:75`).
- **CSS**: popup tokens live in `popup.css:9-29`, dark mode is `@media (prefers-color-scheme: dark)` only (no toggle, no class); in-chat UI belongs in `styles.css` with `fb-unsend-*` classes and near-max z-index.
- **Version bump** = `manifest.json` `version` + README badge + `popup.js` fallback version strings.
- **Licence**: Non-Commercial & Strict Attribution (author `binhake`). Any fork keeps the author name, repo link and the in-app `© binhake` credit (`popup.js:1469` enforces it at runtime) — that is a legal requirement of this project, not a style choice.

### Recipes

| Change | Touch | Verify |
| --- | --- | --- |
| New captured field | `injected.js` emit + `content.js` record store + `popup.js` card render + export/import | unsend → popup shows it → export → import round-trip |
| New restore heuristic | `content.js:2883`/`3103` only | F5 twice, 1-1 + group + community chat, no duplicate bubbles |
| New media type | `content.js:229/4100`, `popup.js:359/529` | bubble render + popup render + download + expired-CDN path |
| New popup control | `popup.html` + `cacheDom` + `bindEvents` + `renderList`/signature | filter counts + search + dark mode |
| New FB hook | `injected.js` §5, guarded by `__fbUnsendWrapped`/WeakSet | `window.__FB_UNSEND_MAIN_STATE__` fills; no console errors on load |

---

## 11. Graphify (token-cheap code lookup)

`graphify` 0.9.103 is installed (`uv tool install "graphifyy[mcp]"`); the graph for this repo is committed in `graphify-out/` (255 nodes, 754 edges, 16 communities — AST only, no LLM, no API key).

```bash
graphify query "how is an unsent message restored in the DOM" --budget 700
graphify explain "scanChatMessagesInDom()"
graphify path "handleUnsentEvent()" "renderRestoredContentInDom()"
graphify affected "upsertUnsentRecord()"      # reverse blast radius
graphify god-nodes --top 10
graphify update .                             # after structural edits
graphify extract . --code-only                # full rebuild
```

Prefer a graph query over opening `content.js` (4579 lines) or `injected.js` (3545 lines). `graphify-out/GRAPH_REPORT.md` has the god nodes, communities and surprises; `graphify-out/graph.html` is the interactive map.

Local MCP server (read-only, 10 tools: `query_graph`, `get_node`, `get_neighbors`, `get_community`, `god_nodes`, `graph_stats`, `shortest_path`, `list_prs`, `get_pr_impact`, `triage_prs`) is registered in `opencode.json`; it serves `graphify-out/graph.json` over stdio. Note: the hosted `graphify.com` docs advertise `graphify_callers`/`graphify_callees`/`graphify_trace`, which the **local** server does not expose — use `get_neighbors` / `shortest_path` instead.

Measured on this repo: 12,750 words of source ≈ 17k tokens naive vs ~5k per graph query (3.4×), and line numbers in the graph match the files.
