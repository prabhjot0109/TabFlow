import assert from "node:assert/strict";
import test from "node:test";

import {
  AUDIBLE_SIGNAL_FRAME_ID,
  canNextTrack,
  canPreviousTrack,
  getMediaTitle,
  hasMedia,
  hasRealFrameReport,
  isMediaPlaying,
  removeMediaTab,
  reportAudibleChange,
  reportMediaState,
} from "../src/background/services/media-tracker.ts";

// media-tracker persists through chrome.storage.session behind a try/catch, so
// it runs unmodified here — the reference error is swallowed and the in-memory
// maps are what these tests care about.

test("a tab going quiet from audible signal stops reporting playback but keeps its media flag", () => {
  reportMediaState(1, { hasMedia: true, isPlaying: true }, AUDIBLE_SIGNAL_FRAME_ID);
  assert.equal(hasMedia(1), true);
  assert.equal(isMediaPlaying(1), true);

  reportAudibleChange(1, false, false);

  assert.equal(isMediaPlaying(1), false, "playback must stop being reported");
  assert.equal(
    hasMedia(1),
    true,
    "a silent tab still has a media element worth offering controls for",
  );

  removeMediaTab(1);
});

test("playback state toggles back on when audio resumes", () => {
  reportMediaState(2, { hasMedia: true, isPlaying: true });
  reportMediaState(2, { hasMedia: true, isPlaying: false });
  reportMediaState(2, { hasMedia: true, isPlaying: true });

  assert.equal(isMediaPlaying(2), true);

  removeMediaTab(2);
});

test("removing a tab clears both media and playback state", () => {
  reportMediaState(3, { hasMedia: true, isPlaying: true });
  removeMediaTab(3);

  assert.equal(hasMedia(3), false);
  assert.equal(isMediaPlaying(3), false);
});

test("an omitted isPlaying leaves existing playback state untouched", () => {
  reportMediaState(4, { hasMedia: true, isPlaying: true });
  reportMediaState(4, { hasMedia: true });

  assert.equal(isMediaPlaying(4), true);

  removeMediaTab(4);
});

test("top frame with no media does not clobber playing iframe state", () => {
  reportMediaState(
    5,
    {
      hasMedia: true,
      isPlaying: true,
      canPrev: true,
      canNext: true,
      mediaTitle: "Song A — Artist",
    },
    12,
  );
  // Top frame reports no media
  reportMediaState(5, { hasMedia: false, isPlaying: false }, 0);

  assert.equal(hasMedia(5), true);
  assert.equal(isMediaPlaying(5), true);
  assert.equal(canPreviousTrack(5), true);
  assert.equal(canNextTrack(5), true);
  assert.equal(getMediaTitle(5), "Song A — Artist");
  assert.equal(hasRealFrameReport(5), true);

  removeMediaTab(5);
  assert.equal(hasMedia(5), false);
  assert.equal(hasRealFrameReport(5), false);
});

test("muting an audible tab preserves playing state while unmuting when silent clears it", () => {
  reportAudibleChange(6, true, false);
  assert.equal(isMediaPlaying(6), true);
  assert.equal(hasRealFrameReport(6), false);

  // Chrome flips audible=false when muted, even though media keeps playing
  reportAudibleChange(6, false, true);
  assert.equal(isMediaPlaying(6), true);
  assert.equal(hasMedia(6), true);

  // Unmuted and still silent -> paused
  reportAudibleChange(6, false, false);
  assert.equal(isMediaPlaying(6), false);
  assert.equal(hasMedia(6), true);

  removeMediaTab(6);
});

test("media title prefers currently playing frame over paused frame", () => {
  reportMediaState(
    7,
    { hasMedia: true, isPlaying: false, mediaTitle: "Paused Video" },
    0,
  );
  reportMediaState(
    7,
    { hasMedia: true, isPlaying: true, mediaTitle: "Playing Track" },
    4,
  );

  assert.equal(getMediaTitle(7), "Playing Track");

  removeMediaTab(7);
});
