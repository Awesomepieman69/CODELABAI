// Source file for build output. Run `npm run build` to generate `/content.js`.
import Fuse from "fuse.js";
import pRetry, { AbortError } from "p-retry";

import { ContentMessageSchema } from "./shared/schemas.js";

if (!globalThis.__CODELAB_AI_ASSISTANT_CONTENT_LOADED__) {
  globalThis.__CODELAB_AI_ASSISTANT_CONTENT_LOADED__ = true;

const PROBLEM_SELECTORS = [
  "main",
  "article",
  "[role='main']",
  "[data-testid='TC_LAB_WORKBENCH']",
  "[data-testid*='TC_LAB_WORKBENCH']",
  "[data-testid='TC_LAB_WORKBENCH_TOPIC']",
  ".problem",
  ".problems",
  ".problem-description",
  ".instructions",
  ".instructionsPanel",
  ".testsuite-instructions-container",
  ".description",
  ".question",
  ".question-hint",
  ".task",
  ".code-renderer",
  ".code-import-wrapper",
  ".tradex-parson-instructions",
  "[class*='problem']",
  "[class*='instruction']",
  "[class*='question']",
  "[id*='problem']",
  "[id*='instruction']",
  "[aria-label*='problem' i]",
  "[aria-label*='instruction' i]",
  ".markdown",
  ".content"
];

const KEYWORDS = [
  "problem",
  "instructions",
  "write",
  "input",
  "output",
  "constraints",
  "example",
  "function",
  "return",
  "task"
];

const INSTRUCTION_ANCHOR_SELECTORS = [
  "[data-testid='TC_LAB_WORKBENCH_TOPIC']",
  "[data-testid*='TC_LAB_WORKBENCH_TOPIC']",
  "[data-testid*='INSTRUCTION']",
  "[data-testid*='PROMPT']",
  ".instructions",
  ".instructionsPanel",
  ".testsuite-instructions-container",
  ".problem-description",
  ".problem",
  ".question",
  ".task",
  ".markdown",
  ".content",
  "article",
  "main",
  "[role='main']"
];

const INSTRUCTION_HEADING_REGEX = /\b(instruction|prompt|problem|task|exercise|challenge|question)\b/i;

const NOISE_LINE_REGEXES = [
  /\bclick to collapse\b/i,
  /\bopen settings\b/i,
  /\bapi key\b/i,
  /\bauto-?submit\b/i,
  /\bwpm\b/i,
  /^\s*status\b/i,
  /^\s*settings?\b/i,
  /^\s*submit\s*(\+\s*next)?\s*$/i,
  /^\s*next\s*(exercise|question)?\s*$/i,
  /^\s*(rst|stop)\s*$/i,
  /\btoolbar\b/i,
  /\bside ?panel\b/i
];

const SMART_MIN_CHARS = 120;
const SMART_CONFIDENCE_THRESHOLD = 0.62;
const INSTRUCTION_TO_SUBMIT_MIN_CHARS = 60;
const INSTRUCTION_TO_SUBMIT_CONFIDENCE_THRESHOLD = 0.5;
const TEXT_BLOCK_SELECTOR =
  "p, li, pre, code, blockquote, h1, h2, h3, h4, h5, h6, td, th, div, section, article, main";

const typingState = {
  isTyping: false,
  stopRequested: false
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nowMs = () =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

const sleepWithStop = async (durationMs) => {
  let remaining = Math.max(0, durationMs);

  while (remaining > 0 && !typingState.stopRequested) {
    const chunk = Math.min(remaining, 24);
    await sleep(chunk);
    remaining -= chunk;
  }
};

const ACE_BRIDGE_REQUEST_EVENT = "__codelab_ai_ace_bridge_request__";
const ACE_BRIDGE_RESPONSE_EVENT = "__codelab_ai_ace_bridge_response__";
const ACE_BRIDGE_DOC_MARKER = "data-codelab-ai-ace-bridge";

const ensureAceBridge = (doc) => {
  if (!doc?.documentElement) {
    return false;
  }

  if (doc.documentElement.getAttribute(ACE_BRIDGE_DOC_MARKER) === "1") {
    return true;
  }

  const script = doc.createElement("script");
  script.textContent = `
    (function () {
      const REQ = ${JSON.stringify(ACE_BRIDGE_REQUEST_EVENT)};
      const RES = ${JSON.stringify(ACE_BRIDGE_RESPONSE_EVENT)};
      const READY = "__CODELAB_AI_ACE_BRIDGE_READY__";
      if (window[READY]) return;
      window[READY] = true;

      const getEditor = function () {
        const root = document.querySelector("#brace-editor, .ace_editor, [id*='brace-editor'], [class*='ace_editor']");
        if (!root) return null;
        try {
          if (root.env && root.env.editor) return root.env.editor;
          if (window.ace && typeof window.ace.edit === "function") return window.ace.edit(root);
        } catch (e) {}
        return null;
      };

      window.addEventListener(REQ, function (event) {
        const detail = event && event.detail ? event.detail : {};
        if (!detail.requestId || !detail.command) return;

        const response = { requestId: detail.requestId, ok: false };
        try {
          const editor = getEditor();
          if (!editor) {
            response.error = "ACE_NOT_FOUND";
          } else if (detail.command === "focus") {
            editor.focus();
            response.ok = true;
          } else if (detail.command === "isReadOnly") {
            response.ok = true;
            response.readOnly = Boolean(editor.getReadOnly && editor.getReadOnly());
          } else if (detail.command === "state") {
            const cursor = editor.getCursorPosition ? editor.getCursorPosition() : null;
            response.ok = true;
            response.length = editor.getValue ? editor.getValue().length : 0;
            response.cursor = cursor || null;
          } else if (detail.command === "insert") {
            const text = String(detail.text || "");
            editor.insert(text);
            const cursor = editor.getCursorPosition ? editor.getCursorPosition() : null;
            response.ok = true;
            response.length = editor.getValue ? editor.getValue().length : 0;
            response.cursor = cursor || null;
          } else if (detail.command === "clear") {
            if (editor.getReadOnly && editor.getReadOnly()) {
              response.error = "ACE_READ_ONLY";
            } else {
              if (typeof editor.setValue === "function") {
                editor.setValue("", -1);
              } else if (editor.session && typeof editor.session.setValue === "function") {
                editor.session.setValue("");
              }
              if (typeof editor.clearSelection === "function") {
                editor.clearSelection();
              }
              if (typeof editor.focus === "function") {
                editor.focus();
              }
              response.ok = true;
              response.length = editor.getValue ? editor.getValue().length : 0;
            }
          } else {
            response.error = "UNKNOWN_COMMAND";
          }
        } catch (error) {
          response.error = error && error.message ? error.message : String(error);
        }

        window.dispatchEvent(new CustomEvent(RES, { detail: response }));
      });
    })();
  `;

  try {
    (doc.documentElement || doc.head || doc.body).appendChild(script);
    script.remove();
    doc.documentElement.setAttribute(ACE_BRIDGE_DOC_MARKER, "1");
    return true;
  } catch (_error) {
    return false;
  }
};

const callAceBridge = (doc, command, payload = {}, timeoutMs = 700) =>
  new Promise((resolve) => {
    const targetWindow = doc?.defaultView;
    if (!targetWindow) {
      resolve({ ok: false, error: "ACE_BRIDGE_NO_WINDOW" });
      return;
    }

    if (!ensureAceBridge(doc)) {
      resolve({ ok: false, error: "ACE_BRIDGE_INJECT_FAILED" });
      return;
    }

    const requestId = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    let settled = false;

    const cleanup = () => {
      targetWindow.removeEventListener(ACE_BRIDGE_RESPONSE_EVENT, onResponse);
      clearTimeout(timer);
    };

    const onResponse = (event) => {
      const detail = event?.detail;
      if (!detail || detail.requestId !== requestId) {
        return;
      }

      settled = true;
      cleanup();
      resolve(detail);
    };

    const timer = targetWindow.setTimeout(() => {
      if (settled) {
        return;
      }

      cleanup();
      resolve({ ok: false, error: "ACE_BRIDGE_TIMEOUT" });
    }, timeoutMs);

    targetWindow.addEventListener(ACE_BRIDGE_RESPONSE_EVENT, onResponse);

    const CustomEventCtor = targetWindow.CustomEvent || CustomEvent;
    targetWindow.dispatchEvent(
      new CustomEventCtor(ACE_BRIDGE_REQUEST_EVENT, {
        detail: { requestId, command, ...payload }
      })
    );
  });

const normalizeWhitespace = (text) =>
  String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

const isVisible = (element) => {
  if (!element) {
    return false;
  }

  const ownerWindow = element.ownerDocument?.defaultView || window;
  const style = ownerWindow.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
    return false;
  }

  const rect = element.getBoundingClientRect();
  return rect.width > 16 && rect.height > 10;
};

const isTextContainerVisible = (element) => {
  if (!element) {
    return false;
  }

  const ownerWindow = element.ownerDocument?.defaultView || window;
  let node = element;

  while (node && node.nodeType === Node.ELEMENT_NODE) {
    const style = ownerWindow.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    if (node.hasAttribute?.("hidden") || node.getAttribute?.("aria-hidden") === "true") {
      return false;
    }

    if (node === element.ownerDocument?.body) {
      break;
    }
    node = node.parentElement;
  }

  return true;
};

const collectSameOriginDocuments = () => {
  const docs = [document];
  const queue = [document];
  const seen = new Set([document]);

  while (queue.length > 0) {
    const currentDoc = queue.shift();
    const frames = currentDoc.querySelectorAll("iframe, frame");

    for (const frame of frames) {
      try {
        const childDoc = frame.contentDocument;
        if (!childDoc || seen.has(childDoc)) {
          continue;
        }

        seen.add(childDoc);
        docs.push(childDoc);
        queue.push(childDoc);
      } catch (_error) {
        // Ignore cross-origin frames.
      }
    }
  }

  return docs;
};

const querySelectorAllDeep = (root, selector, out = []) => {
  if (!root || typeof root.querySelectorAll !== "function") {
    return out;
  }

  try {
    out.push(...root.querySelectorAll(selector));
  } catch (_error) {
    return out;
  }

  const allNodes = root.querySelectorAll("*");
  for (const node of allNodes) {
    if (node.shadowRoot) {
      querySelectorAllDeep(node.shadowRoot, selector, out);
    }
  }

  return out;
};

const scoreCandidate = (element, text, selectorHint) => {
  let score = 0;

  const lowerText = text.toLowerCase();
  const lowerSelector = selectorHint.toLowerCase();

  score += Math.min(text.length, 6000) / 130;

  for (const keyword of KEYWORDS) {
    if (lowerText.includes(keyword)) {
      score += 12;
    }
  }

  if (/problem|instruction|question|task|description/.test(lowerSelector)) {
    score += 35;
  }

  if (/workbench|testsuite|hint/.test(lowerSelector)) {
    score += 20;
  }

  if (element.matches("main, article, [role='main']")) {
    score += 18;
  }

  if (element.getAttribute("data-testid")?.includes("TC_LAB_WORKBENCH")) {
    score += 30;
  }

  const heading = element.querySelector("h1, h2, h3");
  if (heading && /problem|instruction|challenge|task/i.test(heading.textContent || "")) {
    score += 25;
  }

  return score;
};

const readProblemFromDom = () => {
  const docs = collectSameOriginDocuments();
  const allCandidates = [];
  const textFingerprints = new Set();

  const pushCandidate = (text, score, source) => {
    const normalized = normalizeWhitespace(text);
    if (normalized.length < 40) {
      return;
    }

    const key = normalized.slice(0, 220);
    if (textFingerprints.has(key)) {
      return;
    }

    textFingerprints.add(key);
    allCandidates.push({
      text: normalized.slice(0, 12000),
      score,
      source
    });
  };

  for (const doc of docs) {
    const source = doc === document ? "dom" : "iframe-dom";
    const seenElements = new Set();

    // Collect likely problem containers and score by visibility, size, and keywords.
    for (const selector of PROBLEM_SELECTORS) {
      const elements = querySelectorAllDeep(doc, selector);

      for (const element of elements) {
        if (seenElements.has(element) || !isVisible(element)) {
          continue;
        }

        seenElements.add(element);
        const text = normalizeWhitespace(element.innerText || element.textContent || "");
        if (text.length < 40) {
          continue;
        }

        pushCandidate(text, scoreCandidate(element, text, selector), source);
      }
    }

    // Headings plus nearby siblings are often where exercise prompts live.
    const headings = querySelectorAllDeep(doc, "h1, h2, h3, h4");
    for (const heading of headings) {
      const headingText = normalizeWhitespace(heading.textContent || "");
      if (!/problem|instruction|challenge|question|task|exercise|prompt/i.test(headingText)) {
        continue;
      }

      let combined = headingText;
      let sibling = heading.nextElementSibling;
      let appended = 0;

      while (sibling && appended < 4) {
        const siblingText = normalizeWhitespace(sibling.innerText || sibling.textContent || "");
        if (siblingText.length >= 30) {
          combined += `\n\n${siblingText}`;
        }

        sibling = sibling.nextElementSibling;
        appended += 1;
      }

      pushCandidate(combined, 90 + Math.min(combined.length / 140, 55), source);
    }

    const bodyText = normalizeWhitespace(doc.body?.innerText || "");
    if (bodyText.length >= 80) {
      pushCandidate(bodyText, 20 + Math.min(bodyText.length / 220, 40), source);
    }
  }

  allCandidates.sort((a, b) => b.score - a.score);
  return allCandidates[0] || null;
};

const readProblemFromDomEmergency = () => {
  const docs = collectSameOriginDocuments();
  const candidates = [];

  for (const doc of docs) {
    const rawBodyText = normalizeWhitespace(doc.body?.innerText || doc.documentElement?.innerText || "");
    if (rawBodyText.length < 80) {
      continue;
    }

    const cleaned = cleanExtractedLines(rawBodyText);
    if (!cleaned.text || cleaned.text.length < 80) {
      continue;
    }

    const keywordHits = countKeywordHits(cleaned.text);
    const includesExamples = includesExamplesSignal(cleaned.text);
    const confidence = scoreSmartExtraction({
      text: cleaned.text,
      hasAnchorHeading: false,
      hasBoundary: false,
      noiseHits: cleaned.noiseHits,
      keywordHits,
      includesExamples
    });

    candidates.push({
      text: cleaned.text.slice(0, 12000),
      source: doc === document ? "dom-emergency" : "iframe-dom-emergency",
      meta: createProblemMeta({
        confidence: Math.max(0.2, Math.min(0.58, confidence)),
        fallbackUsed: true,
        boundaryFound: false,
        noiseHits: cleaned.noiseHits,
        includesExamples,
        fromSelection: false,
        extractionSource: doc === document ? "dom-emergency" : "iframe-dom-emergency"
      })
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.meta.confidence - a.meta.confidence || b.text.length - a.text.length);
  return candidates[0];
};

const normalizeLineText = (text) =>
  String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/[•·]/g, " ")
    .replace(/\r/g, "")
    .replace(/\s+/g, " ")
    .trim();

const appendFragmentToLine = (current, fragment) => {
  if (!current) {
    return fragment;
  }

  if (!fragment) {
    return current;
  }

  if (/^[,.;:!?%)}\]]/.test(fragment) || /[(\[{/-]$/.test(current)) {
    return `${current}${fragment}`;
  }

  return `${current} ${fragment}`;
};

const isCodeLikeLine = (line) => {
  const text = String(line || "");
  return /[{};]/.test(text) || /\b(for|while|if|switch)\s*\(/.test(text);
};

const isPromptHeadingLine = (line) =>
  /^(task|input|output|constraints?|examples?|additional notes?|notes?|instructions?)(:|\b)/i.test(
    String(line || "")
  );

const reflowExtractedLines = (lines) => {
  const output = [];

  for (const rawLine of lines) {
    const line = normalizeLineText(rawLine);
    if (!line) {
      continue;
    }

    if (output.length === 0) {
      output.push(line);
      continue;
    }

    const prev = output[output.length - 1];
    const prevEndsSentence = /[.!?]$/.test(prev);
    const nextStartsLowerish = /^[a-z0-9(]/.test(line);
    const shortFragment = line.length <= 18;
    const prevLikelyContinues = /[:;,]$/.test(prev) || prev.length < 42;
    const keepSeparate =
      isPromptHeadingLine(prev) ||
      isPromptHeadingLine(line) ||
      /^[-*•]\s+/.test(line) ||
      isCodeLikeLine(prev) ||
      isCodeLikeLine(line);

    const shouldMerge =
      !keepSeparate && (shortFragment || (!prevEndsSentence && nextStartsLowerish) || prevLikelyContinues);

    if (shouldMerge) {
      output[output.length - 1] = appendFragmentToLine(prev, line);
    } else {
      output.push(line);
    }
  }

  return output;
};

const includesExamplesSignal = (text) =>
  /\b(example|examples|sample|input|output|constraint|constraints|test case|test cases)\b/i.test(
    String(text || "")
  );

const countKeywordHits = (text) => {
  const lowerText = String(text || "").toLowerCase();
  return KEYWORDS.reduce((count, keyword) => count + (lowerText.includes(keyword) ? 1 : 0), 0);
};

const isSampleRunContext = (element) => {
  if (!element) {
    return false;
  }

  const context =
    element.closest?.(
      "[id*='INTERACTIVE_SESSION'], [class*='interactive-session'], [class*='sample-run'], [id*='sample-run'], [data-component='TextDataRepresentation']"
    ) || element.closest?.("section, article, div");

  if (!context) {
    return false;
  }

  const headingText = normalizeLineText(
    context.querySelector?.("h1, h2, h3, h4, h5, [role='heading']")?.textContent || ""
  );
  const shortContext = normalizeLineText((context.innerText || context.textContent || "").slice(0, 520));
  const markerText = normalizeLineText(
    `${headingText} ${shortContext} ${context.getAttribute?.("aria-label") || ""} ${
      context.getAttribute?.("data-testid") || ""
    } ${context.id || ""} ${typeof context.className === "string" ? context.className : ""}`
  ).toLowerCase();

  return /\bsample\s*run\b/.test(markerText);
};

const extractSampleRunBlocksInDoc = (doc) => {
  if (!doc) {
    return [];
  }

  const selectors = [
    "[data-component='TextDataRepresentation'] .text-data-content",
    "[data-component='TextDataRepresentation'] .parse-htmlstring",
    ".text-data-content.show-spaces-only",
    ".parse-htmlstring"
  ];
  const seen = new Set();
  const blocks = [];

  for (const selector of selectors) {
    const elements = querySelectorAllDeep(doc, selector);
    for (const element of elements) {
      if (!element || !isVisible(element) || !isSampleRunContext(element)) {
        continue;
      }

      const rawText = String(element.innerText || element.textContent || "");
      const normalized = normalizeWhitespace(rawText);
      if (normalized.length < 12) {
        continue;
      }

      const key = normalized.slice(0, 220).toLowerCase();
      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      blocks.push(normalized.slice(0, 2000));
      if (blocks.length >= 3) {
        return blocks;
      }
    }
  }

  return blocks;
};

const isShortActionNoiseLine = (line) => {
  const normalized = normalizeLineText(line).toLowerCase();
  if (!normalized) {
    return false;
  }

  if (normalized.length > 28) {
    return false;
  }

  return /^(submit|next|save|run|check|settings?|status|rst|stop)\b/.test(normalized);
};

const isProblemNoiseLine = (line) => {
  const normalized = normalizeLineText(line);
  if (!normalized) {
    return true;
  }

  if (isShortActionNoiseLine(normalized)) {
    return true;
  }

  return NOISE_LINE_REGEXES.some((pattern) => pattern.test(normalized));
};

const countNoiseLines = (text) => {
  const lines = String(text || "").split("\n");
  let noiseHits = 0;

  for (const line of lines) {
    const normalized = normalizeLineText(line);
    if (!normalized) {
      continue;
    }

    if (isProblemNoiseLine(normalized)) {
      noiseHits += 1;
    }
  }

  return noiseHits;
};

const cleanExtractedLines = (text) => {
  const lines = String(text || "").split("\n");
  const unique = new Set();
  const cleanedLines = [];
  let noiseHits = 0;

  for (const line of lines) {
    const normalized = normalizeLineText(line);
    if (!normalized) {
      continue;
    }

    if (isProblemNoiseLine(normalized)) {
      noiseHits += 1;
      continue;
    }

    const key = normalized.toLowerCase();
    if (unique.has(key)) {
      continue;
    }

    unique.add(key);
    cleanedLines.push(normalized);
  }

  const reflowedLines = reflowExtractedLines(cleanedLines);

  return {
    text: normalizeWhitespace(reflowedLines.join("\n")),
    noiseHits
  };
};

const shouldSkipProblemTextElement = (element) => {
  if (!element) {
    return true;
  }

  const tagName = element.tagName?.toLowerCase?.() || "";
  if (new Set(["button", "input", "select", "textarea", "script", "style", "noscript"]).has(tagName)) {
    return true;
  }

  if (element.closest("button, [role='button'], nav, header, footer, aside")) {
    return true;
  }

  const inSampleRun = isSampleRunContext(element);
  const idClass = `${element.id || ""} ${typeof element.className === "string" ? element.className : ""}`.toLowerCase();
  const dataTestId = String(element.getAttribute?.("data-testid") || "").toLowerCase();

  if (/toolbar|control|setting|button|chat|sidebar|gutter|actions?/.test(idClass)) {
    return true;
  }

  if (!inSampleRun && /editor|ace_|codemirror|monaco/.test(idClass)) {
    return true;
  }

  if (/toolbar|setting|button|save|submit|next/.test(dataTestId)) {
    return true;
  }

  if (!inSampleRun && /editor|ace|codemirror|monaco/.test(dataTestId)) {
    return true;
  }

  return false;
};

const createProblemMeta = ({
  confidence = 0,
  fallbackUsed = false,
  boundaryFound = false,
  noiseHits = 0,
  includesExamples = false,
  fromSelection = false,
  extractionSource = ""
}) => ({
  confidence: Number(Math.max(0, Math.min(1, Number(confidence) || 0)).toFixed(2)),
  fallbackUsed: Boolean(fallbackUsed),
  boundaryFound: Boolean(boundaryFound),
  noiseHits: Math.max(0, Number.isFinite(Number(noiseHits)) ? Math.round(Number(noiseHits)) : 0),
  includesExamples: Boolean(includesExamples),
  fromSelection: Boolean(fromSelection),
  extractionSource: String(extractionSource || "").trim()
});

const scoreInstructionAnchor = (element, selector, text) => {
  let score = 0;
  const selectorLower = String(selector || "").toLowerCase();
  const idClass = `${element.id || ""} ${typeof element.className === "string" ? element.className : ""}`.toLowerCase();
  const testId = String(element.getAttribute("data-testid") || "").toLowerCase();

  score += Math.min(text.length, 5000) / 180;

  if (/instruction|problem|question|task|prompt|description|testsuite|markdown/.test(selectorLower)) {
    score += 28;
  }

  if (element.matches("main, article, [role='main']")) {
    score += 10;
  }

  if (testId.includes("tc_lab_workbench")) {
    score += 20;
  }

  if (/editor|ace|codemirror|monaco|console|output/.test(idClass)) {
    score -= 32;
  }

  return score;
};

const findInstructionAnchorsInDoc = (doc) => {
  const seen = new Set();
  const candidates = [];

  for (const selector of INSTRUCTION_ANCHOR_SELECTORS) {
    const elements = querySelectorAllDeep(doc, selector);
    for (const element of elements) {
      if (seen.has(element) || !isVisible(element)) {
        continue;
      }
      seen.add(element);

      const text = normalizeWhitespace(element.innerText || element.textContent || "");
      if (text.length < 40) {
        continue;
      }

      const heading = element.querySelector("h1, h2, h3, h4, h5");
      const headingText = normalizeLineText(
        `${heading?.textContent || ""} ${element.getAttribute("aria-label") || ""}`
      );
      const hasAnchorHeading = INSTRUCTION_HEADING_REGEX.test(headingText);
      const keywordHits = countKeywordHits(text);

      const score =
        scoreInstructionAnchor(element, selector, text) +
        Math.min(keywordHits, 6) * 2.4 +
        (hasAnchorHeading ? 22 : 0);

      candidates.push({
        element,
        score,
        hasAnchorHeading
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 10);
};

const getAnchorLeadText = (element) => {
  const normalized = normalizeWhitespace(element?.innerText || element?.textContent || "");
  if (!normalized) {
    return "";
  }

  return normalized
    .split("\n")
    .map((line) => normalizeLineText(line))
    .filter(Boolean)
    .slice(0, 3)
    .join(" ");
};

const pickInstructionsStartAnchor = (anchors, submitBoundaryElement) => {
  let best = null;

  for (const anchor of anchors) {
    const leadText = getAnchorLeadText(anchor.element);
    if (!leadText) {
      continue;
    }

    let score = anchor.score;
    const lowerLeadText = leadText.toLowerCase();
    const idClass = `${anchor.element.id || ""} ${
      typeof anchor.element.className === "string" ? anchor.element.className : ""
    }`.toLowerCase();
    const dataTestId = String(anchor.element.getAttribute?.("data-testid") || "").toLowerCase();

    if (/^instructions?\b/.test(lowerLeadText)) {
      score += 125;
    } else if (/\binstructions?\b/.test(lowerLeadText)) {
      score += 70;
    }

    if (/\binstructions?\s+for\b/.test(lowerLeadText)) {
      score += 60;
    }

    if (/\b(?:chapter|toc|java)\b/.test(lowerLeadText)) {
      score -= 60;
    }

    if (/instruction|testsuite|workbench/.test(idClass) || /instruction|testsuite|workbench/.test(dataTestId)) {
      score += 25;
    }

    if (anchor.element.matches?.("main, article, [role='main']")) {
      score -= 120;
    }

    if (submitBoundaryElement && !canUseBoundaryForRange(anchor.element, submitBoundaryElement)) {
      score -= 160;
    }

    if (!best || score > best.score) {
      best = {
        ...anchor,
        score,
        leadText
      };
    }
  }

  if (!best || best.score < 40) {
    return null;
  }

  return best;
};

const readProblemInstructionToSubmit = () => {
  const docs = collectSameOriginDocuments();
  const candidates = [];
  const seenFingerprints = new Set();

  for (const doc of docs) {
    const submitBoundary = getBestActionCandidateInDoc("submit", doc);
    if (!submitBoundary?.element) {
      continue;
    }

    const anchors = findInstructionAnchorsInDoc(doc);
    if (anchors.length === 0) {
      continue;
    }

    const anchor = pickInstructionsStartAnchor(anchors, submitBoundary.element);
    if (!anchor) {
      continue;
    }

    const extracted = extractTextRange(anchor.element, submitBoundary.element);
    if (!extracted.boundaryFound || !extracted.text || extracted.text.length < INSTRUCTION_TO_SUBMIT_MIN_CHARS) {
      continue;
    }

    const sampleRunBlocks = extractSampleRunBlocksInDoc(doc);
    const sampleRunText =
      sampleRunBlocks.length > 0
        ? sampleRunBlocks.map((block, index) => `Sample Run ${index + 1}:\n${block}`).join("\n\n")
        : "";
    const mergedText = normalizeWhitespace(
      sampleRunText ? `${extracted.text}\n\n${sampleRunText}` : extracted.text
    );
    if (mergedText.length < INSTRUCTION_TO_SUBMIT_MIN_CHARS) {
      continue;
    }

    const fingerprint = mergedText.slice(0, 260).toLowerCase();
    if (seenFingerprints.has(fingerprint)) {
      continue;
    }
    seenFingerprints.add(fingerprint);

    const keywordHits = countKeywordHits(mergedText);
    const includesExamples = includesExamplesSignal(mergedText) || sampleRunBlocks.length > 0;
    const confidence = Math.max(
      0,
      Math.min(
        1,
        scoreSmartExtraction({
          text: mergedText,
          hasAnchorHeading: true,
          hasBoundary: true,
          noiseHits: extracted.noiseHits,
          keywordHits,
          includesExamples
        }) + 0.16
      )
    );

    candidates.push({
      text: mergedText.slice(0, 12000),
      source: doc === document ? "instruction-submit-range" : "iframe-instruction-submit-range",
      meta: createProblemMeta({
        confidence,
        fallbackUsed: false,
        boundaryFound: true,
        noiseHits: extracted.noiseHits,
        includesExamples,
        fromSelection: false,
        extractionSource: doc === document ? "instruction-submit-range" : "iframe-instruction-submit-range"
      })
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.meta.confidence - a.meta.confidence || b.text.length - a.text.length);
  return candidates[0];
};

const canUseBoundaryForRange = (anchorElement, boundaryElement) => {
  if (!anchorElement || !boundaryElement || anchorElement.ownerDocument !== boundaryElement.ownerDocument) {
    return false;
  }

  if (anchorElement.contains(boundaryElement)) {
    return true;
  }

  const position = anchorElement.compareDocumentPosition(boundaryElement);
  return Boolean(position & Node.DOCUMENT_POSITION_FOLLOWING);
};

const extractTextRange = (anchorElement, boundaryElement) => {
  if (!anchorElement?.ownerDocument) {
    return { text: "", boundaryFound: false, noiseHits: 0 };
  }

  const doc = anchorElement.ownerDocument;
  const boundaryFound = canUseBoundaryForRange(anchorElement, boundaryElement);
  const range = doc.createRange();

  try {
    range.setStartBefore(anchorElement);
    if (boundaryFound) {
      range.setEndBefore(boundaryElement);
    } else {
      range.setEndAfter(anchorElement);
    }
  } catch (_error) {
    const fallbackText = normalizeWhitespace(anchorElement.innerText || anchorElement.textContent || "");
    const cleaned = cleanExtractedLines(fallbackText);
    return {
      text: cleaned.text,
      boundaryFound: false,
      noiseHits: cleaned.noiseHits
    };
  }

  const commonRoot = range.commonAncestorContainer;
  const traversalRoot =
    commonRoot.nodeType === Node.ELEMENT_NODE
      ? commonRoot
      : commonRoot.parentElement || doc.body || doc.documentElement;

  if (!traversalRoot) {
    return { text: "", boundaryFound, noiseHits: 0 };
  }

  const walker = doc.createTreeWalker(traversalRoot, NodeFilter.SHOW_TEXT);
  const rawLines = [];
  let currentLine = "";
  let currentBlockKey = "";
  let charCount = 0;

  const flushCurrentLine = () => {
    const normalizedLine = normalizeLineText(currentLine);
    if (normalizedLine) {
      rawLines.push(normalizedLine);
    }
    currentLine = "";
  };

  while (walker.nextNode()) {
    const textNode = walker.currentNode;

    let intersects = false;
    try {
      intersects = range.intersectsNode(textNode);
    } catch (_error) {
      intersects = false;
    }

    if (!intersects) {
      continue;
    }

    const parent = textNode.parentElement;
    if (!parent || !isTextContainerVisible(parent) || shouldSkipProblemTextElement(parent)) {
      continue;
    }

    const normalized = normalizeLineText(textNode.textContent || "");
    if (!normalized) {
      continue;
    }

    const block = parent.closest?.(TEXT_BLOCK_SELECTOR) || parent;
    const blockKeySource =
      block.getAttribute?.("data-testid") ||
      block.getAttribute?.("id") ||
      block.getAttribute?.("aria-label") ||
      "";
    const blockRect = block.getBoundingClientRect?.();
    const blockRectKey = blockRect
      ? `${Math.round(blockRect.top)}:${Math.round(blockRect.left)}:${Math.round(blockRect.width)}:${Math.round(
          blockRect.height
        )}`
      : "";
    const blockKey = `${block.tagName?.toLowerCase() || "node"}:${blockKeySource || blockRectKey}`;

    if (currentLine && blockKey !== currentBlockKey) {
      flushCurrentLine();
    }

    currentLine = appendFragmentToLine(currentLine, normalized);
    currentBlockKey = blockKey;
    charCount += normalized.length + 1;

    if (charCount > 14000) {
      break;
    }
  }

  flushCurrentLine();

  const cleaned = cleanExtractedLines(rawLines.join("\n"));
  return {
    text: cleaned.text,
    boundaryFound,
    noiseHits: cleaned.noiseHits
  };
};

const scoreSmartExtraction = ({
  text,
  hasAnchorHeading,
  hasBoundary,
  noiseHits,
  keywordHits,
  includesExamples
}) => {
  let score = 0;
  const normalizedText = String(text || "");
  const lengthRatio = Math.min(1, normalizedText.length / 2200);

  score += 0.24 + lengthRatio * 0.22;
  if (normalizedText.length < SMART_MIN_CHARS) {
    score -= 0.24;
  }

  score += Math.min(Number(keywordHits) || 0, 8) * 0.055;
  score += hasAnchorHeading ? 0.12 : 0;
  score += hasBoundary ? 0.12 : 0;
  score += includesExamples ? 0.1 : 0;
  score -= Math.min(Number(noiseHits) || 0, 8) * 0.06;

  const lineCount = normalizedText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean).length;
  if (lineCount < 3) {
    score -= 0.1;
  }

  return Math.max(0, Math.min(1, score));
};

const readProblemSmart = () => {
  const docs = collectSameOriginDocuments();
  const allCandidates = [];
  const seenFingerprints = new Set();

  for (const doc of docs) {
    const anchors = findInstructionAnchorsInDoc(doc);
    if (anchors.length === 0) {
      continue;
    }

    const boundaryCandidate = findSubmitBoundaryInDoc(doc);

    for (const anchor of anchors) {
      const extracted = extractTextRange(anchor.element, boundaryCandidate?.element || null);
      if (!extracted.text || extracted.text.length < 40) {
        continue;
      }

      const fingerprint = extracted.text.slice(0, 260).toLowerCase();
      if (seenFingerprints.has(fingerprint)) {
        continue;
      }
      seenFingerprints.add(fingerprint);

      const keywordHits = countKeywordHits(extracted.text);
      const includesExamples = includesExamplesSignal(extracted.text);
      const confidence = scoreSmartExtraction({
        text: extracted.text,
        hasAnchorHeading: anchor.hasAnchorHeading,
        hasBoundary: extracted.boundaryFound,
        noiseHits: extracted.noiseHits,
        keywordHits,
        includesExamples
      });

      allCandidates.push({
        text: extracted.text.slice(0, 12000),
        source: doc === document ? "smart-dom" : "iframe-smart-dom",
        meta: createProblemMeta({
          confidence,
          fallbackUsed: false,
          boundaryFound: extracted.boundaryFound,
          noiseHits: extracted.noiseHits,
          includesExamples,
          fromSelection: false,
          extractionSource: doc === document ? "smart-dom" : "iframe-smart-dom"
        })
      });
    }
  }

  allCandidates.sort((a, b) => b.meta.confidence - a.meta.confidence || b.text.length - a.text.length);
  return allCandidates[0] || null;
};

const isDomEditable = (element) => {
  if (!element) {
    return false;
  }

  if (element instanceof HTMLTextAreaElement) {
    return true;
  }

  if (element instanceof HTMLInputElement) {
    const validTypes = new Set(["text", "search", "url", "email", "tel", "password", "number"]);
    return validTypes.has(element.type);
  }

  return Boolean(element.isContentEditable);
};

const scoreEditableElement = (element) => {
  let score = 0;
  const idClass = `${element.id || ""} ${element.className || ""}`.toLowerCase();

  if (/editor|code|solution|answer|brace|ace|cm|workbench|exercise/.test(idClass)) {
    score += 55;
  }

  if (element === element.ownerDocument.activeElement) {
    score += 75;
  }

  if (element instanceof HTMLTextAreaElement) {
    score += 20;
  }

  const rect = element.getBoundingClientRect();
  score += Math.min((rect.width * rect.height) / 15000, 30);
  return score;
};

const findFocusedDomEditableInDoc = (doc) => {
  const active = doc.activeElement;
  if (!active) {
    return null;
  }

  // Ace/CodeMirror often keep focus on a hidden textarea; route those to editor APIs.
  if (
    active.matches?.(".ace_text-input, textarea.ace_text-input") ||
    active.closest?.(".ace_editor, #brace-editor, [id*='brace-editor']") ||
    active.closest?.(".CodeMirror, .cm-editor")
  ) {
    return null;
  }

  if (isDomEditable(active)) {
    return { kind: "dom", element: active, doc };
  }
  return null;
};

const findCodeMirrorTargetInDoc = (doc) => {
  const activeCm = doc.activeElement?.closest?.(".CodeMirror, .cm-editor");
  if (activeCm?.CodeMirror) {
    return {
      kind: "codemirror",
      element: activeCm,
      instance: activeCm.CodeMirror,
      doc
    };
  }

  const cmElement = doc.querySelector(".CodeMirror");
  if (cmElement?.CodeMirror) {
    return {
      kind: "codemirror",
      element: cmElement,
      instance: cmElement.CodeMirror,
      doc
    };
  }

  return null;
};

const findAceTargetInDoc = (doc) => {
  const activeAce = doc.activeElement?.closest?.(
    ".ace_editor, #brace-editor, [id*='brace-editor'], [class*='ace_editor']"
  );
  const aceElement =
    activeAce ||
    doc.querySelector(".ace_editor, #brace-editor, [id*='brace-editor'], [class*='ace_editor']");
  if (!aceElement) {
    return null;
  }

  const bridgeAvailable = ensureAceBridge(doc);
  const docWindow = doc.defaultView || window;
  const aceInstance =
    aceElement.env?.editor ||
    (docWindow.ace && typeof docWindow.ace.edit === "function"
      ? docWindow.ace.edit(aceElement)
      : window.ace && typeof window.ace.edit === "function"
        ? window.ace.edit(aceElement)
        : null);
  if (!aceInstance) {
    if (!bridgeAvailable) {
      return null;
    }

    return {
      kind: "ace-bridge",
      element: aceElement,
      doc
    };
  }

  return {
    kind: "ace",
    element: aceElement,
    instance: aceInstance,
    doc
  };
};

const findFallbackDomEditableCandidatesInDoc = (doc) => {
  const selectors = [
    "textarea",
    "input[type='text']",
    "input[type='search']",
    "input[type='url']",
    "input[type='email']",
    "input[type='tel']",
    "input[type='password']",
    "#brace-editor textarea",
    ".ace_text-input",
    "[id*='editor'] textarea",
    "[class*='editor'] textarea",
    "[data-testid*='CODE'] textarea",
    "[data-testid*='EDITOR'] textarea",
    "[contenteditable='true']",
    "[contenteditable='']"
  ];

  const found = [];

  for (const selector of selectors) {
    const element = doc.querySelector(selector);
    const allowHidden = selector.includes("ace_text-input") || selector.includes("#brace-editor textarea");
    if (element && (allowHidden || isVisible(element)) && isDomEditable(element)) {
      found.push({
        kind: "dom",
        element,
        doc,
        score: scoreEditableElement(element)
      });
    }
  }

  return found;
};

const resolveEditorTarget = () => {
  const docs = collectSameOriginDocuments();

  for (const doc of docs) {
    const ace = findAceTargetInDoc(doc);
    if (ace && ace.element.contains(doc.activeElement)) {
      return ace;
    }
  }

  for (const doc of docs) {
    const codeMirror = findCodeMirrorTargetInDoc(doc);
    if (codeMirror && codeMirror.element.contains(doc.activeElement)) {
      return codeMirror;
    }
  }

  for (const doc of docs) {
    const focusedEditable = findFocusedDomEditableInDoc(doc);
    if (focusedEditable) {
      return focusedEditable;
    }
  }

  for (const doc of docs) {
    const codeMirror = findCodeMirrorTargetInDoc(doc);
    if (codeMirror) {
      return codeMirror;
    }
  }

  for (const doc of docs) {
    const ace = findAceTargetInDoc(doc);
    if (ace) {
      return ace;
    }
  }

  const candidates = docs.flatMap((doc) => findFallbackDomEditableCandidatesInDoc(doc));
  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
};

const TYPE_SOLUTION_HINT_REGEX = /\btype(?:\s+(?:a|your))?\s+solution\b/i;
const SOLUTION_ENTRY_HINT_REGEX = /\b(solution|answer|editor|code)\b/i;

const getEditorEntryLabel = (element) =>
  normalizeActionText(
    [
      element?.innerText || element?.textContent || "",
      element?.getAttribute?.("aria-label") || "",
      element?.getAttribute?.("placeholder") || "",
      element?.getAttribute?.("title") || "",
      element?.getAttribute?.("data-testid") || "",
      element?.id || "",
      typeof element?.className === "string" ? element.className : ""
    ]
      .filter(Boolean)
      .join(" ")
  );

const scoreSolutionEntryCandidate = (element, label) => {
  if (!element || !isVisible(element)) {
    return Number.NEGATIVE_INFINITY;
  }

  const normalized = String(label || "");
  const dataTestId = normalizeActionText(element.getAttribute?.("data-testid") || "");
  const isEditableTarget =
    isDomEditable(element) || element.getAttribute?.("role") === "textbox" || element.matches?.("[tabindex]");

  const looksRelevant =
    TYPE_SOLUTION_HINT_REGEX.test(normalized) ||
    (SOLUTION_ENTRY_HINT_REGEX.test(normalized) && isEditableTarget) ||
    /solution|answer|editor|code/.test(dataTestId);
  if (!looksRelevant) {
    return Number.NEGATIVE_INFINITY;
  }

  let score = 0;
  if (TYPE_SOLUTION_HINT_REGEX.test(normalized)) {
    score += 240;
  } else if (/\btype\b/.test(normalized) && /\bsolution\b/.test(normalized)) {
    score += 150;
  }

  if (/\b(solution|answer)\b/.test(normalized)) {
    score += 55;
  }
  if (/\b(editor|code|workspace|workbench)\b/.test(normalized)) {
    score += 45;
  }
  if (dataTestId.includes("solution")) {
    score += 120;
  }
  if (dataTestId.includes("editor")) {
    score += 100;
  }
  if (isEditableTarget) {
    score += 95;
  }
  if (!isElementEnabled(element) && !isEditableTarget) {
    score -= 100;
  }

  return score;
};

const findTypeSolutionCandidateInDoc = (doc) => {
  const selectors = [
    "textarea",
    "input[type='text']",
    "input[type='search']",
    "[contenteditable='true']",
    "[contenteditable='']",
    "[role='textbox']",
    "button",
    "[role='button']",
    "[aria-label]",
    "[placeholder]",
    "[data-testid]"
  ];

  const elements = querySelectorAllDeep(doc, selectors.join(", "));
  const seen = new Set();
  let best = null;

  for (const element of elements) {
    if (!element || seen.has(element)) {
      continue;
    }
    seen.add(element);

    const label = getEditorEntryLabel(element);
    const score = scoreSolutionEntryCandidate(element, label);
    if (!Number.isFinite(score)) {
      continue;
    }

    if (!best || score > best.score) {
      best = { element, score, label, doc };
    }
  }

  return best;
};

const resolveTypeSolutionClickTarget = (element) => {
  if (!element) {
    return null;
  }

  if (isDomEditable(element) || element.getAttribute?.("role") === "textbox") {
    return element;
  }

  const nestedEditable = element.querySelector?.(
    "textarea, input[type='text'], input[type='search'], [contenteditable='true'], [contenteditable=''], [role='textbox']"
  );
  if (nestedEditable && isVisible(nestedEditable)) {
    return nestedEditable;
  }

  if (element instanceof HTMLLabelElement) {
    const control =
      element.control ||
      element.querySelector?.(
        "textarea, input[type='text'], input[type='search'], [contenteditable='true'], [contenteditable=''], [role='textbox']"
      );
    if (control) {
      return control;
    }
  }

  return (
    element.closest?.("button, [role='button'], [role='tab'], a, [tabindex], label, div, span") || element
  );
};

const clickTypeSolutionEntryIfPresent = async () => {
  const docs = collectSameOriginDocuments();
  let best = null;

  for (const doc of docs) {
    const candidate = findTypeSolutionCandidateInDoc(doc);
    if (!candidate) {
      continue;
    }

    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  }

  if (!best) {
    return { found: false, clicked: false };
  }

  const target = resolveTypeSolutionClickTarget(best.element);
  if (!target) {
    return { found: true, clicked: false };
  }

  let clicked = clickActionElement(target);
  if (!clicked && isDomEditable(target)) {
    try {
      target.focus?.({ preventScroll: true });
      clicked = true;
    } catch (_error) {
      clicked = false;
    }
  }

  if (clicked) {
    await sleep(180);
  }

  return { found: true, clicked };
};

const clickLikelyEditorSurfaceIfPresent = async () => {
  const docs = collectSameOriginDocuments();
  const selectors = [
    "#brace-editor",
    ".ace_editor",
    "[id*='brace-editor']",
    "[class*='ace_editor']",
    "[data-testid*='EDITOR']",
    "[data-testid*='CODE']",
    "[class*='editor']",
    "[class*='code']",
    "[role='textbox']"
  ];

  for (const doc of docs) {
    for (const selector of selectors) {
      const elements = querySelectorAllDeep(doc, selector);
      for (const element of elements) {
        if (!element || !isVisible(element)) {
          continue;
        }

        if (clickActionElement(element)) {
          await sleep(140);
          return { found: true, clicked: true };
        }

        try {
          element.focus?.({ preventScroll: true });
          await sleep(80);
          return { found: true, clicked: true };
        } catch (_error) {
          // Continue trying other targets.
        }
      }
    }
  }

  return { found: false, clicked: false };
};

const ensureEditorTargetReady = async ({ timeoutMs = 2400 } = {}) => {
  let target = resolveEditorTarget();
  if (target) {
    return { target, activated: false };
  }

  const activation = await clickTypeSolutionEntryIfPresent();
  if (!activation.clicked) {
    await clickLikelyEditorSurfaceIfPresent();
  }
  const deadline = nowMs() + Math.max(500, timeoutMs);

  while (nowMs() < deadline) {
    target = resolveEditorTarget();
    if (target) {
      return { target, activated: activation.clicked };
    }
    await sleep(160);
  }

  return { target: null, activated: activation.clicked };
};

const focusEditor = (target) => {
  if (!target) {
    return;
  }

  if (target.kind === "codemirror") {
    target.instance.focus();
    return;
  }

  if (target.kind === "ace") {
    target.instance.focus();
    return;
  }

  if (target.kind === "ace-bridge") {
    void callAceBridge(target.doc, "focus");
    const hiddenInput = target.element.querySelector(".ace_text-input");
    hiddenInput?.focus?.();
    return;
  }

  target.element.focus();
};

const getEditorSnapshot = (target) => {
  try {
    if (target.kind === "codemirror") {
      const cursor = target.instance.getCursor();
      return `len:${target.instance.getValue().length};line:${cursor?.line ?? -1};ch:${cursor?.ch ?? -1}`;
    }

    if (target.kind === "ace") {
      const cursor = target.instance.getCursorPosition?.();
      return `len:${target.instance.getValue().length};row:${cursor?.row ?? -1};col:${cursor?.column ?? -1}`;
    }

    if (target.kind === "ace-bridge") {
      return null;
    }

    if (target.element instanceof HTMLTextAreaElement || target.element instanceof HTMLInputElement) {
      return target.element.value;
    }

    if (target.element.isContentEditable) {
      return target.element.innerText;
    }
  } catch (_error) {
    return null;
  }

  return null;
};

const getTargetDocument = (target) => target?.doc || target?.element?.ownerDocument || document;

const getTargetWindow = (target) => getTargetDocument(target).defaultView || window;

const getEventTarget = (target) => {
  if (target.kind === "dom") {
    return target.element;
  }

  if (target.kind === "ace" || target.kind === "ace-bridge") {
    const hiddenInput = target.element.querySelector(".ace_text-input");
    if (hiddenInput) {
      return hiddenInput;
    }
  }

  const targetDoc = getTargetDocument(target);
  return targetDoc.activeElement || target.element;
};

const createInputEvent = (target, type, options) => {
  const targetWindow = getTargetWindow(target);
  const InputEventCtor = targetWindow.InputEvent;

  if (typeof InputEventCtor === "function") {
    return new InputEventCtor(type, options);
  }

  return new Event(type, { bubbles: options.bubbles, cancelable: options.cancelable });
};

const insertWithExecCommand = (target, text, lineBreak = false) => {
  const targetDoc = getTargetDocument(target);

  try {
    if (lineBreak) {
      if (targetDoc.execCommand("insertLineBreak", false, null)) {
        return true;
      }
    }

    return targetDoc.execCommand("insertText", false, text);
  } catch (_error) {
    return false;
  }
};

const dispatchInputEvents = (target, text, lineBreak = false) => {
  const eventTarget = getEventTarget(target);
  if (!eventTarget || typeof eventTarget.dispatchEvent !== "function") {
    return false;
  }

  const inputType = lineBreak || text === "\n" ? "insertLineBreak" : "insertText";
  const data = inputType === "insertLineBreak" ? null : text;

  try {
    const beforeInput = createInputEvent(target, "beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType,
      data
    });

    const input = createInputEvent(target, "input", {
      bubbles: true,
      cancelable: false,
      inputType,
      data
    });

    eventTarget.dispatchEvent(beforeInput);
    eventTarget.dispatchEvent(input);
    return true;
  } catch (_error) {
    return false;
  }
};

const dispatchKeyboardEnter = (target) => {
  const eventTarget = getEventTarget(target);
  if (!eventTarget || typeof eventTarget.dispatchEvent !== "function") {
    return false;
  }

  const targetWindow = getTargetWindow(target);
  const KeyboardEventCtor = targetWindow.KeyboardEvent;
  if (typeof KeyboardEventCtor !== "function") {
    return false;
  }

  try {
    for (const eventType of ["keydown", "keypress", "keyup"]) {
      eventTarget.dispatchEvent(
        new KeyboardEventCtor(eventType, {
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true
        })
      );
    }
    return true;
  } catch (_error) {
    return false;
  }
};

const dispatchKeyboardKey = (target, options) => {
  const eventTarget = getEventTarget(target);
  if (!eventTarget || typeof eventTarget.dispatchEvent !== "function") {
    return false;
  }

  const targetWindow = getTargetWindow(target);
  const KeyboardEventCtor = targetWindow.KeyboardEvent;
  if (typeof KeyboardEventCtor !== "function") {
    return false;
  }

  const {
    key,
    code,
    keyCode,
    which,
    ctrlKey = false,
    metaKey = false,
    shiftKey = false,
    altKey = false,
    includeKeyPress = true
  } = options || {};

  if (!key || !code || !Number.isFinite(keyCode)) {
    return false;
  }

  try {
    eventTarget.dispatchEvent(
      new KeyboardEventCtor("keydown", {
        key,
        code,
        keyCode,
        which: Number.isFinite(which) ? which : keyCode,
        bubbles: true,
        cancelable: true,
        ctrlKey,
        metaKey,
        shiftKey,
        altKey
      })
    );

    if (includeKeyPress) {
      eventTarget.dispatchEvent(
        new KeyboardEventCtor("keypress", {
          key,
          code,
          keyCode,
          which: Number.isFinite(which) ? which : keyCode,
          bubbles: true,
          cancelable: true,
          ctrlKey,
          metaKey,
          shiftKey,
          altKey
        })
      );
    }

    eventTarget.dispatchEvent(
      new KeyboardEventCtor("keyup", {
        key,
        code,
        keyCode,
        which: Number.isFinite(which) ? which : keyCode,
        bubbles: true,
        cancelable: true,
        ctrlKey,
        metaKey,
        shiftKey,
        altKey
      })
    );

    return true;
  } catch (_error) {
    return false;
  }
};

const dispatchSelectAllShortcut = (target) => {
  const ctrlA = dispatchKeyboardKey(target, {
    key: "a",
    code: "KeyA",
    keyCode: 65,
    which: 65,
    ctrlKey: true,
    metaKey: false
  });

  const metaA = dispatchKeyboardKey(target, {
    key: "a",
    code: "KeyA",
    keyCode: 65,
    which: 65,
    ctrlKey: false,
    metaKey: true
  });

  return ctrlA || metaA;
};

const dispatchDeleteShortcut = (target) => {
  const deleteKey = dispatchKeyboardKey(target, {
    key: "Delete",
    code: "Delete",
    keyCode: 46,
    which: 46,
    includeKeyPress: false
  });

  const backspaceKey = dispatchKeyboardKey(target, {
    key: "Backspace",
    code: "Backspace",
    keyCode: 8,
    which: 8,
    includeKeyPress: false
  });

  return deleteKey || backspaceKey;
};

const insertWithEditorApi = (target, text) => {
  try {
    if (target.kind === "codemirror") {
      target.instance.replaceSelection(text);
      return true;
    }

    if (target.kind === "ace") {
      if (target.instance.getReadOnly?.()) {
        return false;
      }

      target.instance.focus();
      target.instance.insert(text);
      return true;
    }
  } catch (_error) {
    return false;
  }

  return false;
};

const clearWithEditorApi = (target) => {
  try {
    if (target.kind === "codemirror") {
      target.instance.setValue("");
      target.instance.focus();
      return true;
    }

    if (target.kind === "ace") {
      if (target.instance.getReadOnly?.()) {
        return false;
      }

      if (typeof target.instance.setValue === "function") {
        target.instance.setValue("", -1);
      } else if (target.instance.session?.setValue) {
        target.instance.session.setValue("");
      }
      target.instance.clearSelection?.();
      target.instance.focus?.();
      return true;
    }
  } catch (_error) {
    return false;
  }

  return false;
};

const insertWithAceBridge = async (target, text) => {
  if (target.kind !== "ace-bridge") {
    return false;
  }

  const result = await callAceBridge(target.doc, "insert", { text });
  return Boolean(result?.ok);
};

const clearWithAceBridge = async (target) => {
  if (target.kind !== "ace-bridge") {
    return false;
  }

  const result = await callAceBridge(target.doc, "clear");
  return Boolean(result?.ok);
};

const insertWithDomDirect = (target, text) => {
  if (target.kind !== "dom") {
    return false;
  }

  const { element } = target;
  const targetDoc = getTargetDocument(target);
  const targetWindow = getTargetWindow(target);
  const InputEventCtor = targetWindow.InputEvent;

  try {
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      const start = element.selectionStart ?? element.value.length;
      const end = element.selectionEnd ?? start;

      element.focus();
      element.setRangeText(text, start, end, "end");

      if (typeof InputEventCtor === "function") {
        element.dispatchEvent(
          new InputEventCtor("input", {
            bubbles: true,
            cancelable: false,
            inputType: text === "\n" ? "insertLineBreak" : "insertText",
            data: text === "\n" ? null : text
          })
        );
      } else {
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return true;
    }

    if (element.isContentEditable) {
      element.focus();
      const selection = targetDoc.defaultView?.getSelection?.();

      if (!selection) {
        return false;
      }

      let range;
      if (selection.rangeCount > 0) {
        range = selection.getRangeAt(0);
      } else {
        range = targetDoc.createRange();
        range.selectNodeContents(element);
        range.collapse(false);
      }

      range.deleteContents();

      if (text === "\n") {
        const br = targetDoc.createElement("br");
        range.insertNode(br);
        range.setStartAfter(br);
      } else {
        const node = targetDoc.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
      }

      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);

      if (typeof InputEventCtor === "function") {
        element.dispatchEvent(
          new InputEventCtor("input", {
            bubbles: true,
            cancelable: false,
            inputType: text === "\n" ? "insertLineBreak" : "insertText",
            data: text === "\n" ? null : text
          })
        );
      } else {
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return true;
    }
  } catch (_error) {
    return false;
  }

  return false;
};

const clearWithDomDirect = (target) => {
  if (target.kind !== "dom") {
    return false;
  }

  const { element } = target;
  const targetWindow = getTargetWindow(target);
  const InputEventCtor = targetWindow.InputEvent;

  try {
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      if (element.readOnly || element.disabled) {
        return false;
      }

      if (!element.value) {
        return true;
      }

      element.focus();
      element.select?.();
      element.setRangeText("", 0, element.value.length, "start");

      if (typeof InputEventCtor === "function") {
        element.dispatchEvent(
          new InputEventCtor("input", {
            bubbles: true,
            cancelable: false,
            inputType: "deleteContentBackward",
            data: null
          })
        );
      } else {
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }

      return element.value.length === 0;
    }

    if (element.isContentEditable) {
      const textBefore = normalizeWhitespace(element.innerText || element.textContent || "");
      if (!textBefore) {
        return true;
      }

      element.focus();
      element.textContent = "";

      if (typeof InputEventCtor === "function") {
        element.dispatchEvent(
          new InputEventCtor("input", {
            bubbles: true,
            cancelable: false,
            inputType: "deleteContentBackward",
            data: null
          })
        );
      } else {
        element.dispatchEvent(new Event("input", { bubbles: true }));
      }

      return normalizeWhitespace(element.innerText || element.textContent || "").length === 0;
    }
  } catch (_error) {
    return false;
  }

  return false;
};

const clearWithKeyboardDelete = async (target) => {
  focusEditor(target);
  await sleep(0);
  const selected = dispatchSelectAllShortcut(target);
  const deleted = dispatchDeleteShortcut(target);
  return selected || deleted;
};

const clearWithExecCommandDelete = (target) => {
  const targetDoc = getTargetDocument(target);
  try {
    const didSelect = targetDoc.execCommand("selectAll", false, null);
    const didDelete =
      targetDoc.execCommand("delete", false, null) || targetDoc.execCommand("forwardDelete", false, null);
    return didSelect || didDelete;
  } catch (_error) {
    return false;
  }
};

const getEditorTextLength = async (target) => {
  try {
    if (target.kind === "codemirror") {
      return target.instance.getValue().length;
    }

    if (target.kind === "ace") {
      return target.instance.getValue().length;
    }

    if (target.kind === "ace-bridge") {
      const state = await callAceBridge(target.doc, "state");
      if (state?.ok && Number.isFinite(Number(state.length))) {
        return Number(state.length);
      }
      return null;
    }

    if (target.kind === "dom") {
      if (target.element instanceof HTMLTextAreaElement || target.element instanceof HTMLInputElement) {
        return target.element.value.length;
      }
      if (target.element.isContentEditable) {
        return normalizeWhitespace(target.element.innerText || target.element.textContent || "").length;
      }
    }
  } catch (_error) {
    return null;
  }

  return null;
};

const isEditorEmpty = async (target) => {
  const length = await getEditorTextLength(target);
  return Number.isFinite(length) ? length === 0 : false;
};

const clearEditorBeforeTyping = async (target) => {
  if (!target) {
    return false;
  }

  if (await isEditorEmpty(target)) {
    return true;
  }

  focusEditor(target);
  await sleep(0);

  const methods =
    target.kind === "ace-bridge"
      ? [
          () => clearWithAceBridge(target),
          () => clearWithEditorApi(target),
          () => clearWithDomDirect(target),
          () => clearWithExecCommandDelete(target),
          () => clearWithKeyboardDelete(target)
        ]
      : [
          () => clearWithEditorApi(target),
          () => clearWithDomDirect(target),
          () => clearWithExecCommandDelete(target),
          () => clearWithKeyboardDelete(target),
          () => clearWithAceBridge(target)
        ];

  for (const method of methods) {
    const attempted = await method();
    if (!attempted) {
      continue;
    }

    await sleep(20);
    if (await isEditorEmpty(target)) {
      return true;
    }
  }

  return await isEditorEmpty(target);
};

const primeEditorForOverwrite = async (target) => {
  if (!target) {
    return false;
  }

  try {
    if (target.kind === "ace") {
      target.instance.focus?.();
      target.instance.selectAll?.();
      return true;
    }

    if (target.kind === "codemirror") {
      target.instance.focus?.();
      if (typeof target.instance.execCommand === "function") {
        target.instance.execCommand("selectAll");
        return true;
      }
    }
  } catch (_error) {
    // Fall through to generic select-all shortcut.
  }

  focusEditor(target);
  await sleep(0);
  return dispatchSelectAllShortcut(target);
};

const insertLineBreakWithFallback = async (target) => {
  const methods =
    target.kind === "ace-bridge"
      ? [
          () => insertWithAceBridge(target, "\n"),
          () => insertWithExecCommand(target, "\n", true),
          () => dispatchInputEvents(target, "\n", true),
          () => dispatchKeyboardEnter(target),
          () => insertWithDomDirect(target, "\n")
        ]
      : [
          () => insertWithEditorApi(target, "\n"),
          () => insertWithExecCommand(target, "\n", true),
          () => dispatchInputEvents(target, "\n", true),
          () => dispatchKeyboardEnter(target),
          () => insertWithDomDirect(target, "\n")
        ];

  for (const method of methods) {
    if (await method()) {
      return true;
    }
  }

  return false;
};

const insertCharacterWithFallback = async (target, char, verifyInsertion) => {
  let methods;

  if (char === "\n") {
    methods = [() => insertLineBreakWithFallback(target)];
  } else if (target.kind === "ace-bridge") {
    methods = [
      () => insertWithAceBridge(target, char),
      () => insertWithExecCommand(target, char),
      () => dispatchInputEvents(target, char),
      () => insertWithDomDirect(target, char)
    ];
  } else if (target.kind === "ace" || target.kind === "codemirror") {
    methods = [
      () => insertWithEditorApi(target, char),
      () => insertWithExecCommand(target, char),
      () => dispatchInputEvents(target, char),
      () => insertWithDomDirect(target, char)
    ];
  } else {
    methods = [
      () => insertWithExecCommand(target, char),
      () => dispatchInputEvents(target, char),
      () => insertWithEditorApi(target, char),
      () => insertWithDomDirect(target, char)
    ];
  }

  for (const method of methods) {
    const before = verifyInsertion ? getEditorSnapshot(target) : null;
    const attempted = await method();
    if (!attempted) {
      continue;
    }

    if (!verifyInsertion) {
      return true;
    }

    await sleep(0);
    const after = getEditorSnapshot(target);

    if (before === null || after === null || before !== after) {
      return true;
    }
  }

  return false;
};

const getEffectiveWpm = (wpm) => {
  if (wpm <= 80) {
    return wpm;
  }

  if (wpm <= 100) {
    const boost = 1 + (wpm - 80) * 0.009;
    return wpm * boost;
  }

  const boost = 1.18 + (wpm - 100) * 0.011;
  return wpm * boost;
};

const getBaseDelay = (wpm) => (60 / (getEffectiveWpm(wpm) * 5)) * 1000;

const getCharacterDelay = (baseDelay, char, wpm) => {
  let jitterScale = 0.8;
  if (wpm >= 100) {
    jitterScale = 0.35;
  } else if (wpm >= 80) {
    jitterScale = 0.5;
  }

  let delay = baseDelay + (Math.random() - 0.5) * baseDelay * jitterScale;

  if (char === "\n") {
    delay *= wpm >= 100 ? 1.18 : wpm >= 80 ? 1.3 : 1.5;
  } else if (char === "." || char === ";") {
    delay *= wpm >= 100 ? 1.05 : 1.2;
  }

  return Math.max(5, delay);
};

const normalizeWpm = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 60;
  }
  return Math.min(120, Math.max(30, Math.round(numeric)));
};

const getTypingTextForTarget = (code, target) => {
  const normalizedCode = String(code || "").replace(/\r\n?/g, "\n");

  if (target.kind === "dom") {
    return normalizedCode.replace(/\t/g, "    ");
  }

  return normalizedCode;
};

const typeSolutionIntoEditor = async (code, requestedWpm) => {
  if (typingState.isTyping) {
    return { ok: false, error: "Typing is already in progress.", errorCode: "ALREADY_TYPING" };
  }

  let editorTarget = resolveEditorTarget();
  if (!editorTarget) {
    const prepared = await ensureEditorTargetReady({ timeoutMs: 4800 });
    editorTarget = prepared.target;
  }

  if (!editorTarget) {
    return {
      ok: false,
      error: "No code editor found. Click into the editor and try again.",
      errorCode: "NO_EDITOR"
    };
  }

  const wpm = normalizeWpm(requestedWpm);
  const textToType = getTypingTextForTarget(code, editorTarget);
  const baseDelay = getBaseDelay(wpm);

  if (editorTarget.kind === "ace" && editorTarget.instance.getReadOnly?.()) {
    return {
      ok: false,
      error: "CodeLab editor is currently read-only. Click into an editable answer area and try again.",
      errorCode: "READ_ONLY"
    };
  }

  if (editorTarget.kind === "ace-bridge") {
    const readOnlyCheck = await callAceBridge(editorTarget.doc, "isReadOnly");
    if (readOnlyCheck?.ok && readOnlyCheck.readOnly) {
      return {
        ok: false,
        error: "CodeLab editor is currently read-only. Click into an editable answer area and try again.",
        errorCode: "READ_ONLY"
      };
    }
  }

  typingState.isTyping = true;
  typingState.stopRequested = false;

  let typedCount = 0;

  try {
    focusEditor(editorTarget);

    let cleared = await clearEditorBeforeTyping(editorTarget);
    if (!cleared) {
      const prepared = await ensureEditorTargetReady({ timeoutMs: 2200 });
      if (prepared.target) {
        editorTarget = prepared.target;
        focusEditor(editorTarget);
        cleared = await clearEditorBeforeTyping(editorTarget);
      }
    }

    let overwritePrimed = false;
    if (!cleared) {
      overwritePrimed = await primeEditorForOverwrite(editorTarget);
    }

    let firstCharacter = true;
    let lastFocusAtMs = nowMs();

    for (const char of textToType) {
      if (typingState.stopRequested) {
        return { ok: true, stopped: true, typedCount };
      }

      const characterStartMs = nowMs();

      // Refocus periodically instead of every character to avoid heavy editor overhead.
      if (
        typedCount === 0 ||
        char === "\n" ||
        characterStartMs - lastFocusAtMs > 900 ||
        typedCount % 28 === 0
      ) {
        focusEditor(editorTarget);
        lastFocusAtMs = characterStartMs;
      }

      let inserted = await insertCharacterWithFallback(editorTarget, char, firstCharacter);

      if (!inserted) {
        // Refresh target once in case focus moved to the real editor input in another frame.
        const refreshedTarget = resolveEditorTarget();
        if (refreshedTarget) {
          editorTarget = refreshedTarget;
          focusEditor(editorTarget);
          lastFocusAtMs = nowMs();
          inserted = await insertCharacterWithFallback(editorTarget, char, firstCharacter);
        }
      }

      if (!inserted && firstCharacter && !cleared && !overwritePrimed) {
        overwritePrimed = await primeEditorForOverwrite(editorTarget);
        if (overwritePrimed) {
          inserted = await insertCharacterWithFallback(editorTarget, char, firstCharacter);
        }
      }

      if (!inserted && firstCharacter) {
        const prepared = await ensureEditorTargetReady({ timeoutMs: 2600 });
        if (prepared.target) {
          editorTarget = prepared.target;
          focusEditor(editorTarget);
          if (!cleared && !overwritePrimed) {
            overwritePrimed = await primeEditorForOverwrite(editorTarget);
          }
          lastFocusAtMs = nowMs();
          inserted = await insertCharacterWithFallback(editorTarget, char, firstCharacter);
        }
      }

      if (!inserted) {
        if (firstCharacter) {
          return {
            ok: false,
            error:
              "Typing failed on the first character. Click inside the editor and retry, or verify the editor is writable.",
            errorCode: "FIRST_CHAR_FAIL"
          };
        }

        return {
          ok: false,
          error: `Typing failed after ${typedCount} characters.`,
          errorCode: "MID_TYPING_FAIL"
        };
      }

      firstCharacter = false;
      typedCount += 1;

      const targetDelay = getCharacterDelay(baseDelay, char, wpm);
      const elapsed = nowMs() - characterStartMs;
      const remaining = targetDelay - elapsed;

      if (remaining > 0) {
        await sleepWithStop(remaining);
      }
    }

    return {
      ok: true,
      stopped: false,
      typedCount
    };
  } finally {
    typingState.isTyping = false;
    typingState.stopRequested = false;
  }
};

const handleReadProblem = async () => {
  // SPA content can render asynchronously; retry briefly before failing.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const instructionToSubmitResult = readProblemInstructionToSubmit();
    if (
      instructionToSubmitResult?.text &&
      instructionToSubmitResult.meta?.confidence >= INSTRUCTION_TO_SUBMIT_CONFIDENCE_THRESHOLD
    ) {
      return {
        ok: true,
        source: instructionToSubmitResult.source || "instruction-submit-range",
        problemText: instructionToSubmitResult.text,
        meta: instructionToSubmitResult.meta
      };
    }

    const smartResult = readProblemSmart();
    if (
      smartResult?.text &&
      smartResult.meta?.confidence >= SMART_CONFIDENCE_THRESHOLD &&
      smartResult.text.length >= SMART_MIN_CHARS
    ) {
      return {
        ok: true,
        source: "smart-dom",
        problemText: smartResult.text,
        meta: smartResult.meta
      };
    }

    const domResult = readProblemFromDom();
    if (domResult?.text) {
      const fallbackConfidence = Number.isFinite(Number(smartResult?.meta?.confidence))
        ? Math.max(0.22, Math.min(0.61, Number(smartResult.meta.confidence) - 0.05))
        : 0.45;

      return {
        ok: true,
        source: "dom-fallback",
        problemText: domResult.text,
        meta: createProblemMeta({
          confidence: fallbackConfidence,
          fallbackUsed: true,
          boundaryFound: Boolean(smartResult?.meta?.boundaryFound),
          noiseHits: countNoiseLines(domResult.text),
          includesExamples: includesExamplesSignal(domResult.text),
          fromSelection: false,
          extractionSource: "dom-fallback"
        })
      };
    }

    await sleep(220);
  }

  const emergencyDomResult = readProblemFromDomEmergency();
  if (emergencyDomResult?.text) {
    return {
      ok: true,
      source: emergencyDomResult.source || "dom-emergency",
      problemText: emergencyDomResult.text,
      meta: emergencyDomResult.meta
    };
  }

  return {
    ok: false,
    error: "Could not auto-detect problem instructions on this page. Refresh and try RST again."
  };
};

const ACTION_SELECTORS = [
  "button",
  "input[type='submit']",
  "input[type='button']",
  "a[role='button']",
  "[role='button']",
  "[data-testid]"
];

const SUBMIT_KEYWORDS = [
  "submit",
  "save",
  "run",
  "check",
  "evaluate",
  "grade",
  "verify"
];

const NEXT_KEYWORDS = [
  "next",
  "continue",
  "proceed",
  "go next",
  "next exercise",
  "next question"
];

const FUSE_ACTION_THRESHOLD = 0.34;
const FUSE_ACTION_QUERIES = {
  submit: ["submit", "save", "run", "check", "evaluate", "grade", "verify"],
  next: ["next", "continue", "proceed", "next exercise", "next question"]
};

const normalizeActionText = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const getElementActionLabel = (element) => {
  if (!element) {
    return "";
  }

  const ariaLabel = element.getAttribute?.("aria-label") || "";
  const title = element.getAttribute?.("title") || "";
  const dataTestId = element.getAttribute?.("data-testid") || "";
  const idValue = element.id || "";
  const className = typeof element.className === "string" ? element.className : "";

  let textContent = "";
  if (element instanceof HTMLInputElement) {
    textContent = element.value || "";
  } else {
    textContent = element.innerText || element.textContent || "";
  }

  return normalizeActionText(
    [textContent, ariaLabel, title, dataTestId, idValue, className].filter(Boolean).join(" ")
  );
};

const isElementEnabled = (element) => {
  if (!element) {
    return false;
  }

  if ("disabled" in element && element.disabled) {
    return false;
  }

  if (element.getAttribute?.("aria-disabled") === "true") {
    return false;
  }

  const ownerWindow = element.ownerDocument?.defaultView || window;
  const style = ownerWindow.getComputedStyle(element);
  return style.pointerEvents !== "none";
};

const isLikelyActionElement = (element) => {
  if (!element) {
    return false;
  }

  const tagName = element.tagName?.toLowerCase();
  if (tagName === "button") {
    return true;
  }

  if (tagName === "input") {
    const inputType = element.type?.toLowerCase?.() || "";
    return inputType === "submit" || inputType === "button";
  }

  if (tagName === "a" && element.getAttribute("role") === "button") {
    return true;
  }

  if (element.getAttribute("role") === "button") {
    return true;
  }

  // Keep data-testid fallbacks for framework components rendered as div/span.
  const dataTestId = normalizeActionText(element.getAttribute?.("data-testid"));
  return dataTestId.includes("submit") || dataTestId.includes("next") || dataTestId.includes("save");
};

const scoreActionCandidate = (element, actionType, label) => {
  const text = normalizeActionText(label);
  let score = 0;
  let matchedIntent = false;

  if (!text) {
    return {
      score: Number.NEGATIVE_INFINITY,
      matchedIntent: false
    };
  }

  if (!isVisible(element)) {
    score -= 60;
  } else {
    score += 20;
  }

  if (!isElementEnabled(element)) {
    score -= 80;
  } else {
    score += 14;
  }

  const testId = normalizeActionText(element.getAttribute?.("data-testid"));

  if (actionType === "submit") {
    if (element instanceof HTMLInputElement && element.type?.toLowerCase?.() === "submit") {
      score += 55;
      matchedIntent = true;
    }

    if (testId.includes("submit")) {
      score += 150;
      matchedIntent = true;
    }
    if (testId.includes("save")) {
      score += 95;
      matchedIntent = true;
    }
    if (testId.includes("exercise-editor-save")) {
      score += 170;
      matchedIntent = true;
    }

    for (const keyword of SUBMIT_KEYWORDS) {
      if (text.includes(keyword)) {
        score += 26;
        matchedIntent = true;
      }
    }

    if (text.includes("next")) {
      score -= 50;
    }
  } else {
    if (testId.includes("tc_lab_workbench_next")) {
      score += 260;
      matchedIntent = true;
    }
    if (testId.includes("next")) {
      score += 140;
      matchedIntent = true;
    }
    if (testId.includes("continue")) {
      score += 110;
      matchedIntent = true;
    }

    for (const keyword of NEXT_KEYWORDS) {
      if (text.includes(keyword)) {
        score += 30;
        matchedIntent = true;
      }
    }

    if (/\bnext\b/.test(text)) {
      score += 34;
      matchedIntent = true;
    }
    if (/\bcontinue\b/.test(text)) {
      score += 28;
      matchedIntent = true;
    }

    if (text.includes("submit") || text.includes("save")) {
      score -= 45;
    }
  }

  if (element === element.ownerDocument?.activeElement) {
    score += 12;
  }

  if (!matchedIntent) {
    return {
      score,
      matchedIntent: false
    };
  }

  return {
    score,
    matchedIntent: true
  };
};

const getBestActionCandidateInDoc = (actionType, doc) => {
  if (!doc) {
    return null;
  }

  const candidates = [];
  const seen = new Set();

  const elements = querySelectorAllDeep(doc, ACTION_SELECTORS.join(", "));
  for (const element of elements) {
    if (!isLikelyActionElement(element) || seen.has(element)) {
      continue;
    }

    seen.add(element);
    const label = getElementActionLabel(element);
    if (!label) {
      continue;
    }

    const deterministic = scoreActionCandidate(element, actionType, label);
    candidates.push({
      element,
      label,
      doc,
      deterministicScore: deterministic.score,
      deterministicMatched: deterministic.matchedIntent,
      score: Number.NEGATIVE_INFINITY
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  const fuseIndexItems = candidates.map((candidate, index) => ({
    index,
    label: candidate.label
  }));

  const fuse = new Fuse(fuseIndexItems, {
    keys: ["label"],
    threshold: FUSE_ACTION_THRESHOLD,
    ignoreLocation: true,
    includeScore: true
  });

  const bestFuseScoreByIndex = new Map();
  const queries = FUSE_ACTION_QUERIES[actionType] || [];

  for (const query of queries) {
    const results = fuse.search(query, { limit: fuseIndexItems.length });
    for (const result of results) {
      const candidateIndex = Number(result.item?.index);
      if (!Number.isFinite(candidateIndex)) {
        continue;
      }

      const score = Number.isFinite(result.score) ? result.score : 1;
      const previous = bestFuseScoreByIndex.get(candidateIndex);
      if (!Number.isFinite(previous) || score < previous) {
        bestFuseScoreByIndex.set(candidateIndex, score);
      }
    }
  }

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    const fuseScore = bestFuseScoreByIndex.get(index);
    const fuseIntentMatched = Number.isFinite(fuseScore) && fuseScore <= FUSE_ACTION_THRESHOLD;
    const fuseBonus = fuseIntentMatched ? Math.round((1 - fuseScore) * 90) : 0;

    if (!candidate.deterministicMatched && !fuseIntentMatched) {
      continue;
    }

    const deterministicComponent = Number.isFinite(candidate.deterministicScore)
      ? candidate.deterministicScore
      : 0;
    candidate.score = deterministicComponent + fuseBonus;
  }

  const validCandidates = candidates.filter((candidate) => Number.isFinite(candidate.score) && candidate.score > 0);
  if (validCandidates.length === 0) {
    return null;
  }

  validCandidates.sort((a, b) => b.score - a.score);
  return validCandidates[0];
};

const getBestActionCandidate = (actionType) => {
  const docs = collectSameOriginDocuments();
  const candidates = [];

  for (const doc of docs) {
    const candidate = getBestActionCandidateInDoc(actionType, doc);
    if (candidate) {
      candidates.push(candidate);
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
};

const findSubmitBoundaryInDoc = (doc) => {
  const submitCandidate = getBestActionCandidateInDoc("submit", doc);
  if (submitCandidate) {
    return submitCandidate;
  }

  return getBestActionCandidateInDoc("next", doc);
};

const clickActionElement = (element) => {
  if (!element) {
    return false;
  }

  try {
    element.scrollIntoView({ block: "center", inline: "center", behavior: "auto" });
  } catch (_error) {
    // Ignore scroll failures.
  }

  try {
    element.focus?.({ preventScroll: true });
  } catch (_error) {
    try {
      element.focus?.();
    } catch (_innerError) {
      // Ignore focus failures.
    }
  }

  try {
    element.click();
    return true;
  } catch (_error) {
    return false;
  }
};

const waitForBestActionCandidate = async (actionType, timeoutMs = 9000, pollMs = 250) => {
  const deadline = nowMs() + Math.max(300, timeoutMs);

  while (nowMs() < deadline) {
    const candidate = getBestActionCandidate(actionType);
    if (candidate) {
      return candidate;
    }
    await sleep(pollMs);
  }

  return null;
};

const createCodedError = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};


const runTypeSolutionWithRetry = async (code, requestedWpm) => {
  let lastFailure = null;

  try {
    return await pRetry(
      async () => {
        const result = await typeSolutionIntoEditor(code, requestedWpm);
        if (result.ok) {
          return result;
        }

        lastFailure = result;
        if (typingState.stopRequested) {
          throw new AbortError("Typing was stopped.");
        }

        if (result.errorCode === "NO_EDITOR" || result.errorCode === "FIRST_CHAR_FAIL") {
          throw new Error(result.error || "Retryable typing startup failure.");
        }

        throw new AbortError(result.error || "Typing failed.");
      },
      {
        retries: 2,
        factor: 1.8,
        minTimeout: 120,
        maxTimeout: 700,
        randomize: true
      }
    );
  } catch (error) {
    if (lastFailure) {
      return lastFailure;
    }

    return {
      ok: false,
      error: error instanceof Error ? error.message : "Typing failed.",
      errorCode: "TYPING_FAILED"
    };
  }
};

const clickSubmitWithRetry = async () => {
  let clickedCandidate = null;

  await pRetry(
    async () => {
      const currentCandidate = getBestActionCandidate("submit");
      if (!currentCandidate) {
        throw createCodedError("SUBMIT_NOT_FOUND", "Could not find submit button on this page.");
      }

      if (!clickActionElement(currentCandidate.element)) {
        throw createCodedError("SUBMIT_CLICK_FAILED", "Found a submit button but could not click it.");
      }

      clickedCandidate = currentCandidate;
    },
    {
      retries: 1,
      factor: 1.8,
      minTimeout: 150,
      maxTimeout: 500,
      randomize: true
    }
  );

  await sleep(420);
  return {
    submitted: true,
    submitCandidate: clickedCandidate
  };
};

const tryClickNextWithRetry = async ({ timeoutMs = 2500, retries = 2 } = {}) => {
  try {
    const nextCandidate = await pRetry(
      async () => {
        const candidate = await waitForBestActionCandidate("next", timeoutMs, 250);
        if (!candidate) {
          throw createCodedError("NEXT_NOT_FOUND", "Could not find next button.");
        }

        if (!clickActionElement(candidate.element)) {
          throw createCodedError("NEXT_CLICK_FAILED", "Found Next button but could not click it.");
        }

        return candidate;
      },
      {
        retries,
        factor: 1.8,
        minTimeout: 150,
        maxTimeout: 500,
        randomize: true
      }
    );

    return {
      ok: true,
      reason: "clicked",
      nextCandidate
    };
  } catch (error) {
    if (error?.code === "NEXT_NOT_FOUND") {
      return {
        ok: false,
        reason: "not_found"
      };
    }

    throw error;
  }
};

const handleEnsureWorkArea = async () => {
  if (typingState.isTyping) {
    return {
      ok: false,
      ready: false,
      topicClicked: false,
      rowClicked: false,
      nextClicked: false,
      error: "Typing is still in progress. Wait for typing to finish first."
    };
  }

  let topicClicked = false;
  let rowClicked = false;
  let nextClicked = false;

  const initialReady = await ensureEditorTargetReady({ timeoutMs: 1200 });
  if (initialReady.target) {
    return {
      ok: true,
      ready: true,
      topicClicked,
      rowClicked,
      nextClicked,
      message: "Work area editor already ready."
    };
  }

  let nextAttempt;
  try {
    nextAttempt = await tryClickNextWithRetry({ timeoutMs: 2600, retries: 1 });
  } catch (error) {
    return {
      ok: false,
      ready: false,
      topicClicked,
      rowClicked,
      nextClicked,
      error: error instanceof Error ? error.message : "Could not click Next while preparing work area."
    };
  }

  if (nextAttempt.ok) {
    nextClicked = true;
    await sleep(260);
    const afterNext = await ensureEditorTargetReady({ timeoutMs: 3400 });
    if (afterNext.target) {
      return {
        ok: true,
        ready: true,
        topicClicked,
        rowClicked,
        nextClicked,
        message: "Clicked Next and opened work area."
      };
    }
  }

  const finalReady = await ensureEditorTargetReady({ timeoutMs: 900 });
  if (finalReady.target) {
    return {
      ok: true,
      ready: true,
      topicClicked,
      rowClicked,
      nextClicked,
      message: "Work area editor became ready."
    };
  }

  return {
    ok: false,
    ready: false,
    topicClicked,
    rowClicked,
    nextClicked,
    error: "Could not reach work area editor. Tried Next."
  };
};

const handleSubmitAndNext = async () => {
  if (typingState.isTyping) {
    return {
      ok: false,
      submitted: false,
      nextClicked: false,
      topicClicked: false,
      navigationMode: "none",
      error: "Typing is still in progress. Wait for typing to finish first."
    };
  }

  try {
    await clickSubmitWithRetry();
  } catch (error) {
    return {
      ok: false,
      submitted: false,
      nextClicked: false,
      topicClicked: false,
      navigationMode: "none",
      error: error instanceof Error ? error.message : "Submit failed."
    };
  }

  try {
    const nextAttempt = await tryClickNextWithRetry();
    if (nextAttempt.ok) {
      return {
        ok: true,
        submitted: true,
        nextClicked: true,
        topicClicked: false,
        navigationMode: "next_button",
        hasMoreTopics: true,
        message: "Submitted and moved to the next exercise."
      };
    }

    return {
      ok: true,
      submitted: true,
      nextClicked: false,
      topicClicked: false,
      navigationMode: "none",
      hasMoreTopics: false,
      message: "Submitted. Could not find a Next button."
    };
  } catch (error) {
    return {
      ok: false,
      submitted: true,
      nextClicked: false,
      topicClicked: false,
      navigationMode: "none",
      error: error instanceof Error ? error.message : "Submit + Next failed."
    };
  }
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    const parsedMessage = ContentMessageSchema.safeParse(message);
    if (!parsedMessage.success) {
      sendResponse({ ok: false, error: "Invalid message payload." });
      return;
    }

    const incomingMessage = parsedMessage.data;

    if (incomingMessage.type === "readProblem") {
      const result = await handleReadProblem();
      sendResponse(result);
      return;
    }

    if (incomingMessage.type === "stopTyping") {
      typingState.stopRequested = true;
      sendResponse({ ok: true, stopped: true });
      return;
    }

    if (incomingMessage.type === "typeSolution") {
      const code = String(incomingMessage.code || "");
      if (!code.trim()) {
        sendResponse({ ok: false, error: "No code provided for typing." });
        return;
      }

      const result = await runTypeSolutionWithRetry(code, incomingMessage.wpm);
      sendResponse(result);
      return;
    }

    if (incomingMessage.type === "ensureWorkArea") {
      const result = await handleEnsureWorkArea();
      sendResponse(result);
      return;
    }

    if (incomingMessage.type === "submitAndNext") {
      const result = await handleSubmitAndNext();
      sendResponse(result);
      return;
    }

    sendResponse({ ok: false, error: "Unsupported message type." });
  })().catch((error) => {
    sendResponse({ ok: false, error: error instanceof Error ? error.message : "Unexpected error." });
  });

  return true;
});

}
