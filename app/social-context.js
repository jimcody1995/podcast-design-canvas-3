// app/social-context.js — derive speaker names from per-bucket social links and
// use them to normalize obvious misspellings in imported caption text. Pure,
// DOM-free string work: no network, no scraping, no automatic transcription.
// Classic script — exposed on window.PDC.socialContext.
(function () {
  const PDC = (window.PDC = window.PDC || {});

  function levenshtein(a, b) {
    const s = String(a).toLowerCase();
    const t = String(b).toLowerCase();
    if (s === t) return 0;
    const m = s.length;
    const n = t.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      const swap = prev;
      prev = curr;
      curr = swap;
    }
    return prev[n];
  }

  // True when `candidate` is a close misspelling of `correct` (not already exact).
  function isCloseMisspelling(candidate, correct) {
    if (!candidate || !correct) return false;
    const c = String(correct);
    const w = String(candidate);
    if (w.toLowerCase() === c.toLowerCase()) return false;
    if (c.length < 4 || w.length < 4) return false;
    if (Math.abs(w.length - c.length) > 2) return false;
    const maxDist = c.length <= 6 ? 1 : 2;
    return levenshtein(w, c) <= maxDist;
  }

  // Canonical speaker names implied by entered social links (host, guest1, guest2).
  function namesFromEpisode(episode) {
    const E = PDC.episode;
    const P = PDC.presets;
    if (!E || !P) return [];
    const names = [];
    P.SPEAKER_BUCKETS.forEach(function (bucket) {
      const link = E.getSocialLink(episode, bucket);
      if (!link) return;
      const name = E.deriveHandle(link);
      if (name && names.indexOf(name) === -1) names.push(name);
    });
    return names.sort(function (a, b) { return b.length - a.length; });
  }

  // Replace close misspellings of social-derived names in caption text.
  function correctCaptionText(episode, text) {
    const names = namesFromEpisode(episode);
    if (!names.length) return String(text == null ? "" : text);
    return String(text).replace(/\b[\w'-]+\b/g, function (word) {
      for (let i = 0; i < names.length; i++) {
        if (isCloseMisspelling(word, names[i])) return names[i];
      }
      return word;
    });
  }

  function correctCueTexts(episode, cues) {
    return (cues || []).map(function (cue) {
      return { start: cue.start, end: cue.end, text: correctCaptionText(episode, cue.text) };
    });
  }

  function countCorrections(rawCues, correctedCues) {
    let n = 0;
    for (let i = 0; i < rawCues.length; i++) {
      if (rawCues[i].text !== correctedCues[i].text) n++;
    }
    return n;
  }

  PDC.socialContext = {
    levenshtein,
    isCloseMisspelling,
    namesFromEpisode,
    correctCaptionText,
    correctCueTexts,
    countCorrections,
  };
})();
