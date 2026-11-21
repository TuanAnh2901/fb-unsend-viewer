/**
 * dash-utils.js — shared DASH MPD helpers.
 * Loaded before injected.js / content.js (manifest) and before popup.js (popup.html).
 * Defines globals used by all three worlds.
 */
(function () {
  function _unvault(str) {
    const fn =
      (typeof unvaultString === 'function' && unvaultString) ||
      (typeof globalThis !== 'undefined' && typeof globalThis.unvaultString === 'function' && globalThis.unvaultString) ||
      (typeof window !== 'undefined' && typeof window.unvaultString === 'function' && window.unvaultString);
    if (typeof fn === 'function') {
      try { return fn(str); } catch (_) { return str; }
    }
    return str;
  }

  function isDashMpdXmlString(str) {
    if (!str || typeof str !== 'string') return false;
    const trimmed = _unvault(str).trim();
    return (
      /^<\?xml\b/i.test(trimmed) ||
      /^<MPD\b/i.test(trimmed) ||
      trimmed.includes('urn:mpeg:dash:schema:mpd')
    );
  }

  function extractDashMpdVideoUrl(str) {
    if (!str || typeof str !== 'string') return null;
    const trimmed = _unvault(str).trim();
    if (!isDashMpdXmlString(trimmed) || !trimmed.includes('<BaseURL>')) return null;

    let bestVideoUrl = null;
    let bestBandwidth = -1;
    let fallbackUrl = null;

    const repRegex = /<Representation\b([^>]*)>[\s\S]*?<BaseURL>([\s\S]*?)<\/BaseURL>/gi;
    let match;
    while ((match = repRegex.exec(trimmed)) !== null) {
      const attrs = match[1] || '';
      const rawUrl = (match[2] || '').trim().replace(/&amp;/g, '&');
      if (!/^https?:\/\//i.test(rawUrl)) continue;
      if (!fallbackUrl) fallbackUrl = rawUrl;

      const isAudio = /mimeType=["']audio\//i.test(attrs);
      const isVideo = /mimeType=["']video\//i.test(attrs) || !isAudio;
      if (isVideo) {
        const bwMatch = attrs.match(/bandwidth=["'](\d+)["']/i);
        const bw = bwMatch ? parseInt(bwMatch[1], 10) : 0;
        if (bw >= bestBandwidth) {
          bestBandwidth = bw;
          bestVideoUrl = rawUrl;
        }
      }
    }

    if (bestVideoUrl) return bestVideoUrl;
    if (fallbackUrl) return fallbackUrl;

    const baseMatch = trimmed.match(/<BaseURL>([\s\S]*?)<\/BaseURL>/i);
    if (baseMatch && baseMatch[1]) {
      const url = baseMatch[1].trim().replace(/&amp;/g, '&');
      if (/^https?:\/\//i.test(url)) return url;
    }
    return null;
  }

  // Link bài viết/video/reel được share qua Messenger (XMA story card)
  const SHARE_LINK_REGEX =
    /(?:facebook\.com\/(?:reel|watch|share|story|permalink|photo|posts|videos|groups\/[^/]+\/(?:posts|permalink))\b|fb\.watch\/)/i;

  function isFacebookShareLink(url) {
    return typeof url === 'string' && SHARE_LINK_REGEX.test(url);
  }

  function formatShareLinkLabel(url) {
    try {
      const u = new URL(url);
      const path = u.pathname.replace(/\/+$/, '');
      const short = `${u.hostname.replace(/^www\./, '')}${path}`;
      if (/\/reel\//i.test(path)) return `▶ Reel · ${short}`;
      if (/\/watch|\/videos?\//i.test(path)) return `▶ Video · ${short}`;
      return `🔗 ${short}`;
    } catch (_) {
      return url;
    }
  }

  // CDN Facebook trả cùng một file qua nhiều biến thể query (?stp=dst-webp…, _nc_cat=…).
  // Bỏ query/hash để gộp bản sao; data: URL giữ nguyên vì nội dung khác nhau.
  function canonicalAttachmentKey(url) {
    if (typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return trimmed;
    try {
      const u = new URL(trimmed);
      return u.pathname || trimmed;
    } catch (_) {
      return trimmed.split(/[?#]/)[0];
    }
  }

  // Expose as globals (top-level function names preserved for callers).
  self.canonicalAttachmentKey = canonicalAttachmentKey;
  try { globalThis.canonicalAttachmentKey = canonicalAttachmentKey; } catch (_) {}
  self.isFacebookShareLink = isFacebookShareLink;
  self.formatShareLinkLabel = formatShareLinkLabel;
  if (typeof window !== 'undefined') {
    window.isFacebookShareLink = isFacebookShareLink;
    window.formatShareLinkLabel = formatShareLinkLabel;
  }
  try { globalThis.isFacebookShareLink = isFacebookShareLink; } catch (_) {}
  try { globalThis.formatShareLinkLabel = formatShareLinkLabel; } catch (_) {}

  // Expose as globals (top-level function names preserved for callers).
  self.isDashMpdXmlString = isDashMpdXmlString;
  self.extractDashMpdVideoUrl = extractDashMpdVideoUrl;
  if (typeof window !== 'undefined') {
    window.isDashMpdXmlString = isDashMpdXmlString;
    window.extractDashMpdVideoUrl = extractDashMpdVideoUrl;
  }
  // Also define bare function declarations for code that calls them as free identifiers
  // within the same script scope (classic scripts share global scope).
  try { globalThis.isDashMpdXmlString = isDashMpdXmlString; } catch (_) {}
  try { globalThis.extractDashMpdVideoUrl = extractDashMpdVideoUrl; } catch (_) {}
})();
