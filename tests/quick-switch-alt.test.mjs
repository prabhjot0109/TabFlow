import assert from "node:assert/strict";
import test from "node:test";

import {
  isAltKeyEvent,
  shortcutUsesAlt,
  shouldCommitBecauseAltReleasedBeforeShow,
  shouldCommitOnQuickSwitchKeyDown,
  shouldCommitOnQuickSwitchKeyUp,
  shouldCommitOnQuickSwitchPointer,
  shouldObserveAltDownFromKeyEvent,
  shouldObserveAltUpFromKeyUp,
  shouldStartUntrackedAltAutoCommit,
} from "../src/content/input/quick-switch-alt.ts";

test("recognizes Alt release from key, code, or keyCode", () => {
  assert.equal(isAltKeyEvent({ key: "Alt" }), true);
  assert.equal(isAltKeyEvent({ key: "AltGraph" }), true);
  assert.equal(isAltKeyEvent({ code: "AltLeft" }), true);
  assert.equal(isAltKeyEvent({ code: "AltRight" }), true);
  assert.equal(isAltKeyEvent({ keyCode: 18 }), true);
  assert.equal(isAltKeyEvent({ key: "q", code: "KeyQ" }), false);
});

test("commits on Alt keyup and on a later keyup after Alt was released", () => {
  assert.equal(
    shouldCommitOnQuickSwitchKeyUp({ key: "Alt", altKey: false }, false),
    true,
  );
  assert.equal(
    shouldCommitOnQuickSwitchKeyUp({ key: "q", altKey: false }, true),
    true,
  );
  assert.equal(
    shouldCommitOnQuickSwitchKeyUp({ key: "q", altKey: true }, true),
    false,
  );
  assert.equal(
    shouldCommitOnQuickSwitchKeyUp({ key: "q", altKey: false }, false),
    false,
  );
});

test("recovers a missed Alt release from a later non-navigation keydown", () => {
  assert.equal(
    shouldCommitOnQuickSwitchKeyDown({ key: "q", altKey: false }, true),
    true,
  );
  assert.equal(
    shouldCommitOnQuickSwitchKeyDown({ key: "q", altKey: true }, true),
    false,
  );
  assert.equal(
    shouldCommitOnQuickSwitchKeyDown({ key: "ArrowRight", altKey: false }, true),
    false,
  );
  assert.equal(
    shouldCommitOnQuickSwitchKeyDown({ key: "Enter", altKey: false }, true),
    false,
  );
});

test("commits when the pointer moves after Alt is no longer held", () => {
  assert.equal(shouldCommitOnQuickSwitchPointer({ altKey: false }, true), true);
  assert.equal(shouldCommitOnQuickSwitchPointer({ altKey: true }, true), false);
  assert.equal(shouldCommitOnQuickSwitchPointer({ altKey: false }, false), false);
});

test("commits when Alt was released before the overlay finished opening", () => {
  assert.equal(
    shouldCommitBecauseAltReleasedBeforeShow(true, false, 1000, 1400),
    true,
  );
  assert.equal(
    shouldCommitBecauseAltReleasedBeforeShow(true, true, 1000, 1400),
    false,
  );
  assert.equal(
    shouldCommitBecauseAltReleasedBeforeShow(true, false, 1000, 4000),
    false,
  );
  assert.equal(
    shouldCommitBecauseAltReleasedBeforeShow(false, false, 1000, 1400),
    false,
  );
  assert.equal(
    shouldCommitBecauseAltReleasedBeforeShow(
      true,
      false,
      1000,
      1400,
      undefined,
      false,
    ),
    false,
  );
});

test("observes Alt held/released from modifier state even without Alt key event", () => {
  assert.equal(shouldObserveAltDownFromKeyEvent({ key: "Alt" }), true);
  assert.equal(
    shouldObserveAltDownFromKeyEvent({ key: "q", altKey: true }),
    true,
  );
  assert.equal(
    shouldObserveAltDownFromKeyEvent({ key: "q", altKey: false }),
    false,
  );

  assert.equal(shouldObserveAltUpFromKeyUp({ key: "Alt" }, false), true);
  assert.equal(
    shouldObserveAltUpFromKeyUp({ key: "q", altKey: false }, true),
    true,
  );
  assert.equal(
    shouldObserveAltUpFromKeyUp({ key: "q", altKey: true }, true),
    false,
  );
  assert.equal(
    shouldObserveAltUpFromKeyUp({ key: "q", altKey: false }, false),
    false,
  );
});

test("starts untracked Alt auto-commit only when invoked via Alt without observed Alt state", () => {
  assert.equal(
    shouldStartUntrackedAltAutoCommit({
      invokedViaAltShortcut: true,
      altHeld: false,
      releasedBeforeShow: false,
    }),
    true,
  );
  assert.equal(
    shouldStartUntrackedAltAutoCommit({
      invokedViaAltShortcut: true,
      altHeld: true,
      releasedBeforeShow: false,
    }),
    false,
  );
  assert.equal(
    shouldStartUntrackedAltAutoCommit({
      invokedViaAltShortcut: true,
      altHeld: false,
      releasedBeforeShow: true,
    }),
    false,
  );
  assert.equal(
    shouldStartUntrackedAltAutoCommit({
      invokedViaAltShortcut: false,
      altHeld: false,
      releasedBeforeShow: false,
    }),
    false,
  );
});

test("detects whether a command shortcut uses Alt/Option", () => {
  assert.equal(shortcutUsesAlt("Alt+Q"), true);
  assert.equal(shortcutUsesAlt("Ctrl+Alt+Q"), true);
  assert.equal(shortcutUsesAlt("⌥Q"), true);
  assert.equal(shortcutUsesAlt("Option+Q"), true);
  assert.equal(shortcutUsesAlt(undefined), true);
  assert.equal(shortcutUsesAlt("Ctrl+Shift+K"), false);
});
