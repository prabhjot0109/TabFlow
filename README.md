<p align="center">
  <img src="./icons/icon128.png" width="80" height="80" alt="Tab Flow logo" />
</p>

<h1 align="center">Tab Flow</h1>

<p align="center">
  <strong>Visual tab switcher, command palette, and media controller for Chromium browsers.</strong><br />
  Find, preview, group, mute, deduplicate, and switch between dozens or hundreds of tabs across windows from your keyboard.
</p>

<p align="center">
  <a href="https://github.com/prabhjot0109/TabFlow/releases"><img src="https://img.shields.io/badge/version-1.2.0-blue.svg" alt="Version" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License" /></a>
  <a href="#installation"><img src="https://img.shields.io/badge/platform-Chrome%20%7C%20Edge%20%7C%20Brave-grey.svg" alt="Platforms" /></a>
</p>

<p align="center">
  <img src="./preview.png" alt="Tab Flow visual tab switcher overlay with live tab thumbnails and search" width="720" />
</p>

---

## Two Ways to Switch

Tab Flow installs with zero broad site permissions and opens in under 100 ms with two keyboard-first modes:

| Mode | Shortcut | Designed For |
| --- | --- | --- |
| **Quick Switch** | `Alt + Q` | Instant Alt+Tab-style MRU switching within the current window. Hold `Alt`, tap `Q` to cycle, release `Alt` to land. |
| **Tab Flow** | `Alt + W` | Full-featured workspace overlay across all open windows with fuzzy search, live previews, command palette, media controls, tab groups, duplicate cleanup, and more. |

On restricted browser pages (`chrome://`, `edge://`, `chrome-extension://`, `devtools://`, `view-source:`, New Tab, or Chrome Web Store), Tab Flow automatically opens a centered popup window running the exact same UI.

---

## Features

### Visual Search & Navigation
- **Scored Fuzzy Search:** Filter tabs across all open windows by title or URL. Multi-word out-of-order queries work naturally (for example, `gh pr` matches a GitHub Pull Request), weighted by title priority, consecutive matches, and word boundaries.
- **Live Thumbnail Previews:** Real downscaled JPEG previews cached locally in IndexedDB with LRU eviction. Switch anytime between **Grid** and **List** layouts in both Tab Flow and Quick Switch.
- **Multi-Window Scope:** View tabs from every open browser window at once (labeled with `Win 1`, `Win 2`, etc. badges), or press `Shift + Tab` (or click a window pill) to isolate a single window.
- **Pinned-First Ordering:** Pinned tabs stay anchored at the front in tab-strip order with a `Pinned` badge, followed by your most recently accessed tabs. Toggle pinning directly with `Alt + Shift + P`.

### Command Palette & Power Triggers
- **Command Palette (`>`):** Type `>` in the search bar to search and execute any tab, media, filter, or layout action against the currently targeted tab.
- **Searchable Shortcuts Cheat-Sheet (`?`):** Press `?` (when search is empty) or click `? Shortcuts` in the footer to browse, filter, and run actions from one popover.
- **Tab Actions:**
  - `Alt + C` (or card copy button): Copy the selected tab's URL to the clipboard.
  - `` ` `` (backtick): Duplicate the selected tab in place without leaving your current tab.
  - `Alt + G`: Create a new Chrome tab group from the selected tab.
  - `Delete`: Close the selected tab immediately.

### Media Controls & Audio Management
- **Per-Tab Playback Controls:** Play/pause (`Alt + P`), mute/unmute (`Alt + M`), and skip to previous (`Alt + [`) or next (`Alt + ]`) tracks directly from any tab card or the command palette.
- **Media Metadata & Detection:** Detects HTML `<video>`/`<audio>`, `MediaSession` handlers, Web Audio `AudioContext` playback, and iframes, showing active track titles on hover.
- **Media Toolbar:** When media tabs are present, a dedicated footer bar lets you filter down to media tabs only, **Pause all** playing tabs, or **Mute all** / **Unmute all** in one click.

### Organization & Cleanup
- **Tab Group Filtering:** Chrome tab groups appear as color-coded pills on cards and in a filter bar at the top of the overlay. Click a group pill or run `Filter Group: <name>` in the command palette to focus on one project.
- **Duplicate Tab Cleanup:** When exact-URL duplicate tabs exist, a footer bar shows the count. Click **Duplicates** to inspect them with `Current` / `Keep` / `Duplicate` role badges, or click the close button to close extra copies while keeping your active, pinned, or most recently accessed tab.

### History, Bookmarks & Web Search
- **Recently Closed Tabs (`.`):** Press `.` to browse and restore up to 100 recently closed tabs and windows (combining `chrome.sessions` with Tab Flow's session tracker), complete with relative timestamps.
- **Tab Back/Forward History (`;`):** Type `;` to inspect and jump to entries in the current tab's navigation stack via the browser Navigation API.
- **Bookmarks Search (`@`):** Opt in to optional **Saved bookmarks search** in Settings to search bookmarks across all folders by title, URL, or folder path via `@query` (or automatically as a fallback when an open-tab search finds zero matches).
- **Web Search (`Tab`):** Press `Tab` on an empty search bar to enter Web Search mode, or type a query and press `Tab` to search Google immediately.

### Adaptive UI & Customization
- **Theme Support:** Follows your system light/dark preference by default, with a one-click theme toggle synced across the overlay, toolbar popup, and Settings page.
- **Toolbar Extension Popup:** Click the Tab Flow toolbar icon for one-click launch buttons, live global shortcut badges, quick trigger hints, and links to Settings and Chrome's shortcut manager.
- **Configurable Settings:** Tune screenshot quality (`Performance`, `Normal`, `High`), LRU cache limits (`20–300` tabs, `10–200` MB), default Grid/List views per mode, and optional permissions.

---

## Keyboard Shortcuts

### Global Commands
Remap any of these at `chrome://extensions/shortcuts`:

