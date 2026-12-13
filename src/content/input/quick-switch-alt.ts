export type QuickSwitchKeyLike = {
  key?: string;
  code?: string;
  keyCode?: number;
  altKey?: boolean;
};

export const QUICK_SWITCH_PENDING_RELEASE_MS = 1500;
export const QUICK_SWITCH_UNTRACKED_ALT_COMMIT_MS = 300;
export const QUICK_SWITCH_UNTRACKED_ALT_CYCLE_COMMIT_MS = 400;

export function isAltKeyEvent(event: QuickSwitchKeyLike): boolean {
  return (
    event.key === "Alt" ||
    event.key === "AltGraph" ||
    event.code === "AltLeft" ||
    event.code === "AltRight" ||
    event.keyCode === 18
  );
}

export function shouldObserveAltDownFromKeyEvent(
  event: QuickSwitchKeyLike,
): boolean {
  return isAltKeyEvent(event) || event.altKey === true;
}

export function shouldObserveAltUpFromKeyUp(
  event: QuickSwitchKeyLike,
  altHeld: boolean,
): boolean {
  if (isAltKeyEvent(event)) return true;
  return altHeld && event.altKey === false;
}

export function shouldCommitOnQuickSwitchKeyUp(
  event: QuickSwitchKeyLike,
  sawAltModifier: boolean,
): boolean {
  if (isAltKeyEvent(event)) return true;

  // Alt keyup is sometimes dropped on Windows. If Alt was used in this
  // session and a later key comes up with Alt already released, commit.
  // While Alt is still held, altKey stays true, so Alt+Q cycling does not
  // switch early.
  return sawAltModifier && event.altKey === false;
}

export function shouldCommitOnQuickSwitchKeyDown(
  event: QuickSwitchKeyLike,
  sawAltModifier: boolean,
): boolean {
  if (!sawAltModifier || isAltKeyEvent(event) || event.altKey !== false) {
    return false;
  }

  if (
    event.key === "Escape" ||
    event.key === "Enter" ||
    event.key === "ArrowUp" ||
    event.key === "ArrowDown" ||
    event.key === "ArrowLeft" ||
    event.key === "ArrowRight" ||
    event.key === "Shift" ||
    event.key === "Control" ||
    event.key === "Meta"
  ) {
    return false;
  }

  return true;
}

export function shouldCommitOnQuickSwitchPointer(
  event: { altKey?: boolean },
  sawAltModifier: boolean,
): boolean {
  return sawAltModifier && event.altKey === false;
}

export function shouldCommitBecauseAltReleasedBeforeShow(
  releasedBeforeShow: boolean,
  altHeld: boolean,
  releasedAt: number,
  now: number,
  maxAgeMs: number = QUICK_SWITCH_PENDING_RELEASE_MS,
  invokedViaAltShortcut: boolean = true,
): boolean {
  if (!invokedViaAltShortcut || !releasedBeforeShow || altHeld || releasedAt <= 0) {
    return false;
  }
  return now - releasedAt <= maxAgeMs;
}

export function shouldStartUntrackedAltAutoCommit(options: {
  invokedViaAltShortcut: boolean;
  altHeld: boolean;
  releasedBeforeShow: boolean;
}): boolean {
  return (
    options.invokedViaAltShortcut &&
    !options.altHeld &&
    !options.releasedBeforeShow
  );
}

export function shortcutUsesAlt(shortcut: string | undefined): boolean {
  if (!shortcut) return true;
  const normalized = shortcut.toLowerCase();
  return (
    normalized.includes("alt") ||
    normalized.includes("option") ||
    shortcut.includes("⌥")
  );
}
