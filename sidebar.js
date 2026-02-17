(() => {
  // src/sidebar.js
  var STORAGE_KEYS = {
    apiKey: "openaiApiKey",
    geminiApiKey: "geminiApiKey",
    model: "selectedModel",
    wpm: "typingWpm"
  };
  var DEFAULTS = {
    model: "gpt-5.2",
    wpm: 60
  };
  var ALLOWED_MODELS = /* @__PURE__ */ new Set(["gpt-5.2", "gemini-3-flash-preview"]);
  var MAX_AUTOMATE_TOPICS_PER_RUN = 10;
  var isGeminiModel = (model) => String(model || "").toLowerCase().startsWith("gemini");
  var state = {
    currentProblem: "",
    currentProblemMeta: null,
    latestQuestionScreenshotDataUrl: "",
    attachScreenshotOnNextChat: false,
    latestSolution: "",
    isSolving: false,
    isTyping: false,
    isChatting: false,
    isAutomatingContinuous: false,
    stopAutomationRequested: false,
    automateRunCount: 0,
    settings: {
      apiKey: "",
      geminiApiKey: "",
      model: DEFAULTS.model,
      wpm: DEFAULTS.wpm
    }
  };
  var ui = {};
  var addMessage = (role, text, meta = "") => {
    const message = document.createElement("div");
    message.className = `message message-${role}`;
    if (meta) {
      const metaEl = document.createElement("div");
      metaEl.className = "meta";
      metaEl.textContent = meta;
      message.appendChild(metaEl);
    }
    const content = document.createElement("div");
    content.textContent = text;
    message.appendChild(content);
    ui.chatLog.appendChild(message);
    ui.chatLog.scrollTop = ui.chatLog.scrollHeight;
  };
  var addImageMessage = (role, imageDataUrl, meta = "") => {
    if (!imageDataUrl) {
      return;
    }
    const message = document.createElement("div");
    message.className = `message message-${role}`;
    if (meta) {
      const metaEl = document.createElement("div");
      metaEl.className = "meta";
      metaEl.textContent = meta;
      message.appendChild(metaEl);
    }
    const image = document.createElement("img");
    image.className = "message-image";
    image.src = imageDataUrl;
    image.alt = "Question screenshot";
    message.appendChild(image);
    ui.chatLog.appendChild(message);
    ui.chatLog.scrollTop = ui.chatLog.scrollHeight;
  };
  var normalizeWpm = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return DEFAULTS.wpm;
    }
    return Math.max(30, Math.min(120, Math.round(numeric)));
  };
  var setBusyState = () => {
    const busy = state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting;
    ui.rstBtn.disabled = busy;
    ui.automateBtn.disabled = busy;
    ui.chatBtn.disabled = state.isSolving || state.isTyping || state.isAutomatingContinuous;
    ui.openSettingsBtn.disabled = busy;
    ui.stopBtn.disabled = !state.isTyping && !state.isAutomatingContinuous;
    updateChatComposerState();
  };
  var updateChatComposerState = () => {
    const hardBusy = state.isSolving || state.isTyping || state.isAutomatingContinuous;
    const busy = hardBusy || state.isChatting;
    const question = String(ui.chatInput?.value || "").trim();
    const canSend = Boolean(question) || Boolean(state.attachScreenshotOnNextChat);
    const canTypeCode = Boolean(question);
    if (ui.chatInput) {
      ui.chatInput.disabled = hardBusy;
    }
    if (ui.sendChatBtn) {
      ui.sendChatBtn.disabled = busy || !canSend;
    }
    if (ui.typeCodeBtn) {
      ui.typeCodeBtn.disabled = hardBusy || !canTypeCode;
    }
    if (ui.snapQuestionBtn) {
      ui.snapQuestionBtn.disabled = busy;
    }
    if (ui.snapSolveTypeBtn) {
      ui.snapSolveTypeBtn.disabled = busy;
    }
  };
  var updateSettingsSummary = () => {
    const activeIsGemini = isGeminiModel(state.settings.model);
    const providerLabel = activeIsGemini ? "Gemini" : "OpenAI";
    const activeKey = activeIsGemini ? state.settings.geminiApiKey : state.settings.apiKey;
    const keyStatus = activeKey ? "key set" : "key missing";
    ui.settingsSummary.textContent = `${providerLabel} ${keyStatus} | ${state.settings.model} | ${state.settings.wpm} WPM`;
  };
  var loadRuntimeSettings = async () => {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.apiKey,
      STORAGE_KEYS.geminiApiKey,
      STORAGE_KEYS.model,
      STORAGE_KEYS.wpm
    ]);
    state.settings.apiKey = String(stored[STORAGE_KEYS.apiKey] || "").trim();
    state.settings.geminiApiKey = String(stored[STORAGE_KEYS.geminiApiKey] || "").trim();
    const modelValue = String(stored[STORAGE_KEYS.model] || DEFAULTS.model);
    state.settings.model = ALLOWED_MODELS.has(modelValue) ? modelValue : DEFAULTS.model;
    state.settings.wpm = normalizeWpm(stored[STORAGE_KEYS.wpm] || DEFAULTS.wpm);
    updateSettingsSummary();
  };
  var getActiveTab = async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabs.length) {
      throw new Error("No active tab found.");
    }
    return tabs[0];
  };
  var wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  var isTuringsCraftUrl = (url) => {
    if (!url) {
      return false;
    }
    try {
      const parsed = new URL(url);
      return parsed.hostname === "turingscraft.com" || parsed.hostname.endsWith(".turingscraft.com");
    } catch (_error) {
      return false;
    }
  };
  var tryInjectContentScript = async (tabId) => {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["content.js"]
    });
  };
  var sendToActiveTab = async (payload) => {
    const tab = await getActiveTab();
    try {
      const response = await chrome.tabs.sendMessage(tab.id, payload);
      if (!response) {
        throw new Error("No response from page script.");
      }
      return response;
    } catch (_error) {
      if (isTuringsCraftUrl(tab.url)) {
        try {
          await tryInjectContentScript(tab.id);
          await wait(70);
          const retry = await chrome.tabs.sendMessage(tab.id, payload);
          if (retry) {
            return retry;
          }
        } catch (_injectError) {
        }
      }
      throw new Error(
        "Could not connect to the page. Open a CodeLab page on turingscraft.com/codelab.turingscraft.com and refresh it."
      );
    }
  };
  var loadImageDataUrl = (dataUrl) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load screenshot image."));
    image.src = dataUrl;
  });
  var selectSnapRegionInActiveTab = async () => {
    const tab = await getActiveTab();
    if (!isTuringsCraftUrl(tab.url)) {
      throw new Error("Open a CodeLab question page first, then use Snap Question.");
    }
    if (!Number.isFinite(Number(tab.id))) {
      throw new Error("Could not access active tab for screenshot region selection.");
    }
    const execution = await chrome.scripting.executeScript({
      target: { tabId: Number(tab.id) },
      func: () => new Promise((resolve) => {
        const existing = document.getElementById("__codelab_snap_overlay__");
        if (existing) {
          existing.remove();
        }
        const overlay = document.createElement("div");
        overlay.id = "__codelab_snap_overlay__";
        overlay.style.position = "fixed";
        overlay.style.left = "0";
        overlay.style.top = "0";
        overlay.style.width = "100vw";
        overlay.style.height = "100vh";
        overlay.style.background = "rgba(12, 18, 32, 0.20)";
        overlay.style.cursor = "crosshair";
        overlay.style.zIndex = "2147483647";
        overlay.style.userSelect = "none";
        overlay.style.touchAction = "none";
        const hint = document.createElement("div");
        hint.textContent = "Drag to snap question area (Esc to cancel)";
        hint.style.position = "fixed";
        hint.style.top = "12px";
        hint.style.left = "50%";
        hint.style.transform = "translateX(-50%)";
        hint.style.padding = "6px 10px";
        hint.style.borderRadius = "8px";
        hint.style.background = "rgba(0, 0, 0, 0.72)";
        hint.style.color = "#fff";
        hint.style.fontSize = "12px";
        hint.style.fontFamily = "system-ui, -apple-system, Segoe UI, sans-serif";
        hint.style.pointerEvents = "none";
        overlay.appendChild(hint);
        const box = document.createElement("div");
        box.style.position = "fixed";
        box.style.border = "2px solid #6cb6ff";
        box.style.background = "rgba(80, 170, 255, 0.16)";
        box.style.display = "none";
        box.style.pointerEvents = "none";
        overlay.appendChild(box);
        let dragging = false;
        let startX = 0;
        let startY = 0;
        let currentX = 0;
        let currentY = 0;
        let activePointerId = null;
        const cleanup = (result) => {
          document.removeEventListener("keydown", onKeyDown, true);
          overlay.removeEventListener("pointerdown", onPointerDown, true);
          overlay.removeEventListener("pointermove", onPointerMove, true);
          overlay.removeEventListener("pointerup", onPointerUp, true);
          overlay.removeEventListener("pointercancel", onPointerCancel, true);
          overlay.remove();
          resolve(result);
        };
        const renderBox = () => {
          const left = Math.min(startX, currentX);
          const top = Math.min(startY, currentY);
          const width = Math.abs(currentX - startX);
          const height = Math.abs(currentY - startY);
          box.style.display = "block";
          box.style.left = `${left}px`;
          box.style.top = `${top}px`;
          box.style.width = `${width}px`;
          box.style.height = `${height}px`;
        };
        const onKeyDown = (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            cleanup(null);
          }
        };
        const onPointerDown = (event) => {
          if (event.button !== 0) {
            return;
          }
          event.preventDefault();
          dragging = true;
          activePointerId = event.pointerId;
          try {
            overlay.setPointerCapture?.(event.pointerId);
          } catch (_error) {
          }
          startX = event.clientX;
          startY = event.clientY;
          currentX = event.clientX;
          currentY = event.clientY;
          renderBox();
        };
        const onPointerMove = (event) => {
          if (!dragging || activePointerId !== null && event.pointerId !== activePointerId) {
            return;
          }
          event.preventDefault();
          currentX = event.clientX;
          currentY = event.clientY;
          renderBox();
        };
        const finalizeSelection = () => {
          const x = Math.min(startX, currentX);
          const y = Math.min(startY, currentY);
          const width = Math.abs(currentX - startX);
          const height = Math.abs(currentY - startY);
          if (width < 8 || height < 8) {
            cleanup(null);
            return;
          }
          cleanup({
            x,
            y,
            width,
            height,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight
          });
        };
        const onPointerUp = (event) => {
          if (!dragging || activePointerId !== null && event.pointerId !== activePointerId) {
            return;
          }
          event.preventDefault();
          try {
            overlay.releasePointerCapture?.(event.pointerId);
          } catch (_error) {
          }
          dragging = false;
          activePointerId = null;
          currentX = event.clientX;
          currentY = event.clientY;
          renderBox();
          finalizeSelection();
        };
        const onPointerCancel = () => {
          if (!dragging) {
            cleanup(null);
            return;
          }
          dragging = false;
          activePointerId = null;
          cleanup(null);
        };
        if (!document.body) {
          resolve(null);
          return;
        }
        document.addEventListener("keydown", onKeyDown, true);
        overlay.addEventListener("pointerdown", onPointerDown, true);
        overlay.addEventListener("pointermove", onPointerMove, true);
        overlay.addEventListener("pointerup", onPointerUp, true);
        overlay.addEventListener("pointercancel", onPointerCancel, true);
        document.body.appendChild(overlay);
      })
    });
    return execution?.[0]?.result || null;
  };
  var cropScreenshotDataUrl = async (dataUrl, region) => {
    const image = await loadImageDataUrl(dataUrl);
    if (!region || !Number.isFinite(Number(region.width)) || !Number.isFinite(Number(region.height))) {
      return dataUrl;
    }
    const viewportWidth = Math.max(1, Number(region.viewportWidth) || image.naturalWidth);
    const viewportHeight = Math.max(1, Number(region.viewportHeight) || image.naturalHeight);
    const scaleX = image.naturalWidth / viewportWidth;
    const scaleY = image.naturalHeight / viewportHeight;
    const sourceX = Math.max(0, Math.min(image.naturalWidth - 1, Math.round(Number(region.x) * scaleX)));
    const sourceY = Math.max(0, Math.min(image.naturalHeight - 1, Math.round(Number(region.y) * scaleY)));
    const sourceWidth = Math.max(1, Math.round(Number(region.width) * scaleX));
    const sourceHeight = Math.max(1, Math.round(Number(region.height) * scaleY));
    const clampedWidth = Math.min(sourceWidth, image.naturalWidth - sourceX);
    const clampedHeight = Math.min(sourceHeight, image.naturalHeight - sourceY);
    const canvas = document.createElement("canvas");
    canvas.width = clampedWidth;
    canvas.height = clampedHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      return dataUrl;
    }
    context.drawImage(
      image,
      sourceX,
      sourceY,
      clampedWidth,
      clampedHeight,
      0,
      0,
      clampedWidth,
      clampedHeight
    );
    return canvas.toDataURL("image/png");
  };
  var captureQuestionScreenshot = async () => {
    const tab = await getActiveTab();
    if (!isTuringsCraftUrl(tab.url)) {
      throw new Error("Open a CodeLab question page first, then use Snap Question.");
    }
    const region = await selectSnapRegionInActiveTab();
    if (!region) {
      return null;
    }
    const windowId = Number.isFinite(Number(tab.windowId)) ? Number(tab.windowId) : void 0;
    const dataUrl = windowId === void 0 ? await chrome.tabs.captureVisibleTab(void 0, { format: "png" }) : await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
    if (typeof dataUrl !== "string" || !/^data:image\/png;base64,/i.test(dataUrl)) {
      throw new Error("Screenshot capture failed.");
    }
    const croppedDataUrl = await cropScreenshotDataUrl(dataUrl, region);
    return {
      dataUrl: croppedDataUrl,
      region
    };
  };
  var cleanAIOutput = (rawText) => {
    let output = String(rawText || "").trim();
    const fencedMatch = output.match(/```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/);
    if (fencedMatch?.[1]) {
      output = fencedMatch[1].trim();
    }
    output = output.replace(/^\s*(here(?:'s| is)|sure|certainly)[^\n]*\n+/i, "").replace(/^\s*code\s*:\s*/i, "").trim();
    return output;
  };
  var extractCodeFromInput = (rawText) => {
    const raw = String(rawText || "").trim();
    if (!raw) {
      return "";
    }
    const fencedChunks = [];
    const fencedRegex = /```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g;
    for (const match of raw.matchAll(fencedRegex)) {
      const chunk = String(match?.[1] || "").trim();
      if (chunk) {
        fencedChunks.push(chunk);
      }
    }
    const combined = fencedChunks.length > 0 ? fencedChunks.join("\n\n") : raw;
    return combined.replace(/\r\n?/g, "\n").trim();
  };
  var inferTopicIdFromProblemText = (problemText) => {
    const match = String(problemText || "").match(/\b(\d{4,6})\b/);
    return match?.[1] || "";
  };
  var normalizeSubmitAndNextResponse = (value) => {
    if (!value || typeof value !== "object") {
      return null;
    }
    const raw = value;
    const ok = raw.ok === true;
    const submitted = raw.submitted === true;
    const nextClicked = raw.nextClicked === true;
    const topicClicked = raw.topicClicked === true;
    const navigationMode = raw.navigationMode === "next_button" || raw.navigationMode === "workspace_topic" || raw.navigationMode === "none" ? raw.navigationMode : "none";
    const nextTopicId = typeof raw.nextTopicId === "string" ? raw.nextTopicId : void 0;
    const nextTopicLabel = typeof raw.nextTopicLabel === "string" ? raw.nextTopicLabel : void 0;
    const hasMoreTopics = typeof raw.hasMoreTopics === "boolean" ? raw.hasMoreTopics : void 0;
    const message = typeof raw.message === "string" ? raw.message : void 0;
    const error = typeof raw.error === "string" ? raw.error : void 0;
    if (!ok && !error) {
      return null;
    }
    return {
      ok,
      submitted,
      nextClicked,
      topicClicked,
      navigationMode,
      nextTopicId,
      nextTopicLabel,
      hasMoreTopics,
      message,
      error
    };
  };
  var readProblemCore = async () => {
    const response = await sendToActiveTab({ type: "readProblem" });
    if (!response.ok) {
      throw new Error(response.error || "Failed to read the problem.");
    }
    state.currentProblem = response.problemText;
    state.currentProblemMeta = response.meta && typeof response.meta === "object" ? response.meta : null;
    const confidenceValue = Number(state.currentProblemMeta?.confidence);
    const confidenceSuffix = Number.isFinite(confidenceValue) ? ` (confidence ${confidenceValue.toFixed(2)})` : "";
    addMessage("system", `Problem captured from ${response.source}${confidenceSuffix}.`, "RST");
    if (state.currentProblemMeta?.fallbackUsed) {
      addMessage("system", "Smart extraction was low confidence, so fallback DOM capture was used.", "RST");
    }
    addMessage("ai", response.problemText, "Problem Text");
  };
  var ensureApiKey = () => {
    const requiresGeminiKey = isGeminiModel(state.settings.model);
    const apiKey = requiresGeminiKey ? state.settings.geminiApiKey : state.settings.apiKey;
    if (!apiKey) {
      throw new Error(
        requiresGeminiKey ? "Open Settings and add your Gemini API key first." : "Open Settings and add your OpenAI API key first."
      );
    }
  };
  var solveCore = async () => {
    if (!state.currentProblem.trim()) {
      throw new Error("No problem loaded. Click RST first.");
    }
    addMessage(
      "system",
      `Solving with ${isGeminiModel(state.settings.model) ? "Gemini" : "OpenAI"}...`,
      "AI"
    );
    const response = await chrome.runtime.sendMessage({
      type: "solveWithAI",
      problemText: state.currentProblem,
      problemMeta: state.currentProblemMeta,
      model: state.settings.model
    });
    if (!response?.ok) {
      throw new Error(response?.error || "AI solve request failed.");
    }
    if (response.cleaned) {
      addMessage("system", "Cleaned noisy prompt text before solving.", "Prompt Cleanup");
    }
    if (response.cleanupWarning) {
      addMessage("system", response.cleanupWarning, "Warning");
    }
    const cleanupDiagnostics = response.cleanupDiagnostics && typeof response.cleanupDiagnostics === "object" ? response.cleanupDiagnostics : null;
    if (cleanupDiagnostics?.instructionFidelityChecked) {
      if (cleanupDiagnostics.pass2Ok) {
        addMessage("system", "Cleanup validated instruction fidelity.", "Prompt Cleanup");
      } else {
        addMessage("system", "Cleanup used fallback fidelity path.", "Prompt Cleanup");
      }
    }
    const cleanedSolution = cleanAIOutput(response.solution);
    if (!cleanedSolution) {
      throw new Error("AI response was empty after cleanup.");
    }
    state.latestSolution = cleanedSolution;
    addMessage("ai", cleanedSolution, `Solution (${state.settings.model})`);
  };
  var typeSolutionCore = async (metaLabel = "RST") => {
    if (!state.latestSolution.trim()) {
      throw new Error("No solution available yet.");
    }
    state.isTyping = true;
    setBusyState();
    try {
      const response = await sendToActiveTab({
        type: "typeSolution",
        code: state.latestSolution,
        wpm: state.settings.wpm
      });
      if (!response.ok) {
        throw new Error(response.error || "Typing failed.");
      }
      if (response.stopped) {
        addMessage("system", `Typing stopped after ${response.typedCount} characters.`, metaLabel);
        return { stopped: true };
      }
      addMessage("system", `Finished typing ${response.typedCount} characters.`, metaLabel);
      return { stopped: false };
    } finally {
      state.isTyping = false;
      setBusyState();
    }
  };
  var submitAndNextCore = async () => {
    const rawResponse = await sendToActiveTab({ type: "submitAndNext" });
    const response = normalizeSubmitAndNextResponse(rawResponse);
    if (!response) {
      throw new Error("Submit + Next response was malformed.");
    }
    if (!response.ok) {
      throw new Error(response.error || "Submit + Next failed.");
    }
    if (response.navigationMode === "next_button") {
      addMessage("system", response.message || "Submitted and moved to the next exercise.", "Submit + Next");
    } else if (response.navigationMode === "workspace_topic") {
      const topicSuffix = response.nextTopicId ? ` (${response.nextTopicId}${response.nextTopicLabel ? `: ${response.nextTopicLabel}` : ""})` : "";
      addMessage(
        "system",
        response.message || `Submitted and advanced via TOC row${topicSuffix}.`,
        "Submit + TOC"
      );
    } else {
      addMessage(
        "system",
        response.message || "Submitted. No additional unchecked topics were found.",
        "Submit + Next"
      );
    }
    return response;
  };
  var ensureWorkAreaCore = async (metaLabel = "Work Area") => {
    const response = await sendToActiveTab({ type: "ensureWorkArea" });
    if (!response?.ok) {
      throw new Error(response?.error || "Could not prepare work area before solving.");
    }
    const message = typeof response.message === "string" ? response.message : "";
    if (message && !/already ready/i.test(message)) {
      addMessage("system", message, metaLabel);
    }
    return response;
  };
  var handleRST = async () => {
    if (state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting) {
      return;
    }
    state.isSolving = true;
    setBusyState();
    try {
      await loadRuntimeSettings();
      ensureApiKey();
      await ensureWorkAreaCore("RST");
      await readProblemCore();
      await solveCore();
      state.isSolving = false;
      setBusyState();
      const typingResult = await typeSolutionCore();
      if (typingResult.stopped) {
        return;
      }
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "RST failed.", "Error");
    } finally {
      state.isSolving = false;
      setBusyState();
    }
  };
  var handleAutomate = async () => {
    if (state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting) {
      return;
    }
    state.isAutomatingContinuous = true;
    state.stopAutomationRequested = false;
    state.automateRunCount = 0;
    setBusyState();
    try {
      await loadRuntimeSettings();
      ensureApiKey();
      addMessage(
        "system",
        `Automate started (max ${MAX_AUTOMATE_TOPICS_PER_RUN} topics). Stop will apply after current topic.`,
        "Automate"
      );
      while (state.automateRunCount < MAX_AUTOMATE_TOPICS_PER_RUN) {
        if (state.stopAutomationRequested) {
          break;
        }
        const cycleNumber = state.automateRunCount + 1;
        addMessage("system", `Starting topic cycle ${cycleNumber}/${MAX_AUTOMATE_TOPICS_PER_RUN}.`, "Automate");
        state.isSolving = true;
        setBusyState();
        try {
          await ensureWorkAreaCore("Automate");
          await readProblemCore();
          const inferredTopicId = inferTopicIdFromProblemText(state.currentProblem);
          if (inferredTopicId) {
            addMessage("system", `Detected current topic ${inferredTopicId}.`, "Automate");
          }
          await solveCore();
        } finally {
          state.isSolving = false;
          setBusyState();
        }
        if (state.stopAutomationRequested) {
          break;
        }
        const typingResult = await typeSolutionCore();
        if (typingResult.stopped) {
          state.stopAutomationRequested = true;
          break;
        }
        if (state.stopAutomationRequested) {
          break;
        }
        const navigationResult = await submitAndNextCore();
        state.automateRunCount += 1;
        const topicSuffix = navigationResult.nextTopicId ? ` -> ${navigationResult.nextTopicId}${navigationResult.nextTopicLabel ? ` (${navigationResult.nextTopicLabel})` : ""}` : "";
        const navigationLabel = navigationResult.navigationMode === "workspace_topic" ? "workspace_topic (toc_row)" : navigationResult.navigationMode || "none";
        addMessage(
          "system",
          `Cycle ${state.automateRunCount} complete. Navigation: ${navigationLabel}${topicSuffix}.`,
          "Automate"
        );
        if (navigationResult.navigationMode === "none" && navigationResult.hasMoreTopics === false) {
          addMessage(
            "system",
            `Automate finished after ${state.automateRunCount} topic(s): no further Next target found.`,
            "Automate"
          );
          return;
        }
        if (navigationResult.navigationMode === "none") {
          addMessage(
            "system",
            `Automate finished after ${state.automateRunCount} topic(s): navigation ended.`,
            "Automate"
          );
          return;
        }
        const settleDelayMs = navigationResult.navigationMode === "workspace_topic" ? 1350 : navigationResult.navigationMode === "next_button" ? 950 : 700;
        await wait(settleDelayMs);
      }
      if (state.stopAutomationRequested) {
        addMessage("system", `Automate stopped after ${state.automateRunCount} topic(s).`, "Automate");
      } else if (state.automateRunCount >= MAX_AUTOMATE_TOPICS_PER_RUN) {
        addMessage(
          "system",
          `Automate hit the safety cap (${MAX_AUTOMATE_TOPICS_PER_RUN} topics).`,
          "Automate"
        );
      }
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "Automate failed.", "Error");
    } finally {
      state.isSolving = false;
      state.isAutomatingContinuous = false;
      state.stopAutomationRequested = false;
      setBusyState();
    }
  };
  var handleStopTyping = async () => {
    if (state.isAutomatingContinuous) {
      state.stopAutomationRequested = true;
      addMessage("system", "Stop requested. Automation will stop after the current topic.", "Automate");
      setBusyState();
    }
    try {
      const response = await sendToActiveTab({ type: "stopTyping" });
      if (!response.ok) {
        throw new Error(response.error || "Could not stop typing.");
      }
      state.isTyping = false;
      setBusyState();
      addMessage("system", "Stop signal sent to typing pipeline.", "Typing");
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "Failed to send stop signal.", "Error");
    }
  };
  var focusChatInput = () => {
    if (!ui.chatInput) {
      return;
    }
    try {
      ui.chatInput.focus({ preventScroll: true });
    } catch (_error) {
      ui.chatInput.focus();
    }
  };
  var handleSnapQuestion = async () => {
    if (state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting) {
      return;
    }
    try {
      addMessage("system", "Drag on the page to select question area. Press Esc to cancel.", "Snap");
      const screenshotCapture = await captureQuestionScreenshot();
      if (!screenshotCapture) {
        addMessage("system", "Snap canceled.", "Snap");
        return;
      }
      const screenshotDataUrl = screenshotCapture.dataUrl;
      state.latestQuestionScreenshotDataUrl = screenshotDataUrl;
      state.attachScreenshotOnNextChat = true;
      let topicId = "";
      try {
        const response = await sendToActiveTab({ type: "readProblem" });
        if (response?.ok) {
          state.currentProblem = String(response.problemText || "");
          state.currentProblemMeta = response.meta && typeof response.meta === "object" ? response.meta : null;
          topicId = inferTopicIdFromProblemText(state.currentProblem);
        }
      } catch (_error) {
      }
      addMessage(
        "system",
        `Snapped screenshot selection${topicId ? ` for ${topicId}` : ""}.`,
        "Snap"
      );
      addImageMessage("system", screenshotDataUrl, "Snap Preview");
      if (ui.chatInput && !String(ui.chatInput.value || "").trim()) {
        ui.chatInput.value = "Using this screenshot, explain what the question is asking and the required output shape.";
      }
      focusChatInput();
      updateChatComposerState();
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "Snap question failed.", "Error");
    }
  };
  var handleSnapSolveType = async () => {
    if (state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting) {
      return;
    }
    state.isSolving = true;
    setBusyState();
    try {
      await loadRuntimeSettings();
      ensureApiKey();
      addMessage("system", "Drag on the page to select area to solve. Press Esc to cancel.", "Snap Solve+Type");
      const screenshotCapture = await captureQuestionScreenshot();
      if (!screenshotCapture) {
        addMessage("system", "Snap canceled.", "Snap Solve+Type");
        return;
      }
      const screenshotDataUrl = screenshotCapture.dataUrl;
      state.latestQuestionScreenshotDataUrl = screenshotDataUrl;
      state.attachScreenshotOnNextChat = false;
      addImageMessage("system", screenshotDataUrl, "Snap Solve+Type Preview");
      await ensureWorkAreaCore("Snap Solve+Type");
      let extractedProblemText = "";
      try {
        const readResponse = await sendToActiveTab({ type: "readProblem" });
        if (readResponse?.ok) {
          extractedProblemText = String(readResponse.problemText || "").trim();
          state.currentProblem = extractedProblemText;
          state.currentProblemMeta = readResponse.meta && typeof readResponse.meta === "object" ? readResponse.meta : null;
        }
      } catch (_error) {
      }
      addMessage(
        "system",
        `Solving snapped selection with ${isGeminiModel(state.settings.model) ? "Gemini" : "OpenAI"}...`,
        "Snap Solve+Type"
      );
      const response = await chrome.runtime.sendMessage({
        type: "solveWithAISnapshot",
        questionImageDataUrl: screenshotDataUrl,
        problemText: extractedProblemText || void 0,
        model: state.settings.model
      });
      if (!response?.ok) {
        throw new Error(response?.error || "Snapshot solve request failed.");
      }
      const cleanedSolution = cleanAIOutput(response.solution);
      if (!cleanedSolution) {
        throw new Error("AI response was empty after cleanup.");
      }
      state.latestSolution = cleanedSolution;
      addMessage("ai", cleanedSolution, `Solution (${state.settings.model})`);
      const typingResult = await typeSolutionCore("Snap Solve+Type");
      if (typingResult.stopped) {
        return;
      }
    } catch (error) {
      addMessage(
        "system",
        error instanceof Error ? error.message : "Snap Solve+Type failed.",
        "Error"
      );
    } finally {
      state.isSolving = false;
      setBusyState();
    }
  };
  var handleChatAsk = async () => {
    if (state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting) {
      return;
    }
    try {
      await loadRuntimeSettings();
      ensureApiKey();
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "Chat setup failed.", "Error");
      return;
    }
    let question = String(ui.chatInput?.value || "").trim();
    const includeScreenshot = Boolean(state.attachScreenshotOnNextChat && state.latestQuestionScreenshotDataUrl);
    if (!question && includeScreenshot) {
      question = "Use the snapped screenshot to explain and solve this question.";
    }
    if (!question) {
      focusChatInput();
      return;
    }
    ui.chatInput.value = "";
    updateChatComposerState();
    addMessage("user", question, "Chat");
    state.isChatting = true;
    setBusyState();
    try {
      const response = await chrome.runtime.sendMessage({
        type: "chatWithAI",
        question,
        model: state.settings.model,
        problemText: state.currentProblem || void 0,
        questionImageDataUrl: includeScreenshot ? state.latestQuestionScreenshotDataUrl : void 0
      });
      if (!response?.ok) {
        throw new Error(response?.error || "Chat request failed.");
      }
      const answer = String(response.answer || "").trim();
      if (!answer) {
        throw new Error("AI returned an empty chat response.");
      }
      if (includeScreenshot) {
        state.attachScreenshotOnNextChat = false;
        addMessage("system", "Used snapped screenshot in this chat request.", "Chat");
      }
      addMessage("ai", answer, "Chat");
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "Chat failed.", "Error");
    } finally {
      state.isChatting = false;
      setBusyState();
      focusChatInput();
    }
  };
  var handleTypeCodeFromChat = async () => {
    if (state.isSolving || state.isTyping || state.isAutomatingContinuous || state.isChatting) {
      return;
    }
    const rawInput = String(ui.chatInput?.value || "");
    const codeToType = extractCodeFromInput(rawInput);
    if (!codeToType) {
      focusChatInput();
      return;
    }
    try {
      await loadRuntimeSettings();
    } catch (_error) {
    }
    ui.chatInput.value = "";
    updateChatComposerState();
    addMessage("system", "Typing pasted code into the active work area.", "Type Code");
    try {
      await ensureWorkAreaCore("Type Code");
      state.latestSolution = codeToType;
      await typeSolutionCore("Type Code");
    } catch (error) {
      addMessage("system", error instanceof Error ? error.message : "Typing pasted code failed.", "Error");
    } finally {
      focusChatInput();
    }
  };
  var init = async () => {
    ui.openSettingsBtn = document.getElementById("openSettingsBtn");
    ui.settingsSummary = document.getElementById("settingsSummary");
    ui.rstBtn = document.getElementById("rstBtn");
    ui.automateBtn = document.getElementById("automateBtn");
    ui.stopBtn = document.getElementById("stopBtn");
    ui.chatBtn = document.getElementById("chatBtn");
    ui.chatLog = document.getElementById("chatLog");
    ui.chatInput = document.getElementById("chatInput");
    ui.sendChatBtn = document.getElementById("sendChatBtn");
    ui.typeCodeBtn = document.getElementById("typeCodeBtn");
    ui.snapQuestionBtn = document.getElementById("snapQuestionBtn");
    ui.snapSolveTypeBtn = document.getElementById("snapSolveTypeBtn");
    await loadRuntimeSettings();
    setBusyState();
    ui.openSettingsBtn.addEventListener("click", () => {
      void chrome.runtime.openOptionsPage();
    });
    ui.rstBtn.addEventListener("click", () => {
      void handleRST();
    });
    ui.automateBtn.addEventListener("click", () => {
      void handleAutomate();
    });
    ui.stopBtn.addEventListener("click", () => {
      void handleStopTyping();
    });
    ui.chatBtn.addEventListener("click", () => {
      if (String(ui.chatInput?.value || "").trim() || state.attachScreenshotOnNextChat) {
        void handleChatAsk();
        return;
      }
      focusChatInput();
    });
    ui.sendChatBtn.addEventListener("click", () => {
      void handleChatAsk();
    });
    ui.typeCodeBtn.addEventListener("click", () => {
      void handleTypeCodeFromChat();
    });
    ui.snapQuestionBtn.addEventListener("click", () => {
      void handleSnapQuestion();
    });
    ui.snapSolveTypeBtn.addEventListener("click", () => {
      void handleSnapSolveType();
    });
    ui.chatInput.addEventListener("input", () => {
      updateChatComposerState();
    });
    ui.chatInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void handleChatAsk();
      }
    });
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") {
        return;
      }
      if (changes[STORAGE_KEYS.apiKey] || changes[STORAGE_KEYS.geminiApiKey] || changes[STORAGE_KEYS.model] || changes[STORAGE_KEYS.wpm]) {
        void loadRuntimeSettings();
      }
    });
    addMessage(
      "system",
      "Ready. Use RST for read+solve+type, Automate for continuous progression, Snap Solve+Type for one-click snap/solve/type, Snap Question to capture for chat, Type Code to paste-and-type, and Chat to ask follow-ups.",
      "Status"
    );
  };
  document.addEventListener("DOMContentLoaded", () => {
    void init();
  });
})();
//# sourceMappingURL=sidebar.js.map