| Command | Default Shortcut | Action |
| --- | --- | --- |
| **Quick Switch** | `Alt + Q` | Open Quick Switch / hold `Alt` and tap `Q` to cycle MRU tabs |
| **Show Tab Flow** | `Alt + W` | Open Tab Flow (or cycle next tab if already open) |
| **Cycle Next Tab** | `Ctrl + Shift + K` (`Cmd + Shift + K` on Mac) | Open Tab Flow / cycle to the next tab |

### Inside Tab Flow (`Alt + W`)

#### Navigation & Tab Actions
| Shortcut | Action |
| --- | --- |
| `↑` / `↓` / `←` / `→` | Navigate tabs (2D in Grid view, 1D in List view) |
| `Enter` | Switch to selected tab (or restore closed tab / open bookmark / run command) |
| `Alt + C` | Copy selected tab URL |
| `` ` `` | Duplicate selected tab |
| `Alt + Shift + P` | Pin / unpin selected tab |
| `Alt + G` | Create a new tab group from the selected tab |
| `Delete` | Close selected tab |
| `Esc` | Close active popover/command mode, or close Tab Flow |

#### Media Controls
| Shortcut | Action |
| --- | --- |
| `Alt + P` | Play / pause media on selected tab |
| `Alt + M` | Mute / unmute selected tab |
| `Alt + [` | Previous media track (when supported by the page) |
| `Alt + ]` | Next media track (when supported by the page) |

#### Modes, Filters & Search Prefixes
| Key | Action |
| --- | --- |
| `>` | Open Command Palette (type commands or keywords) |
| `?` | Open searchable Shortcuts Cheat-Sheet (when search box is empty) |
| `;` | View current tab's back/forward navigation history |
| `.` | Toggle Recently Closed Tabs view (when search box is empty) |
| `@` | Search saved bookmarks (requires optional Bookmarks permission) |
| `Tab` | Enter Web Search mode, or search Google for the typed query |
| `Shift + Tab` | Cycle window scope (`All` -> individual windows when >1 window is open) |

### Inside Quick Switch (`Alt + Q`)
| Key | Action |
| --- | --- |
| `Alt + Q` (hold `Alt`) | Cycle to the next most recent tab |
| `↑` / `↓` / `←` / `→` | Move selection |
| `Enter` | Switch immediately to the selected tab |
| Release `Alt` | Commit and switch to the selected tab |
| `Esc` | Cancel and close without switching |

---

## Installation

### From Source (Developer Mode)

**Prerequisites:** [Node.js](https://nodejs.org/) v22+ (tested on Node 24 in CI) and a Chromium-based browser (Chrome 121+, Edge, or Brave).

1. **Clone the repository:**

   ```bash
   git clone https://github.com/prabhjot0109/TabFlow.git
   cd TabFlow
   ```

2. **Install dependencies and build:**

   ```bash
   npm install
   npm run build
   ```

3. **Load in Chrome:**
   - Open `chrome://extensions/`
   - Enable **Developer mode** (top-right toggle)
   - Click **Load unpacked**
   - Select the generated `dist/` folder (not the repository root)

4. **Try it:** Press `Alt + Q` for Quick Switch or `Alt + W` for Tab Flow.

### Development & Verification

```bash
npm run dev         # Vite watch build -> dist/ (reload the extension card to pick up changes)
npm run typecheck   # TypeScript strict check (tsc --noEmit)
npm run build       # Production build -> dist/
npm test            # Run the unit test suite (59 tests via node --test)
```

> Note: `tests/dist-assets.test.mjs` validates the built `dist/manifest.json` and service worker bundle, skipping itself if `dist/` does not exist yet. Run `npm run build` before `npm test` to verify built assets as well.

---

## Permissions & Privacy

**Your data stays on your device.** Tab Flow has no backend, no analytics, and zero runtime third-party dependencies.

