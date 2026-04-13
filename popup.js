const STORAGE_KEY = "cse-settings";
const DEFAULT_SETTINGS = {
  enabled: true,
  keepRecentTurns: 18
};

const elements = {
  enabled: document.getElementById("enabled"),
  keepRecentTurns: document.getElementById("keepRecentTurns"),
  keepRecentTurnsValue: document.getElementById("keepRecentTurnsValue"),
  pageState: document.getElementById("pageState"),
  pageNote: document.getElementById("pageNote"),
  hiddenTurns: document.getElementById("hiddenTurns"),
  totalTurns: document.getElementById("totalTurns"),
  applyNow: document.getElementById("applyNow"),
  revealRoute: document.getElementById("revealRoute")
};

let activeTabId = null;

void init();

async function init() {
  const settings = await loadSettings();
  paintSettings(settings);
  bindEvents();
  await refreshPageStatus();
}

function bindEvents() {
  elements.enabled.addEventListener("change", saveFromForm);
  elements.keepRecentTurns.addEventListener("input", () => {
    elements.keepRecentTurnsValue.textContent = elements.keepRecentTurns.value;
  });
  elements.keepRecentTurns.addEventListener("change", saveFromForm);
  elements.applyNow.addEventListener("click", () => runPageAction("cse-apply-now"));
  elements.revealRoute.addEventListener("click", () => runPageAction("cse-reveal-route"));
}

async function saveFromForm() {
  const settings = {
    enabled: elements.enabled.checked,
    keepRecentTurns: Number(elements.keepRecentTurns.value)
  };

  await chrome.storage.sync.set({ [STORAGE_KEY]: settings });
  await refreshPageStatus();
}

function paintSettings(settings) {
  elements.enabled.checked = settings.enabled;
  elements.keepRecentTurns.value = settings.keepRecentTurns;
  elements.keepRecentTurnsValue.textContent = String(settings.keepRecentTurns);
}

async function loadSettings() {
  const stored = await chrome.storage.sync.get(STORAGE_KEY);
  return {
    enabled: stored[STORAGE_KEY]?.enabled ?? DEFAULT_SETTINGS.enabled,
    keepRecentTurns: clamp(stored[STORAGE_KEY]?.keepRecentTurns, 8, 60, DEFAULT_SETTINGS.keepRecentTurns)
  };
}

async function refreshPageStatus() {
  const tab = await getCurrentTab();
  if (!tab?.id) {
    activeTabId = null;
    renderUnsupportedState();
    return;
  }

  activeTabId = tab.id;

  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: "cse-get-status" });
    renderStatus(response);
  } catch (_error) {
    renderDisconnectedState();
  }
}

async function runPageAction(type) {
  if (activeTabId == null) {
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(activeTabId, { type });
    renderStatus(response);
  } catch (_error) {
    renderDisconnectedState();
  }
}

function renderStatus(status) {
  if (!status?.supported) {
    renderUnsupportedState();
    return;
  }

  let label = "Ready";
  let note = "";
  if (status.paused) {
    label = "Page revealed";
    note = "Auto trimming is paused on this route until you apply it again.";
  } else if (status.enabled && status.hiddenTurns > 0) {
    label = "Auto active";
    note = "Older turns will keep trimming quietly as this chat grows.";
  } else if (status.enabled) {
    label = "Watching this chat";
    note = "Auto trimming starts after the chat grows past your live window.";
  } else if (!status.enabled) {
    label = "Auto speedup off";
    note = "This page stays fully expanded.";
  }

  elements.pageState.textContent = label;
  elements.pageNote.textContent = note;
  elements.hiddenTurns.textContent = String(status.hiddenTurns ?? 0);
  elements.totalTurns.textContent = String(status.totalTurns ?? 0);
  setActionAvailability(true);
}

function renderUnsupportedState() {
  elements.pageState.textContent = "Open or refresh a ChatGPT conversation";
  elements.pageNote.textContent = "";
  elements.hiddenTurns.textContent = "0";
  elements.totalTurns.textContent = "0";
  setActionAvailability(false);
}

function renderDisconnectedState() {
  elements.pageState.textContent = "Open or refresh a ChatGPT conversation";
  elements.pageNote.textContent = "";
  elements.hiddenTurns.textContent = "0";
  elements.totalTurns.textContent = "0";
  setActionAvailability(false);
}

async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });
  return tab ?? null;
}

function clamp(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
}

function setActionAvailability(enabled) {
  elements.applyNow.disabled = !enabled;
  elements.revealRoute.disabled = !enabled;
}
