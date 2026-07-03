// tests/captions.test.mjs — WebVTT caption import: parsing, [start, end)
// activation semantics, and persistence across preset and template switches.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPDC } from "./_load.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PDC = loadPDC(root);
const C = PDC.captions;
const E = PDC.episode;

const SAMPLE_VTT = `WEBVTT

00:00:00.000 --> 00:00:03.000
FIRST CAPTION LINE

00:00:04.000 --> 00:00:07.000
SECOND CAPTION LINE
`;

test("parseTimestamp accepts WebVTT time forms", () => {
  assert.equal(C.parseTimestamp("00:00:03.000"), 3);
  assert.equal(C.parseTimestamp("00:01:05.500"), 65.5);
  assert.equal(C.parseTimestamp("01:05.5"), 65.5);
  assert.equal(C.parseTimestamp("5.25"), 5.25);
});

test("parseWebVTT extracts timed cues from a valid file", () => {
  const parsed = C.parseWebVTT(SAMPLE_VTT);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.cues.length, 2);
  assert.equal(parsed.cues[0].text, "FIRST CAPTION LINE");
  assert.equal(parsed.cues[0].start, 0);
  assert.equal(parsed.cues[0].end, 3);
  assert.equal(parsed.cues[1].text, "SECOND CAPTION LINE");
  assert.equal(parsed.cues[1].start, 4);
  assert.equal(parsed.cues[1].end, 7);
});

test("parseWebVTT rejects invalid files", () => {
  assert.equal(C.parseWebVTT("not vtt").ok, false);
  assert.equal(C.parseWebVTT("WEBVTT\n\n").ok, false);
  assert.match(C.parseWebVTT("WEBVTT\n\n00:00:00.000 --> bad\nx").error, /timing/i);
});

test("setCaptions stores cues on the episode", () => {
  const ep = E.createEpisode({});
  const parsed = C.parseWebVTT(SAMPLE_VTT);
  C.setCaptions(ep, { fileName: "episode.vtt", cues: parsed.cues });
  assert.equal(ep.captions.fileName, "episode.vtt");
  assert.equal(ep.captions.cues.length, 2);
  assert.equal(C.getCaptions(ep).cues[0].text, "FIRST CAPTION LINE");
});

test("clearCaptions removes imported captions", () => {
  const ep = E.createEpisode({});
  const parsed = C.parseWebVTT(SAMPLE_VTT);
  C.setCaptions(ep, { fileName: "episode.vtt", cues: parsed.cues });
  C.clearCaptions(ep);
  assert.equal(ep.captions, null);
  assert.deepEqual(C.listCues(ep), []);
});

test("activeCues is start-inclusive and end-exclusive", () => {
  const ep = E.createEpisode({});
  C.setCaptions(ep, { fileName: "episode.vtt", cues: C.parseWebVTT(SAMPLE_VTT).cues });
  const texts = (t) => C.activeCues(ep, t).map((c) => c.text);
  assert.deepEqual(texts(0), ["FIRST CAPTION LINE"]);
  assert.deepEqual(texts(1.5), ["FIRST CAPTION LINE"]);
  assert.deepEqual(texts(3), []);
  assert.deepEqual(texts(3.5), []);
  assert.deepEqual(texts(4), ["SECOND CAPTION LINE"]);
  assert.deepEqual(texts(5), ["SECOND CAPTION LINE"]);
  assert.deepEqual(texts(7), []);
});

test("captions live on the episode and survive preset and template switches", () => {
  const ep = E.createEpisode({});
  C.setCaptions(ep, { fileName: "episode.vtt", cues: C.parseWebVTT(SAMPLE_VTT).cues });
  const before = JSON.stringify(ep.captions);
  for (const preset of ["stack", "spotlight", "split"]) {
    E.setPreset(ep, preset);
    assert.equal(JSON.stringify(ep.captions), before, `captions unchanged on ${preset}`);
    assert.deepEqual(C.activeCues(ep, 1.5).map((c) => c.text), ["FIRST CAPTION LINE"]);
    assert.deepEqual(C.activeCues(ep, 5).map((c) => c.text), ["SECOND CAPTION LINE"]);
  }
  const tpl = PDC.templates.saveTemplate("Caption layout", { host: { x: 0, y: 0, w: 50, h: 100 } });
  E.setPreset(ep, tpl.id);
  assert.equal(JSON.stringify(ep.captions), before, "captions unchanged on a custom template");
});

test("resetEpisode clears captions", () => {
  const ep = E.createEpisode({});
  C.setCaptions(ep, { fileName: "episode.vtt", cues: C.parseWebVTT(SAMPLE_VTT).cues });
  E.resetEpisode(ep);
  assert.equal(ep.captions, null);
});
