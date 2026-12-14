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
    chrome.runtime.sendMessage({ action: "openTabFlow" }, () => {
      if (chrome.runtime.lastError) {
        // Ignore
      }
      window.close();
    });
  });
}

const openQuickSwitchBtn = document.getElementById("openQuickSwitchBtn");
if (openQuickSwitchBtn) {
  openQuickSwitchBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "openQuickSwitch" }, () => {
      if (chrome.runtime.lastError) {
        // Ignore
      }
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
