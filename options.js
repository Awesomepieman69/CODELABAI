(() => {
  // src/options.js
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
  var ui = {};
  var saveStatusTimer = null;
  var setStatus = (text) => {
    ui.saveStatus.textContent = text;
    if (saveStatusTimer) {
      clearTimeout(saveStatusTimer);
    }
    if (text) {
      saveStatusTimer = setTimeout(() => {
        ui.saveStatus.textContent = "";
        saveStatusTimer = null;
      }, 1800);
    }
  };
  var normalizeWpm = (value) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return DEFAULTS.wpm;
    }
    return Math.max(30, Math.min(120, Math.round(numeric)));
  };
  var loadSettings = async () => {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.apiKey,
      STORAGE_KEYS.geminiApiKey,
      STORAGE_KEYS.model,
      STORAGE_KEYS.wpm
    ]);
    ui.apiKeyInput.value = String(stored[STORAGE_KEYS.apiKey] || "");
    ui.geminiApiKeyInput.value = String(stored[STORAGE_KEYS.geminiApiKey] || "");
    const modelValue = String(stored[STORAGE_KEYS.model] || DEFAULTS.model);
    ui.modelSelect.value = ALLOWED_MODELS.has(modelValue) ? modelValue : DEFAULTS.model;
    const wpm = normalizeWpm(stored[STORAGE_KEYS.wpm] || DEFAULTS.wpm);
    ui.wpmSlider.value = String(wpm);
    ui.wpmValue.textContent = `${wpm} WPM`;
  };
  var saveSettings = async () => {
    const selectedModel = String(ui.modelSelect.value || DEFAULTS.model);
    const payload = {
      [STORAGE_KEYS.apiKey]: ui.apiKeyInput.value.trim(),
      [STORAGE_KEYS.geminiApiKey]: ui.geminiApiKeyInput.value.trim(),
      [STORAGE_KEYS.model]: ALLOWED_MODELS.has(selectedModel) ? selectedModel : DEFAULTS.model,
      [STORAGE_KEYS.wpm]: normalizeWpm(ui.wpmSlider.value)
    };
    await chrome.storage.local.set(payload);
    setStatus("Settings saved");
  };
  var init = async () => {
    ui.apiKeyInput = document.getElementById("apiKeyInput");
    ui.geminiApiKeyInput = document.getElementById("geminiApiKeyInput");
    ui.modelSelect = document.getElementById("modelSelect");
    ui.wpmSlider = document.getElementById("wpmSlider");
    ui.wpmValue = document.getElementById("wpmValue");
    ui.saveBtn = document.getElementById("saveBtn");
    ui.saveStatus = document.getElementById("saveStatus");
    await loadSettings();
    ui.wpmSlider.addEventListener("input", () => {
      const wpm = normalizeWpm(ui.wpmSlider.value);
      ui.wpmValue.textContent = `${wpm} WPM`;
    });
    ui.saveBtn.addEventListener("click", () => {
      void saveSettings();
    });
  };
  document.addEventListener("DOMContentLoaded", () => {
    void init();
  });
})();
//# sourceMappingURL=options.js.map
