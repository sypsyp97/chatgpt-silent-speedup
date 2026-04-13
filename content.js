(function () {
  const STORAGE_KEY = "cse-settings";
  const DEFAULT_SETTINGS = {
    enabled: true,
    keepRecentTurns: 18
  };

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    hiddenTurns: [],
    hiddenCompanions: [],
    routeKey: getRouteKey(),
    pauseForRoute: null,
    observer: null,
    applyTimer: null
  };

  const routePoller = window.setInterval(() => {
    const nextRouteKey = getRouteKey();
    if (nextRouteKey === state.routeKey) {
      return;
    }

    state.routeKey = nextRouteKey;
    state.pauseForRoute = null;
    clearHiddenTurns();
    scheduleApply(80);
  }, 600);

  void init();

  async function init() {
    state.settings = await loadSettings();
    bindRuntimeMessages();
    bindStorageChanges();
    startObservers();
    scheduleApply(120);
  }

  function bindRuntimeMessages() {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== "object") {
        return false;
      }

      if (message.type === "cse-get-status") {
        sendResponse(getStatus());
        return true;
      }

      if (message.type === "cse-apply-now") {
        state.pauseForRoute = null;
        applyOptimization();
        sendResponse(getStatus());
        return true;
      }

      if (message.type === "cse-reveal-route") {
        state.pauseForRoute = state.routeKey;
        clearHiddenTurns();
        sendResponse(getStatus());
        return true;
      }

      return false;
    });
  }

  function bindStorageChanges() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "sync" || !changes[STORAGE_KEY]) {
        return;
      }

      state.settings = normalizeSettings(changes[STORAGE_KEY].newValue);
      if (!state.settings.enabled) {
        clearHiddenTurns();
        return;
      }

      if (state.pauseForRoute !== state.routeKey) {
        scheduleApply(50);
      }
    });
  }

  function startObservers() {
    const target = document.body;
    if (!target) {
      return;
    }

    state.observer = new MutationObserver(() => {
      if (!state.settings.enabled) {
        return;
      }

      if (state.pauseForRoute === state.routeKey) {
        return;
      }

      scheduleApply(140);
    });

    state.observer.observe(target, {
      childList: true,
      subtree: true
    });
  }

  function scheduleApply(delay) {
    window.clearTimeout(state.applyTimer);
    state.applyTimer = window.setTimeout(() => {
      applyOptimization();
    }, delay);
  }

  function applyOptimization() {
    if (!state.settings.enabled) {
      clearHiddenTurns();
      return;
    }

    if (state.pauseForRoute === state.routeKey) {
      clearHiddenTurns();
      return;
    }

    const turns = getConversationTurns();
    if (!turns.length) {
      clearHiddenTurns();
      return;
    }

    const keepCount = Math.max(4, Number(state.settings.keepRecentTurns) || DEFAULT_SETTINGS.keepRecentTurns);
    if (turns.length <= keepCount) {
      clearHiddenTurns();
      return;
    }

    const nextHidden = turns.slice(0, turns.length - keepCount);
    syncHiddenTurns(nextHidden);
    syncCollapseBar(turns.length, nextHidden.length);
  }

  function getConversationTurns() {
    const primaryTurns = dedupeNodes(
      Array.from(document.querySelectorAll("article[data-testid^='conversation-turn-']"))
        .map((node) => getCollapsibleRoot(node))
        .filter((node) => node instanceof HTMLElement)
        .filter((node) => isConversationTurn(node))
    );
    if (primaryTurns.length >= 2) {
      return primaryTurns;
    }

    const messageRoleTurns = dedupeNodes(
      Array.from(document.querySelectorAll("[data-message-author-role]"))
        .map((node) => getCollapsibleRoot(node))
        .filter((node) => node instanceof HTMLElement)
        .filter((node) => isConversationTurn(node))
    );
    if (messageRoleTurns.length >= 2) {
      return messageRoleTurns;
    }

    return [];
  }

  function getCollapsibleRoot(node) {
    const turnRoot = getTurnRoot(node);
    if (!(turnRoot instanceof HTMLElement)) {
      return null;
    }

    let candidate = turnRoot;

    while (candidate.parentElement instanceof HTMLElement && candidate.parentElement.closest("main")) {
      const parent = candidate.parentElement;
      if (parent === document.body || parent === document.documentElement || parent.matches("main")) {
        break;
      }

      if (getConversationMarkerCount(parent) !== 1) {
        break;
      }

      candidate = parent;
    }

    return candidate;
  }

  function getTurnRoot(node) {
    if (!(node instanceof HTMLElement)) {
      return null;
    }

    return (
      node.closest("article[data-testid^='conversation-turn-']") ||
      node.closest("article") ||
      node
    );
  }

  function getConversationMarkerCount(node) {
    if (!(node instanceof HTMLElement)) {
      return 0;
    }

    const roleCount =
      (node.matches("[data-message-author-role]") ? 1 : 0) +
      node.querySelectorAll("[data-message-author-role]").length;

    if (roleCount > 0) {
      return roleCount;
    }

    return (
      (node.matches("article[data-testid^='conversation-turn-']") ? 1 : 0) +
      node.querySelectorAll("article[data-testid^='conversation-turn-']").length
    );
  }

  function isConversationTurn(node) {
    if (!(node instanceof HTMLElement)) {
      return false;
    }

    if (!node.closest("main")) {
      return false;
    }

    if (node.closest("[data-testid='page-header']")) {
      return false;
    }

    if (node.id === "cse-collapsed-bar") {
      return false;
    }

    const text = node.textContent || "";
    if (text.trim().length === 0) {
      return false;
    }

    const roleNode = node.matches("[data-message-author-role]")
      ? node
      : node.querySelector("[data-message-author-role]");
    if (roleNode) {
      return true;
    }

    const testId = node.getAttribute("data-testid") || "";
    return testId.startsWith("conversation-turn-");
  }

  function dedupeNodes(nodes) {
    const seen = new Set();
    return nodes.filter((node) => {
      if (seen.has(node)) {
        return false;
      }
      seen.add(node);
      return true;
    });
  }

  function syncHiddenTurns(nextHidden) {
    const nextSet = new Set(nextHidden);

    for (const node of state.hiddenTurns) {
      if (!nextSet.has(node)) {
        node.classList.remove("cse-hidden-turn");
        node.removeAttribute("data-cse-hidden");
      }
    }

    for (const node of nextHidden) {
      node.classList.add("cse-hidden-turn");
      node.setAttribute("data-cse-hidden", "true");
    }

    state.hiddenTurns = nextHidden;
  }

  function clearHiddenTurns() {
    for (const node of state.hiddenTurns) {
      node.classList.remove("cse-hidden-turn");
      node.removeAttribute("data-cse-hidden");
    }
    state.hiddenTurns = [];
    clearHiddenCompanions();
    removeCollapseBar();
  }

  function syncCollapseBar(totalTurns, hiddenCount) {
    const firstVisible = getConversationTurns().find((node) => !node.classList.contains("cse-hidden-turn"));
    if (!firstVisible || !(firstVisible.parentElement instanceof HTMLElement)) {
      clearHiddenCompanions();
      removeCollapseBar();
      return;
    }

    let bar = document.getElementById("cse-collapsed-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "cse-collapsed-bar";
      bar.className = "cse-collapsed-bar";
      bar.innerHTML = [
        "<div class='cse-collapsed-bar__meta'>",
        "<span class='cse-collapsed-bar__dot' aria-hidden='true'></span>",
        "<span class='cse-collapsed-bar__label'></span>",
        "</div>",
        "<button class='cse-collapsed-bar__action' type='button'>Show</button>"
      ].join("");
      bar.querySelector(".cse-collapsed-bar__action")?.addEventListener("click", revealCurrentRoute);
    }

    const label = bar.querySelector(".cse-collapsed-bar__label");
    const nextText = `${hiddenCount} earlier turns folded · ${totalTurns - hiddenCount} visible`;
    if (label && label.textContent !== nextText) {
      label.textContent = nextText;
    }

    if (bar.parentElement !== firstVisible.parentElement || bar.nextElementSibling !== firstVisible) {
      firstVisible.parentElement.insertBefore(bar, firstVisible);
    }

    syncHiddenCompanions(firstVisible, bar);
  }

  function revealCurrentRoute() {
    state.pauseForRoute = state.routeKey;
    clearHiddenTurns();
  }

  function removeCollapseBar() {
    document.getElementById("cse-collapsed-bar")?.remove();
  }

  function syncHiddenCompanions(firstVisible, bar) {
    const nextCompanions = [];
    let sibling = firstVisible.previousElementSibling;

    while (sibling) {
      if (sibling === bar) {
        sibling = sibling.previousElementSibling;
        continue;
      }

      if (shouldCompactSibling(sibling)) {
        sibling.classList.add("cse-hidden-companion");
        sibling.setAttribute("data-cse-companion", "true");
        nextCompanions.push(sibling);
      }

      sibling = sibling.previousElementSibling;
    }

    for (const node of state.hiddenCompanions) {
      if (!nextCompanions.includes(node)) {
        node.classList.remove("cse-hidden-companion");
        node.removeAttribute("data-cse-companion");
      }
    }

    state.hiddenCompanions = nextCompanions;
  }

  function clearHiddenCompanions() {
    for (const node of state.hiddenCompanions) {
      node.classList.remove("cse-hidden-companion");
      node.removeAttribute("data-cse-companion");
    }

    state.hiddenCompanions = [];
  }

  function shouldCompactSibling(node) {
    if (!(node instanceof HTMLElement)) {
      return false;
    }

    if (node.id === "cse-collapsed-bar") {
      return false;
    }

    if (node.matches("form") || node.querySelector("form, #prompt-textarea, textarea")) {
      return false;
    }

    if (node.closest("[data-testid='page-header']")) {
      return false;
    }

    return node.closest("main") != null;
  }

  function getStatus() {
    return {
      enabled: state.settings.enabled,
      keepRecentTurns: state.settings.keepRecentTurns,
      routeKey: state.routeKey,
      hiddenTurns: state.hiddenTurns.length,
      totalTurns: getConversationTurns().length,
      paused: state.pauseForRoute === state.routeKey,
      supported: isSupportedPage()
    };
  }

  function isSupportedPage() {
    return /chatgpt\.com|chat\.openai\.com/.test(window.location.hostname) && hasChatSurface();
  }

  function hasChatSurface() {
    return Boolean(
      document.querySelector(
        "article[data-testid^='conversation-turn-'], [data-message-author-role], #prompt-textarea, main form textarea"
      )
    );
  }

  async function loadSettings() {
    const stored = await chrome.storage.sync.get(STORAGE_KEY);
    return normalizeSettings(stored[STORAGE_KEY]);
  }

  function normalizeSettings(value) {
    return {
      enabled: value?.enabled ?? DEFAULT_SETTINGS.enabled,
      keepRecentTurns: clamp(value?.keepRecentTurns, 8, 60, DEFAULT_SETTINGS.keepRecentTurns)
    };
  }

  function clamp(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback;
    }
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function getRouteKey() {
    return `${window.location.origin}${window.location.pathname}`;
  }

  window.addEventListener("beforeunload", () => {
    window.clearInterval(routePoller);
    window.clearTimeout(state.applyTimer);
    state.observer?.disconnect();
  });
})();
