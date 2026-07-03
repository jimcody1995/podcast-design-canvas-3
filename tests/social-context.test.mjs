// tests/social-context.test.mjs — social-link-derived names correct caption misspellings.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPDC } from "./_load.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PDC = loadPDC(root);
const S = PDC.socialContext;
const E = PDC.episode;
const C = PDC.captions;

const MISSPELLED_VTT = `WEBVTT

00:00:00.000 --> 00:00:03.000
Welcome hostpersn

00:00:04.000 --> 00:00:07.000
Thanks guestpersn
`;

test("isCloseMisspelling detects one- and two-character typos", () => {
  assert.equal(S.isCloseMisspelling("hostpersn", "hostperson"), true);
  assert.equal(S.isCloseMisspelling("gueestperson", "guestperson"), true);
  assert.equal(S.isCloseMisspelling("hostperson", "hostperson"), false);
  assert.equal(S.isCloseMisspelling("totallydifferent", "hostperson"), false);
  assert.equal(S.isCloseMisspelling("cat", "hostperson"), false);
});

test("namesFromEpisode collects handles from social links only", () => {
  const ep = E.createEpisode({});
  assert.deepEqual(S.namesFromEpisode(ep), []);
  E.setSocialLink(ep, "host", "https://x.com/hostperson");
  E.setSocialLink(ep, "guest1", "https://x.com/guestperson");
  assert.deepEqual(S.namesFromEpisode(ep), ["guestperson", "hostperson"]);
});

test("correctCaptionText fixes close misspellings using social context", () => {
  const ep = E.createEpisode({});
  E.setSocialLink(ep, "host", "https://x.com/hostperson");
  E.setSocialLink(ep, "guest1", "https://x.com/guestperson");
  assert.equal(
    S.correctCaptionText(ep, "Welcome hostpersn and guestpersn"),
    "Welcome hostperson and guestperson",
  );
});

test("correctCaptionText leaves text unchanged without social links", () => {
  const ep = E.createEpisode({});
  assert.equal(S.correctCaptionText(ep, "Welcome hostpersn"), "Welcome hostpersn");
});

test("importCaptionMoments stores corrected caption text on moments", () => {
  const ep = E.createEpisode({});
  E.setSocialLink(ep, "host", "https://x.com/hostperson");
  E.setSocialLink(ep, "guest1", "https://x.com/guestperson");
  const result = C.importCaptionMoments(ep, MISSPELLED_VTT);
  assert.equal(result.ok, true);
  assert.equal(result.count, 2);
  assert.equal(result.corrections, 2);
  const texts = PDC.moments.listMoments(ep).filter((m) => m.type === "caption").map((m) => m.text);
  assert.deepEqual(texts, ["Welcome hostperson", "Thanks guestperson"]);
});

test("corrected captions survive preset switches", () => {
  const ep = E.createEpisode({});
  E.setSocialLink(ep, "host", "https://x.com/hostperson");
  E.setSocialLink(ep, "guest1", "https://x.com/guestperson");
  C.importCaptionMoments(ep, MISSPELLED_VTT);
  const before = PDC.moments.listMoments(ep).map((m) => m.text).join("|");
  E.setPreset(ep, "stack");
  E.setPreset(ep, "spotlight");
  assert.equal(PDC.moments.listMoments(ep).map((m) => m.text).join("|"), before);
});
