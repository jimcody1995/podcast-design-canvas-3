// app/riverside-import.js — parse Riverside-style episode share links that encode
// separate synced speaker track URLs (host, guest1, guest2). Pure, DOM-free
// string/URL work: no network, no Riverside sign-in, no private API calls.
// Classic script — exposed on window.PDC.riversideImport.
(function () {
  const PDC = (window.PDC = window.PDC || {});

  const RIVERSIDE_HOST_RE = /(^|\.)riverside\.(fm|com)$/i;
  const VIDEO_EXT_RE = /\.(webm|mp4|mov|m4v|ogg|ogv|mkv)(\?|#|$)/i;

  function isRiversideHost(hostname) {
    return RIVERSIDE_HOST_RE.test(String(hostname || "").toLowerCase());
  }

  function isTrackUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return false;
    try {
      const u = new URL(s);
      if (u.protocol !== "http:" && u.protocol !== "https:") return false;
      if (VIDEO_EXT_RE.test(u.pathname)) return true;
      return /\/(video|track|media)\//i.test(u.pathname);
    } catch (e) {
      return false;
    }
  }

  function trackNameFromUrl(url, fallback) {
    try {
      const parts = new URL(url).pathname.split("/").filter(Boolean);
      const last = parts[parts.length - 1] || "";
      if (last) return decodeURIComponent(last.split("?")[0]);
    } catch (e) {
      /* fall through */
    }
    return fallback || "track.webm";
  }

  function normalizeTracksObject(obj) {
    const out = {};
    if (!obj || typeof obj !== "object") return out;
    ["host", "guest1", "guest2"].forEach(function (bucket) {
      const raw = obj[bucket] || obj[bucket + "_track"] || obj[bucket.replace("guest", "guest_")];
      if (!raw) return;
      const url = String(raw).trim();
      if (isTrackUrl(url)) out[bucket] = url;
    });
    return out;
  }

  function parseTracksJson(raw) {
    try {
      return normalizeTracksObject(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  function tracksFromHash(hash) {
    const h = String(hash || "").replace(/^#/, "");
    if (!h) return null;
    const pdc = h.match(/(?:^|&)pdc-tracks=([^&]+)/) || h.match(/^pdc-tracks=([^&]+)/);
    if (pdc) {
      try {
        return parseTracksJson(decodeURIComponent(pdc[1]));
      } catch (e) {
        return null;
      }
    }
    const tracks = h.match(/(?:^|&)tracks=([^&]+)/) || h.match(/^tracks=([^&]+)/);
    if (tracks) {
      try {
        return parseTracksJson(decodeURIComponent(tracks[1]));
      } catch (e) {
        return null;
      }
    }
    if (h.charAt(0) === "{") return parseTracksJson(h);
    return null;
  }

  function tracksFromQuery(search) {
    const params = new URLSearchParams(String(search || "").replace(/^\?/, ""));
    const obj = {
      host: params.get("host_track") || params.get("host"),
      guest1: params.get("guest1_track") || params.get("guest1"),
      guest2: params.get("guest2_track") || params.get("guest2"),
    };
    const tracks = normalizeTracksObject(obj);
    return Object.keys(tracks).length ? tracks : null;
  }

  // Parse a pasted Riverside-style link (or bare tracks JSON) into bucket -> URL.
  function parseRiversideLink(input) {
    const raw = String(input == null ? "" : input).trim();
    if (!raw) {
      return { ok: false, tracks: {}, error: "Paste a Riverside episode share link first." };
    }

    if (raw.charAt(0) === "{") {
      const tracks = parseTracksJson(raw);
      if (tracks && Object.keys(tracks).length) {
        return { ok: true, tracks: tracks, error: "" };
      }
      return { ok: false, tracks: {}, error: "That JSON does not include playable speaker track URLs." };
    }

    let url;
    try {
      url = new URL(raw);
    } catch (e) {
      return { ok: false, tracks: {}, error: "That is not a valid Riverside episode link." };
    }

    if (!isRiversideHost(url.hostname)) {
      return {
        ok: false,
        tracks: {},
        error: "Only Riverside-style share links are supported (riverside.fm or riverside.com).",
      };
    }

    let tracks = tracksFromHash(url.hash);
    if (!tracks || !Object.keys(tracks).length) tracks = tracksFromQuery(url.search);
    if (!tracks || !Object.keys(tracks).length) {
      return {
        ok: false,
        tracks: {},
        error: "That Riverside link does not include importable speaker track URLs.",
      };
    }

    return { ok: true, tracks: tracks, error: "" };
  }

  function mediaDescriptorForTrack(bucket, trackUrl) {
    return {
      name: trackNameFromUrl(trackUrl, bucket + ".webm"),
      size: 0,
      type: "video/webm",
      url: trackUrl,
      source: "riverside",
    };
  }

  // Apply parsed tracks to an episode model (does not touch preview/DOM).
  function applyTracksToEpisode(episode, tracks) {
    const E = PDC.episode;
    if (!E) return { ok: false, count: 0, error: "Episode model unavailable." };
    const keys = Object.keys(tracks || {});
    if (!keys.length) return { ok: false, count: 0, error: "No speaker tracks were found in that link." };
    let count = 0;
    keys.forEach(function (bucket) {
      const trackUrl = tracks[bucket];
      if (!trackUrl) return;
      E.assignMedia(episode, bucket, mediaDescriptorForTrack(bucket, trackUrl));
      count++;
    });
    return { ok: count > 0, count: count, error: count ? "" : "No speaker tracks were found in that link." };
  }

  PDC.riversideImport = {
    isRiversideHost,
    isTrackUrl,
    parseRiversideLink,
    mediaDescriptorForTrack,
    applyTracksToEpisode,
  };
})();
