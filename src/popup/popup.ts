import { sendRuntimeMessage } from "../shared/runtime-message";
import {
  applyThemeAttribute,
  subscribeThemePreference,
  syncThemeToggleButton,
  toggleThemePreference,
} from "../shared/theme";

const popupThemeToggleBtn = document.getElementById(
  "popupThemeToggleBtn",
) as HTMLButtonElement | null;

subscribeThemePreference((pref) => {
  applyThemeAttribute(document.documentElement, pref);
  syncThemeToggleButton(popupThemeToggleBtn);
});

if (popupThemeToggleBtn) {
  popupThemeToggleBtn.addEventListener("click", () => {
    toggleThemePreference();
  });
}

const openFlowBtn = document.getElementById("openFlowBtn");
if (openFlowBtn) {
  openFlowBtn.addEventListener("click", () => {
    void sendRuntimeMessage({ action: "openTabFlow" }).finally(() => {
      window.close();
    });
  });
}

const openQuickSwitchBtn = document.getElementById("openQuickSwitchBtn");
if (openQuickSwitchBtn) {
  openQuickSwitchBtn.addEventListener("click", () => {
    void sendRuntimeMessage({ action: "openQuickSwitch" }).finally(() => {
      window.close();
    });
  });
}

const shortcutsLink = document.getElementById("shortcutsLink");
if (shortcutsLink) {
  shortcutsLink.addEventListener("click", (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
    window.close();
  });
}

const optionsLink = document.getElementById("optionsLink");
if (optionsLink) {
  optionsLink.addEventListener("click", (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
    window.close();
  });
}

async function syncLaunchShortcuts(): Promise<void> {
  if (typeof chrome === "undefined" || !chrome.commands?.getAll) return;
  try {
    const commands = await chrome.commands.getAll();
    const byName = new Map(commands.map((cmd) => [cmd.name, cmd.shortcut]));
    const flowShortcut = byName.get("show-tab-flow");
    const quickSwitchShortcut = byName.get("quick-switch");

    const flowKeysEl = document.getElementById("flowShortcutKeys");
    if (flowKeysEl && flowShortcut) {
      const kbd = document.createElement("kbd");
      kbd.textContent = flowShortcut;
      flowKeysEl.replaceChildren(kbd);
    }

    const qsKeysEl = document.getElementById("quickSwitchShortcutKeys");
    if (qsKeysEl && quickSwitchShortcut) {
      const kbd = document.createElement("kbd");
      kbd.textContent = quickSwitchShortcut;
      qsKeysEl.replaceChildren(kbd);
    }
  } catch {
    // Keep default shortcut labels if commands API is unavailable.
  }
}

void syncLaunchShortcuts();
