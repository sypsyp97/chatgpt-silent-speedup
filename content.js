(function () {
  const STORAGE_KEY = "cse-settings";
  const DEFAULT_SETTINGS = {
    enabled: true,
    keepRecentTurns: 18
  };
  const AUTO_REOPTIMIZE_BUFFER = 10;
  const MUTATION_PAUSE_MS = 220;
  const ROUTE_POLL_MS = 180;

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    removedTurns: [],
    hiddenCompanions: [],
    manualRevealCount: 0,
    lastOptimizationSource: "idle",
    routeKey: getRouteKey(),
    pauseForRoute: null,
    observer: null,
    applyTimer: null,
    mutationPauseUntil: 0,
    mutationPauseTimer: null
  };

  const routePoller = window.setInterval(() => {
    if (syncRouteState()) {
      scheduleApply(80);
    }
  }, ROUTE_POLL_MS);

  void init();

  async function init() {
    state.settings = await loadSettings();
    bindRuntimeMessages();
    bindStorageChanges();
    bindRouteSignals();
    startObservers();
    scheduleApply(120);
  }

  function bindRuntimeMessages() {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== "object") {
        return false;
      }

      if (message.type === "cse-get-status") {
        syncRouteState();
        sendResponse(getStatus());
        return true;
      }

      if (message.type === "cse-apply-now") {
        syncRouteState();
        state.pauseForRoute = null;
        state.manualRevealCount = 0;
        applyOptimization({ force: true, source: "manual" });
        sendResponse(getStatus());
        return true;
      }

      if (message.type === "cse-reveal-route") {
        syncRouteState();
        revealAllForCurrentRoute();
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
        revealAllWithoutPause();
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
      if (syncRouteState()) {
        scheduleApply(80);
        return;
      }

      if (!state.settings.enabled) {
        return;
      }

      if (isMutationPaused()) {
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

  function bindRouteSignals() {
    window.addEventListener("popstate", handleRouteSignal);
    window.addEventListener("hashchange", handleRouteSignal);
    document.addEventListener("visibilitychange", handleRouteSignal);
  }

  function handleRouteSignal() {
    if (document.visibilityState === "hidden") {
      return;
    }

    if (syncRouteState()) {
      scheduleApply(80);
    }
  }

  function scheduleApply(delay) {
    window.clearTimeout(state.applyTimer);
    state.applyTimer = window.setTimeout(() => {
      applyOptimization();
    }, delay);
  }

  function applyOptimization(options = {}) {
    syncRouteState();
    pruneRemovedTurns();

    const force = options.force === true;
    const source = options.source === "manual" ? "manual" : "auto";

    if (!state.settings.enabled) {
      revealAllWithoutPause();
      return;
    }

    if (state.pauseForRoute === state.routeKey) {
      clearHiddenCompanions();
      removeCollapseBar();
      return;
    }

    const baseKeepCount = Math.max(4, Number(state.settings.keepRecentTurns) || DEFAULT_SETTINGS.keepRecentTurns);
    const keepCount = baseKeepCount + state.manualRevealCount;

    ensureMinimumVisibleTurns(keepCount);

    let visibleTurns = getConversationTurns();
    if (!visibleTurns.length) {
      clearHiddenCompanions();
      removeCollapseBar();
      return;
    }

    const extraVisible = visibleTurns.length - keepCount;
    const shouldCollapse =
      extraVisible > 0 &&
      (
        force ||
        state.removedTurns.length === 0 ||
        visibleTurns.length > keepCount + AUTO_REOPTIMIZE_BUFFER
      );

    if (shouldCollapse) {
      if (collapseVisibleTurns(extraVisible, keepCount)) {
        state.lastOptimizationSource = source;
      }
      visibleTurns = getConversationTurns();
    }

    if (state.removedTurns.length > 0) {
      syncCollapseBar(visibleTurns.length + state.removedTurns.length, state.removedTurns.length, keepCount);
    } else {
      clearHiddenCompanions();
      removeCollapseBar();
    }
  }

  function ensureMinimumVisibleTurns(keepCount) {
    pruneRemovedTurns();
    const visibleTurns = getConversationTurns();
    const shortfall = keepCount - visibleTurns.length;
    if (shortfall > 0 && state.removedTurns.length > 0) {
      restoreRemovedTurns(shortfall);
    }
  }

  function collapseVisibleTurns(count, keepCount) {
    pruneRemovedTurns();
    const turns = getConversationTurns();
    if (!turns.length || count <= 0 || turns.length <= keepCount) {
      return false;
    }

    const collapseCount = Math.min(count, turns.length - keepCount);
    const toRemove = turns.slice(0, collapseCount);
    const anchor = turns[collapseCount];
    const anchorTop = getViewportTop(anchor);

    pauseMutations(() => {
      for (const node of toRemove) {
        node.classList.remove("cse-hidden-companion");
        node.removeAttribute("data-cse-companion");
        const marker = document.createComment("cse-turn-marker");
        if (node.parentNode) {
          node.parentNode.insertBefore(marker, node);
        }
        state.removedTurns.push({
          marker,
          node
        });
        node.remove();
      }
    });

    adjustScrollToKeepElementStable(anchor, anchorTop);
    return true;
  }

  function restoreRemovedTurns(count) {
    pruneRemovedTurns();
    if (count <= 0 || state.removedTurns.length === 0) {
      return 0;
    }

    const restoreCount = Math.min(count, state.removedTurns.length);
    const visibleTurns = getConversationTurns();
    const anchor = visibleTurns[0] instanceof HTMLElement ? visibleTurns[0] : null;
    const anchorTop = getViewportTop(anchor);
    const restored = state.removedTurns.slice(state.removedTurns.length - restoreCount);
    const restoredEntries = [];

    pauseMutations(() => {
      for (const entry of restored) {
        if (!(entry?.node instanceof HTMLElement) || entry?.marker?.nodeType !== Node.COMMENT_NODE) {
          continue;
        }

        const parent = entry.marker.parentNode;
        if (parent) {
          parent.insertBefore(entry.node, entry.marker);
          entry.marker.remove();
          restoredEntries.push(entry);
        }
      }
    });

    if (restoredEntries.length > 0) {
      state.removedTurns = state.removedTurns.filter((entry) => !restoredEntries.includes(entry));
    }

    adjustScrollToKeepElementStable(anchor, anchorTop);
    return restoredEntries.length;
  }

  function revealAllForCurrentRoute() {
    pruneRemovedTurns();
    state.pauseForRoute = state.routeKey;
    revealAllWithoutPause();
  }

  function revealAllWithoutPause() {
    pruneRemovedTurns();
    if (state.removedTurns.length > 0) {
      restoreRemovedTurns(state.removedTurns.length);
    }
    state.manualRevealCount = 0;
    state.lastOptimizationSource = "idle";
    clearHiddenCompanions();
    removeCollapseBar();
  }

  function discardCollapsedState() {
    for (const entry of state.removedTurns) {
      entry?.marker?.remove?.();
    }
    state.removedTurns = [];
    state.manualRevealCount = 0;
    state.lastOptimizationSource = "idle";
    state.pauseForRoute = null;
    clearHiddenCompanions();
    removeCollapseBar();
  }

  function syncCollapseBar(totalTurns, hiddenCount, keepCount) {
    pruneRemovedTurns();
    const effectiveHiddenCount = state.removedTurns.length;
    const effectiveTotalTurns = getConversationTurns().length + effectiveHiddenCount;

    if (effectiveHiddenCount === 0) {
      clearHiddenCompanions();
      removeCollapseBar();
      return;
    }

    const firstVisible = getConversationTurns()[0];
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
        "<span class='cse-collapsed-bar__badge' hidden>Auto trim</span>",
        "</div>",
        "<div class='cse-collapsed-bar__actions'>",
        "<button class='cse-collapsed-bar__action cse-collapsed-bar__action--subtle' type='button'></button>",
        "<button class='cse-collapsed-bar__action' type='button'>Show all</button>",
        "</div>"
      ].join("");

      bar.querySelector(".cse-collapsed-bar__action--subtle")?.addEventListener("click", () => {
        showMoreHiddenTurns();
      });
      bar.querySelector(".cse-collapsed-bar__action:not(.cse-collapsed-bar__action--subtle)")?.addEventListener("click", () => {
        revealAllForCurrentRoute();
      });
    }

    const label = bar.querySelector(".cse-collapsed-bar__label");
    const badge = bar.querySelector(".cse-collapsed-bar__badge");
    const showMoreButton = bar.querySelector(".cse-collapsed-bar__action--subtle");
    const nextText = `${effectiveHiddenCount} earlier turns folded · ${effectiveTotalTurns - effectiveHiddenCount} live`;
    if (label && label.textContent !== nextText) {
      label.textContent = nextText;
    }

    if (badge instanceof HTMLElement) {
      badge.hidden = state.lastOptimizationSource !== "auto";
    }

    if (showMoreButton instanceof HTMLButtonElement) {
      const revealCount = getChunkRevealCount(effectiveHiddenCount);
      showMoreButton.textContent = `Show ${revealCount}`;
      showMoreButton.disabled = effectiveHiddenCount === 0;
    }

    if (bar.parentElement !== firstVisible.parentElement || bar.nextElementSibling !== firstVisible) {
      firstVisible.parentElement.insertBefore(bar, firstVisible);
    }

    syncHiddenCompanions(firstVisible, bar);
  }

  function showMoreHiddenTurns() {
    pruneRemovedTurns();
    const revealCount = getChunkRevealCount(state.removedTurns.length);
    if (revealCount <= 0) {
      return;
    }

    const restoredCount = restoreRemovedTurns(revealCount);
    if (restoredCount > 0) {
      state.manualRevealCount += restoredCount;
      state.lastOptimizationSource = "manual";
    }

    if (state.removedTurns.length > 0) {
      const visibleTurns = getConversationTurns().length;
      syncCollapseBar(visibleTurns + state.removedTurns.length, state.removedTurns.length, state.settings.keepRecentTurns);
    } else {
      clearHiddenCompanions();
      removeCollapseBar();
    }
  }

  function getChunkRevealCount(hiddenCount) {
    if (hiddenCount <= 0) {
      return 0;
    }

    if (hiddenCount >= 30) {
      return 30;
    }

    if (hiddenCount >= 10) {
      return 10;
    }

    return hiddenCount;
  }

  function syncHiddenCompanions(firstVisible, bar) {
    const nextCompanions = collectCompanionSiblings(firstVisible, bar);

    for (const node of state.hiddenCompanions) {
      if (!nextCompanions.includes(node)) {
        node.classList.remove("cse-hidden-companion");
        node.removeAttribute("data-cse-companion");
      }
    }

    state.hiddenCompanions = nextCompanions;
  }

  function collectCompanionSiblings(firstVisible, bar) {
    const companions = [];
    let current = firstVisible;

    while (current instanceof HTMLElement && current.closest("main")) {
      let sibling = current.previousElementSibling;

      while (sibling) {
        if (sibling !== bar && shouldCompactSibling(sibling)) {
          sibling.classList.add("cse-hidden-companion");
          sibling.setAttribute("data-cse-companion", "true");
          companions.push(sibling);
        }

        sibling = sibling.previousElementSibling;
      }

      const parent = current.parentElement;
      if (!(parent instanceof HTMLElement) || parent.matches("main")) {
        break;
      }

      current = parent;
    }

    return dedupeNodes(companions);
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

  function removeCollapseBar() {
    document.getElementById("cse-collapsed-bar")?.remove();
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

      if (parent.matches("form") || parent.querySelector("form, #prompt-textarea, textarea")) {
        break;
      }

      if (parent.closest("[data-testid='page-header']")) {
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
      if (!(node instanceof HTMLElement) || seen.has(node)) {
        return false;
      }
      seen.add(node);
      return true;
    });
  }

  function getStatus() {
    syncRouteState();
    pruneRemovedTurns();
    const visibleTurns = getConversationTurns().length;
    return {
      enabled: state.settings.enabled,
      keepRecentTurns: state.settings.keepRecentTurns,
      routeKey: state.routeKey,
      hiddenTurns: state.removedTurns.length,
      totalTurns: visibleTurns + state.removedTurns.length,
      paused: state.pauseForRoute === state.routeKey,
      supported: isSupportedPage()
    };
  }

  function pauseMutations(callback) {
    const until = Date.now() + MUTATION_PAUSE_MS;
    state.mutationPauseUntil = until;
    window.clearTimeout(state.mutationPauseTimer);

    try {
      callback();
    } finally {
      state.mutationPauseTimer = window.setTimeout(() => {
        if (state.mutationPauseUntil === until) {
          state.mutationPauseUntil = 0;
        }
      }, MUTATION_PAUSE_MS);
    }
  }

  function isMutationPaused() {
    return Date.now() < state.mutationPauseUntil;
  }

  function getViewportTop(element) {
    return element instanceof HTMLElement ? element.getBoundingClientRect().top : 0;
  }

  function adjustScrollToKeepElementStable(element, previousTop) {
    if (!(element instanceof HTMLElement)) {
      return;
    }

    window.requestAnimationFrame(() => {
      const nextTop = element.getBoundingClientRect().top;
      const delta = nextTop - previousTop;
      if (Math.abs(delta) < 1) {
        return;
      }

      const scrollContainer = getScrollContainer(element);
      if (scrollContainer) {
        scrollContainer.scrollTop += delta;
      } else {
        window.scrollBy(0, delta);
      }
    });
  }

  function getScrollContainer(element) {
    let current = element.parentElement;
    while (current && current !== document.documentElement) {
      const style = window.getComputedStyle(current);
      const overflowY = style.overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && current.scrollHeight > current.clientHeight) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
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

  function syncRouteState() {
    const nextRouteKey = getRouteKey();
    if (nextRouteKey === state.routeKey) {
      return false;
    }

    state.routeKey = nextRouteKey;
    discardCollapsedState();
    return true;
  }

  function pruneRemovedTurns() {
    if (state.removedTurns.length === 0) {
      return;
    }

    state.removedTurns = state.removedTurns.filter((entry) => isRestorableEntry(entry));
  }

  function isRestorableEntry(entry) {
    if (!(entry?.node instanceof HTMLElement)) {
      return false;
    }

    const marker = entry?.marker;
    if (marker?.nodeType !== Node.COMMENT_NODE) {
      return false;
    }

    if (!marker.isConnected || !(marker.parentNode instanceof HTMLElement)) {
      return false;
    }

    return marker.parentNode.closest("main") != null;
  }

  window.addEventListener("beforeunload", () => {
    window.clearInterval(routePoller);
    window.clearTimeout(state.applyTimer);
    window.clearTimeout(state.mutationPauseTimer);
    state.observer?.disconnect();
  });
})();
