Here are the highest-value additions for Tab Flow, grounded in how it works today (fast <100ms overlay, keyboard-first, minimal permissions):

Must-Haves (High Impact, Zero New Permissions)

All-Windows Search & Switching

Today: Tab Flow only queries the current Chrome window, even though switchToTab already supports focusing another window.
Addition: Toggle between Current Window and All Windows (or automatically include other windows when searching), with a subtle window badge on cross-window cards. Huge win if you keep multiple Chrome windows open.

Duplicate Tab Finder & One-Click Cleanup

Today: Easy to end up with 3–4 copies of the same GitHub PR, doc, or search tab across 50+ open tabs.
Addition: Detect exact-URL duplicates and surface a Duplicates (N) pill (or one-click Close duplicates keeping the most recently accessed tab).

Complete Tab & Group Actions (Pin, Move to Group, Ungroup, Close Group)

Today: Alt+G only creates a brand-new unnamed group for one tab and closes the overlay; there is no pin/unpin or move-to-group flow.
Addition: Pin/unpin the selected tab (Alt+Shift+P or card/menu action), move a tab into an existing group or ungroup it, and right-click / quick-action on a group pill to Mute group or Close group.

Memory Saver (Discard / Sleep Tabs)

Today: Chrome exposes tab.discarded and chrome.tabs.discard(tabId) under the existing tabs permission, unused right now.
Addition: Show a subtle "sleeping" indicator on discarded tabs and let users sleep a tab (or "Sleep idle tabs") to reclaim RAM without closing tabs.
Strong Quality-of-Life Additions

Saved Sessions / Workspaces

Today: . only shows Chrome's last ~10–25 closed tabs (chrome.sessions), which roll off quickly.
Addition: Save the current window or a Tab Group as a named local workspace (stored in chrome.storage.local) so you can close 15 research tabs and restore them in one click next week.

Discoverable Command / Shortcut Palette (? or >)

Today: Power shortcuts like Alt+G, Alt+P, Alt+M, Alt+[/] aren't all visible in the footer because of horizontal space limits.
Addition: A lightweight ? shortcut cheat-sheet popover (or > action mode like Raycast/VS Code) so every action is one keystroke away without crowding the footer.

Copy Tab URL / Copy Markdown Link

Today: You have to switch to a tab just to copy its link.
Addition: A quick shortcut (e.g., Alt+C) to copy the selected tab's URL (with a brief notice confirmation).
Optional Expansion (Would Require New Manifest Permissions)
Bookmarks & Browsing History Search (bookmarks / history permissions): Typing in Tab Flow could also search saved bookmarks or past visited URLs when no open tab matches. Great for an "everything launcher," though it changes your Chrome Web Store permission footprint (worth keeping optional if you want to preserve Tab Flow's minimal-permission positioning).

Which of these do you want to explore and design first (for example: All-Windows support, Duplicate cleanup + Pin/Memory actions, Saved Workspaces, or something else you had in mind)? Once you pick one, I'll lay out the design tradeoffs before we build anything.