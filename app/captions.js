// app/captions.js — user-supplied WebVTT caption import for the episode
// timeline. Pure, DOM-free model: captions live ON THE EPISODE (not on a
// preset or the preview), so switching Split/Stack/Spotlight or a custom
// template keeps every cue attached and rendered over the new layout. The
// preview draws active cues straight onto the stage canvas each frame, and
// because export records that same canvas, captions burn into the exported
// video at the matching times. Classic script — exposed on window.PDC.captions.
(function () {
  const PDC = (window.PDC = window.PDC || {});

  // HH:MM:SS.mmm, MM:SS.mmm, or SS.mmm -> seconds.
  function parseTimestamp(raw) {
    const s = String(raw == null ? "" : raw).trim();
    if (!s) return NaN;
    const parts = s.split(":");
    if (parts.length === 3) {
      const h = Number(parts[0]);
      const m = Number(parts[1]);
      const sec = Number(parts[2]);
      if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(sec)) return NaN;
      return h * 3600 + m * 60 + sec;
    }
    if (parts.length === 2) {
      const m = Number(parts[0]);
      const sec = Number(parts[1]);
      if (!Number.isFinite(m) || !Number.isFinite(sec)) return NaN;
      return m * 60 + sec;
    }
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  }

  // Parse a WebVTT file body into cues. Returns { ok, cues, error }.
  function parseWebVTT(text) {
    const raw = String(text == null ? "" : text).replace(/^\uFEFF/, "");
    const lines = raw.split(/\r?\n/);
    if (!lines.length || !/^WEBVTT/i.test(lines[0].trim())) {
      return { ok: false, error: "Caption file must start with a WEBVTT header." };
    }

    const cues = [];
    let i = 1;
    while (i < lines.length) {
      while (i < lines.length && !lines[i].trim()) i++;
      if (i >= lines.length) break;

      // Optional cue identifier line.
      if (lines[i].trim() && lines[i].indexOf("-->") === -1) i++;
      if (i >= lines.length) break;

      const timing = lines[i];
      const arrow = timing.indexOf("-->");
      if (arrow === -1) {
        i++;
        continue;
      }
      const startRaw = timing.slice(0, arrow).trim().split(/\s+/)[0];
      const endRaw = timing.slice(arrow + 3).trim().split(/\s+/)[0];
      const start = parseTimestamp(startRaw);
      const end = parseTimestamp(endRaw);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        return { ok: false, error: "Invalid cue timing near line " + (i + 1) + "." };
      }
      i++;

      const textLines = [];
      while (i < lines.length && lines[i].trim()) {
        textLines.push(lines[i]);
        i++;
      }
      const cueText = textLines.join("\n").trim();
      if (cueText) cues.push({ start, end, text: cueText });
    }

    if (!cues.length) return { ok: false, error: "No caption cues were found in the file." };
    cues.sort((a, b) => a.start - b.start || a.end - b.end);
    return { ok: true, cues };
  }

  function ensureCaptions(episode) {
    if (!episode.captions) episode.captions = null;
    return episode.captions;
  }

  function setCaptions(episode, meta) {
    if (!meta || !Array.isArray(meta.cues) || !meta.cues.length) return episode;
    episode.captions = {
      fileName: String(meta.fileName || "captions.vtt"),
      cues: meta.cues.map(function (c) {
        return { start: c.start, end: c.end, text: String(c.text || "").trim() };
      }),
    };
    return episode;
  }

  function clearCaptions(episode) {
    episode.captions = null;
    return episode;
  }

  function getCaptions(episode) {
    return ensureCaptions(episode);
  }

  function listCues(episode) {
    const c = getCaptions(episode);
    return c && Array.isArray(c.cues) ? c.cues.slice() : [];
  }

  // Cues scheduled over time t (seconds): start inclusive, end exclusive.
  function activeCues(episode, tSeconds) {
    const t = Number(tSeconds);
    if (!Number.isFinite(t)) return [];
    return listCues(episode).filter(function (c) {
      return t >= c.start && t < c.end;
    });
  }

  PDC.captions = {
    parseTimestamp,
    parseWebVTT,
    setCaptions,
    clearCaptions,
    getCaptions,
    listCues,
    activeCues,
  };
})();