### Zero Broad Permissions at Install
At install time, Tab Flow does **not** request `<all_urls>` or `bookmarks`. Instead, it relies on `activeTab` so Chrome grants temporary access only to the tab you invoke the switcher from.

### Optional Permissions (Off by Default)
You can enable or revoke either capability anytime from **Tab Flow Settings** (`chrome://extensions` -> Extension options):

1. **Full tab previews & media control (`*://*/*`):**
   - Captures thumbnail previews shortly after you switch to a tab (Chrome's `captureVisibleTab` can only capture the active foreground tab, so accumulating previews requires capture-on-activation).
   - Enables Play/Pause and Previous/Next track controls on tabs you have not invoked the switcher from. (Muting/unmuting works on any tab even without this permission.)
2. **Saved bookmarks search (`bookmarks`):**
   - Enables searching your bookmark tree via `@query` or automatic zero-match fallback. Tab Flow never requests `history` permission.

For full details, see [PRIVACY.md](./PRIVACY.md).

---

## Architecture & Tech Stack

| Layer | Choice | Details |
| --- | --- | --- |
| **Language** | TypeScript (strict) | End-to-end type safety across background, content UI, options, and popups |
| **Build** | Vite + `@crxjs/vite-plugin` | Fast Manifest V3 builds with on-demand script imports (`?script`) |
| **Platform** | Chrome Manifest V3 | `minimum_chrome_version: "121"` (uses native `tabs.Tab.lastAccessed` for MRU order) |
| **UI Isolation** | Shadow DOM + `<dialog>` top-layer | Shared overlay code renders identically in injected overlays and popup fallbacks |
| **Thumbnail Cache** | In-memory LRU + IndexedDB | Downscaled thumbnails (`<= 400x250`), bounded by configurable tab/MB budgets |
| **List Performance** | Virtual scrolling + template cloning | Virtualized rendering above 50 tabs in list-style views; opaque surface with zero `backdrop-filter` |
| **Dependencies** | Zero runtime dependencies | Built directly on browser and Chrome Extension APIs |

```text
TabFlow/
├── src/
│   ├── background/
│   │   ├── cache/          # In-memory LRU cache backed by IndexedDB
│   │   ├── handlers/       # Closed-protocol message router
│   │   ├── services/       # Tab data, screenshots, media control/tracking,
│   │   │                   #   closed tabs, bookmark search, popup windows
│   │   ├── utils/          # Capture throttle, error helpers, perf metrics
│   │   ├── config.ts       # Quality tiers & cache budget defaults
│   │   └── index.ts        # Service worker lifecycle, commands & capture hooks
│   ├── content/
│   │   ├── input/          # Command palette, keyboard handlers, search, tab filtering,
│   │   │                   #   focus lock, Quick Switch Alt-release state machine
│   │   ├── ui/             # Overlay, Quick Switch, card/list rendering, toolbars,
│   │   │                   #   Shadow DOM host, responsive panel layout & styles
│   │   ├── actions.ts      # Tab, media, filter & cleanup actions
│   │   ├── media-observer.ts
│   │   ├── memory.ts       # Payload cleanup on close
│   │   ├── state.ts        # Overlay state singleton
│   │   └── index.ts        # On-demand content script entrypoint
│   ├── flow/               # Protected-page popup fallback for Tab Flow
│   ├── quick-switch/       # Protected-page popup fallback for Quick Switch
│   ├── popup/              # Toolbar action popup (launchers & quick triggers)
│   ├── options/            # Settings page (permissions, cache, quality, views)
│   └── shared/             # Types, theme sync, view-mode store, panel bounds, permissions
├── tests/                  # Node.js test suite (11 test files, 59 tests)
├── icons/                  # Extension icons (16–128 px)
├── manifest.json           # Manifest V3 source of truth
└── vite.config.ts          # Vite + CRXJS build config
```

---

## FAQ

**Why don't all tabs show screenshot previews immediately after installing?**
By default, Tab Flow only uses `activeTab`, so it can only capture the tab you open the switcher from. Enable **Full tab previews & media control** in Settings if you want Tab Flow to cache previews automatically as you browse across tabs.

**Does it work on `chrome://` pages and the New Tab page?**
Yes. Chrome blocks content script injection on internal browser pages, so Tab Flow automatically opens a centered popup window with the same UI, search, and keyboard shortcuts.

**How much memory does the screenshot cache use?**
It defaults to a 50 MB / 100-tab LRU budget (typically 15–30 MB in everyday browsing) and only passes up to 30 current-window + 15 cross-window thumbnails into the active UI payload. Both limits are configurable in Settings (`10–200` MB, `20–300` tabs).

**Does it work on Edge, Brave, Arc, or other Chromium browsers?**
Yes, any Chromium-based browser supporting Manifest V3 (Chromium 121+) is supported.

---

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup, code style, and PR guidelines.

## License

[MIT](./LICENSE)
