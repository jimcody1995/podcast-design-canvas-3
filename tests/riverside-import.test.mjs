// tests/riverside-import.test.mjs — Riverside-style link parsing and episode import.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPDC } from "./_load.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PDC = loadPDC(root);
const R = PDC.riversideImport;
const E = PDC.episode;

const TRACKS = {
  host: "http://127.0.0.1:9999/host.webm",
  guest1: "http://127.0.0.1:9999/guest1.webm",
  guest2: "http://127.0.0.1:9999/guest2.webm",
};

function riversideLink(tracks) {
  return "https://riverside.fm/studio/recordings/pdc-test#pdc-tracks="
    + encodeURIComponent(JSON.stringify(tracks));
}

test("parseRiversideLink reads pdc-tracks hash on riverside.fm URLs", () => {
  const parsed = R.parseRiversideLink(riversideLink(TRACKS));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.tracks, TRACKS);
});

test("parseRiversideLink reads host_track query params", () => {
  const link = "https://riverside.fm/studio/s/abc?host_track="
    + encodeURIComponent(TRACKS.host)
    + "&guest1_track=" + encodeURIComponent(TRACKS.guest1)
    + "&guest2_track=" + encodeURIComponent(TRACKS.guest2);
  const parsed = R.parseRiversideLink(link);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.tracks, TRACKS);
});

test("parseRiversideLink rejects non-Riverside hosts", () => {
  const parsed = R.parseRiversideLink(
    "https://example.com/studio/x#pdc-tracks=" + encodeURIComponent(JSON.stringify(TRACKS)),
  );
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /Riverside/i);
});

test("parseRiversideLink rejects Riverside links without track URLs", () => {
  const parsed = R.parseRiversideLink("https://riverside.fm/studio/recordings/empty");
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /track/i);
});

test("applyTracksToEpisode assigns host, guest1, and guest2 buckets", () => {
  const ep = E.createEpisode({});
  const result = R.applyTracksToEpisode(ep, TRACKS);
  assert.equal(result.ok, true);
  assert.equal(result.count, 3);
  assert.equal(E.assignedBuckets(ep).join(","), "host,guest1,guest2");
  assert.equal(ep.media.host.url, TRACKS.host);
  assert.equal(ep.media.guest2.name, "guest2.webm");
});

test("invalid link parse does not mutate episode media", () => {
  const ep = E.createEpisode({});
  E.assignMedia(ep, "host", { name: "keep.webm", size: 1, type: "video/webm" });
  const parsed = R.parseRiversideLink("https://riverside.fm/studio/recordings/no-tracks");
  assert.equal(parsed.ok, false);
  assert.equal(ep.media.host.name, "keep.webm");
  assert.equal(E.assignedBuckets(ep).length, 1);
});

test("imported tracks make episode composable with only two speakers", () => {
  const ep = E.createEpisode({});
  R.applyTracksToEpisode(ep, { host: TRACKS.host, guest1: TRACKS.guest1 });
  assert.equal(E.canCompose(ep), true);
});
