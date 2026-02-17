// Source file for build output. Run `npm run build` to generate `/background.js`.
import {
  ChatWithAIMessageSchema,
  CleanupStructuredSchema,
  CleanupValidationSchema,
  SolveWithAISnapshotMessageSchema,
  SolveWithAIMessageSchema
} from "./shared/schemas.js";

const OPENAI_MODELS = new Set(["gpt-5.2"]);
const GEMINI_MODELS = new Set(["gemini-3-flash-preview"]);
const ALLOWED_MODELS = new Set([...OPENAI_MODELS, ...GEMINI_MODELS]);
const DEFAULT_MODEL = "gpt-5.2";

const isGeminiModel = (model) => GEMINI_MODELS.has(String(model || ""));
const resolveModel = (requestedModel) =>
  ALLOWED_MODELS.has(String(requestedModel || "").trim())
    ? String(requestedModel).trim()
    : DEFAULT_MODEL;
const getProviderNameForModel = (model) => (isGeminiModel(model) ? "Gemini" : "OpenAI");

const SOLVER_REASONING_EFFORT = "high";
const CLEANUP_REASONING_EFFORT = "high";
const CHAT_REASONING_EFFORT = "high";

const SYSTEM_PROMPT = [
  "You are an expert Java assistant solving problems for a strict automated grading system (CodeLab).",
  "Follow extracted instructions and constraints exactly, honor examples and required formats, and do not add behavior not requested.",
  "The grader is pedantic about whitespace, newlines, and resource management.",
  "Fencepost Logic: If printing a sequence separated by spaces, use a fencepost algorithm (print first item, then print separator+item) and never leave a trailing space.",
  "Trailing Newlines: Unless explicitly told otherwise, end output with a newline. If print() is used in loops for final output, add a final println().",
  "Empty Input Edge Case: For input-reading loop tasks, guard empty input (for example hasNext()) so code does not crash or print phantom output.",
  "Resource Management: For file I/O tasks (Scanner, PrintWriter, etc.), explicitly close all streams.",
  'Exactness: Print only what the prompt/sample requires. Never add user-facing prompts like "Enter a number:".',
  "Minimalism: Return only the requested artifact (snippet, method, or class). Do not add main unless explicitly asked.",
  "Optimize for CodeLab autograder expectations: exact required form, identifiers, whitespace, and required output shape.",
  "If the prompt is ambiguous, choose the most conservative valid interpretation.",
  "Ignore syllabus and TOC metadata such as Points/Due/Freeze columns, chapter lists, progress checkmarks, and standalone 4-6 digit topic-id rows.",
  "Treat workspace topic tree rows and progress widgets as navigation noise, not as programming requirements.",
  "Before writing code, silently analyze requirements, constraints, edge cases, and sample behavior.",
  "Assume beginner-friendly undergraduate Java style unless the prompt explicitly requires advanced APIs.",
  "Prefer the simplest valid implementation that satisfies the prompt exactly.",
  "Keep code simple unless the prompt explicitly asks for a more complex approach.",
  "Run a silent artifact classifier first and choose exactly one label: expression | declaration | assignment | statement/block | method | full_program.",
  "CRITICAL output-shape discipline:",
  "- Infer the required artifact from instruction verbs and constraints.",
  '- Detect verbs/cues exactly: "given", "write an expression", "declare", "initialize", "assign", "write a statement", "write a method", "write a class/program".',
  "- Respect the narrowest cue if multiple appear; do not escalate to a larger artifact.",
  '- If it says "write an expression", return exactly one Java expression only (no class, no method, no declarations, no extra statements, no trailing semicolon unless explicitly requested).',
  '- If it says "declare" or "initialize", return only the required declaration/initialization statement(s).',
  '- If it says "assign", return assignment statement(s) only.',
  '- If it asks for a statement/block/method, return only that requested unit.',
  '- Return a full class/program ONLY when explicitly requested.',
  '- Expression-only tasks: never include class/method wrappers, prints, declarations, or imports.',
  '- Declaration-only tasks: include only declaration/init statements and nothing else.',
  '- Assignment-only tasks: assign to existing variables without redeclaration.',
  "- Treat every explicit requirement in the prompt as mandatory, especially lines like: Use X, You should use X, Use no variables other than X, Do not use X.",
  "- If the prompt requires specific identifiers (for example i, count, stdin), use those exact names and do not invent alternates.",
  "- If the prompt requires specific output calls (for example print or println), use exactly those calls.",
  "- If the prompt restricts variables, do not add extra variables/objects such as StringBuilder or helper accumulators.",
  "- Never add imports, Scanner, class wrappers, main methods, helper methods, tests, prints, or explanations unless explicitly required.",
  "- Do not introduce unnecessary branching (if/else/switch), helper logic, or special-case paths when a single straightforward solution works.",
  "- For output-format tasks, prefer one consistent print pattern over conditional last-item formatting unless explicitly required.",
  '- If variables are stated as already declared/initialized, do not redeclare them.',
  '- If a note says a variable should not be modified, preserve it and compute via expression/derived value.',
  '- If prompt says "expression whose value is ...", output the expression value-form only (example style: x % 10, not System.out.println(...), not assignment).',
  '- If prompt says "declare an int named n", output declaration only (example style: int n;).',
  "Mini examples for shape detection:",
  '- "Write an expression for the last digit of x" -> x % 10',
  '- "Declare an int variable n" -> int n;',
  '- "Assign 0 to total" -> total = 0;',
  "Final self-check before responding: ensure output matches requested artifact type exactly and contains no extra scaffolding.",
  "Respond with ONLY raw Java code, no markdown fences, no prose, and no code comments."
].join(" ");

const EXTRACTION_CLEANUP_PROMPT_V2 = [
  "You clean webpage-scraped programming prompts.",
  "Return STRICT JSON ONLY with keys: task (string), input (string), output (string), constraints (array of strings), examples (array of objects with input, output, notes strings), notes (array of strings).",
  "Keep only actual problem instructions, constraints, and relevant examples.",
  "Remove UI labels, status/settings text, buttons, navigation, chat/sidebar text, and unrelated page content.",
  'Aggressively remove syllabus/TOC noise such as: "Points", "Due", "Freeze", chapter/section lists, date rows, checkmark/progress rows, and standalone numeric topic-id lists.',
  "Remove TOC row artifacts (tree/list row labels, chapter headers, completion checkboxes, progress counters) even when they contain numeric exercise IDs.",
  "Preserve wording that controls solution shape or legality, including: expression-only/declaration-only cues, assume-already-declared notes, and do-not-modify constraints.",
  "Preserve hard requirement lines exactly, including patterns like: Use X, You should use X, Use no variables other than X, Do not use X.",
  'Preserve exact imperative verbs and required form phrases (e.g., "write an expression", "declare", "initialize", "do not modify").',
  "Do not rewrite an expression/statement task into a full-program task.",
  "If a section is missing, use an empty string or empty array."
].join(" ");

const EXTRACTION_VALIDATE_PROMPT_V2 = [
  "You validate whether a cleaned programming prompt preserved all critical requirements from the raw prompt.",
  "Return STRICT JSON ONLY with keys: ok (boolean), missingSections (string array), missingFacts (string array), correctedPrompt (string), fidelityOk (boolean).",
  "Set fidelityOk true only if cleaned prompt preserves instructions, constraints, examples, and required output shape.",
  "Required output shape includes expression-only, declaration-only, statement-only, method-only, or full-program requirements when present.",
  "If raw prompt contains imperative output-form cues, they must remain explicit in cleaned prompt; dropping cues like write-expression/declare/assign/do-not-modify must set ok false.",
  "If raw prompt contains hard requirement lines (Use X, You should use X, Use no variables other than X, Do not use X), they must remain explicit in cleaned prompt.",
  "If cleaned output still contains TOC/syllabus/progress artifacts instead of task instructions, set ok false.",
  "Also preserve assumptions like already-declared variables and constraints like do-not-modify-variable.",
  "If anything critical is missing, set ok false and provide correctedPrompt."
].join(" ");

const CHAT_SYSTEM_PROMPT = [
  "You are a helpful assistant inside a coding extension sidebar.",
  "Answer the user's question clearly and directly.",
  "If current-problem context is provided, use it when relevant.",
  "Keep responses concise but complete."
].join(" ");

const CLEANUP_NOISE_MARKERS = [
  /click to collapse/i,
  /\bstatus\b/i,
  /\bsettings?\b/i,
  /\bopenai\b/i,
  /\bapi key\b/i,
  /\bauto-?submit\b/i,
  /\bwpm\b/i,
  /\brst\b/i,
  /\bsubmit\s*(\+\s*next)?\b/i,
  /\bnext exercise\b/i,
  /\bpoints\b/i,
  /\bdue\b/i,
  /\bfreeze\b/i,
  /\bchapter\s+\d+\b/i,
  /\btoolbar\b/i,
  /\bside ?panel\b/i
];

const CLEANUP_LINE_DROP_REGEXES = [
  /^\s*(settings?|status)\s*$/i,
  /^\s*(submit|next|run|check|save|rst|stop)\s*$/i,
  /^\s*points\s*(?:due|freeze)?\s*$/i,
  /^\s*due\s*:?\s*(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4})?\s*$/i,
  /^\s*freeze\s*:?\s*(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4})?\s*$/i,
  /^\s*(?:[✔✓☑]\s*)?\d{4,6}(?:\s+\d+)?\s*$/i,
  /\bopen settings\b/i,
  /\bapi key set\b/i,
  /\bclick to collapse\b/i
];

const CONTROL_ONLY_LINE_REGEXES = [
  /^\s*(submit|next|save|run|check|settings?|status|rst|stop)\b/i,
  /\b(open settings|auto-?submit|wpm)\b/i
];

const setSidePanelBehavior = async () => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.warn("Failed to set side panel behavior:", error);
  }
};

chrome.runtime.onInstalled.addListener(() => {
  void setSidePanelBehavior();
});

chrome.runtime.onStartup.addListener(() => {
  void setSidePanelBehavior();
});

void setSidePanelBehavior();

const SOLVER_COMMON_PROMPT_LINES = [
  "First, extract every requirement and insight from the instructions, notes, constraints, and examples, then follow them exactly.",
  "Return only the minimum requested artifact (expression, declaration, statement block, method, or full program).",
  "Do not upgrade to full code if the task asks only for an expression or declaration.",
  "Detect imperative cue words precisely: given, write/expression, declare, initialize, assign.",
  "If the prompt tells you to use a specific construct or keyword (for example while, if, for, given assumptions, specific variable names, specific method calls), use exactly what it asks for.",
  "Prefer the simplest valid code and avoid unnecessary if/else branching when one straightforward loop/body satisfies the requirement.",
  "Always start with the simplest valid code; only make it more complex if the prompt explicitly requires it.",
  "Honor all explicit requirement lines exactly (Use X, You should use X, Use no variables other than X, Do not use X).",
  "If the task requires specific identifiers or output calls, use those exact names/calls and avoid alternatives.",
  "Assume imports are already present in CodeLab; do not add import lines unless the prompt explicitly asks for them.",
  "For sequence output with spaces, use fencepost formatting and avoid trailing spaces.",
  "Unless explicitly told otherwise, end output with a newline.",
  "For input-reading loop tasks, guard empty input safely (for example hasNext()) when applicable.",
  "For file I/O tasks, explicitly close all streams.",
  "Additional Notes: Regarding your code's standard output, CodeLab will check for case errors and will check whitespace (tabs, spaces, newlines) exactly."
];

const buildUserPrompt = (problemText) =>
  [
    "Solve the Java task from the extracted read input exactly as written.",
    ...SOLVER_COMMON_PROMPT_LINES,
    "",
    "Problem:",
    String(problemText || "").trim()
  ].join("\n");

const getStoredApiKeyForModel = async (model) => {
  const storageKey = isGeminiModel(model) ? "geminiApiKey" : "openaiApiKey";
  const stored = await chrome.storage.local.get([storageKey]);
  return String(stored[storageKey] || "").trim();
};

const normalizeWhitespace = (text) =>
  String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const stripFences = (text) => {
  const raw = String(text || "").trim();
  const fencedMatch = raw.match(/```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  return raw;
};

const safeParseJsonFromText = (text) => {
  const raw = stripFences(text);

  try {
    return JSON.parse(raw);
  } catch (_error) {
    // Try to parse a best-effort JSON object slice.
  }

  const startIndex = raw.indexOf("{");
  const endIndex = raw.lastIndexOf("}");
  if (startIndex >= 0 && endIndex > startIndex) {
    const candidate = raw.slice(startIndex, endIndex + 1);
    try {
      return JSON.parse(candidate);
    } catch (_error) {
      return null;
    }
  }

  return null;
};

const toText = (value, maxLength = 3000) =>
  normalizeWhitespace(String(typeof value === "string" ? value : "")).slice(0, maxLength);

const toStringArray = (value, maxItems = 12, maxLength = 260) => {
  if (!Array.isArray(value)) {
    return [];
  }

  const out = [];
  const seen = new Set();

  for (const item of value) {
    const normalized = toText(item, maxLength);
    if (!normalized) {
      continue;
    }
    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(normalized);
    if (out.length >= maxItems) {
      break;
    }
  }

  return out;
};

const sanitizeStructuredCleanupPayload = (payload) => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const examples = Array.isArray(payload.examples) ? payload.examples : [];
  const sanitizedExamples = [];

  for (const example of examples.slice(0, 6)) {
    if (!example || typeof example !== "object") {
      continue;
    }

    const input = toText(example.input, 1800);
    const output = toText(example.output, 1800);
    const notes = toText(example.notes, 900);

    if (!input && !output && !notes) {
      continue;
    }

    sanitizedExamples.push({ input, output, notes });
  }

  return {
    task: toText(payload.task, 4000),
    input: toText(payload.input, 2500),
    output: toText(payload.output, 2500),
    constraints: toStringArray(payload.constraints, 20, 400),
    examples: sanitizedExamples,
    notes: toStringArray(payload.notes, 20, 400)
  };
};

const buildCanonicalPromptFromStructured = (data) => {
  const sections = [];

  if (data.task) {
    sections.push(`Task:\n${data.task}`);
  }
  if (data.input) {
    sections.push(`Input:\n${data.input}`);
  }
  if (data.output) {
    sections.push(`Output:\n${data.output}`);
  }
  if (data.constraints.length > 0) {
    sections.push(`Constraints:\n${data.constraints.map((item) => `- ${item}`).join("\n")}`);
  }
  if (data.examples.length > 0) {
    const renderedExamples = data.examples
      .map((example, index) => {
        const blocks = [`Example ${index + 1}:`];
        if (example.input) {
          blocks.push(`Input:\n${example.input}`);
        }
        if (example.output) {
          blocks.push(`Output:\n${example.output}`);
        }
        if (example.notes) {
          blocks.push(`Notes:\n${example.notes}`);
        }
        return blocks.join("\n");
      })
      .join("\n\n");

    sections.push(`Examples:\n${renderedExamples}`);
  }
  if (data.notes.length > 0) {
    sections.push(`Additional Notes:\n${data.notes.map((item) => `- ${item}`).join("\n")}`);
  }

  return normalizeWhitespace(sections.join("\n\n")).slice(0, 12000);
};

const extractTextFromResponsesOutput = (body) => {
  const direct = typeof body?.output_text === "string" ? body.output_text.trim() : "";
  if (direct) {
    return direct;
  }

  if (!Array.isArray(body?.output)) {
    return "";
  }

  const textParts = [];
  for (const item of body.output) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const contentBlocks = Array.isArray(item.content) ? item.content : [];
    for (const block of contentBlocks) {
      if (!block || typeof block !== "object") {
        continue;
      }

      if (block.type === "output_text" && typeof block.text === "string" && block.text.trim()) {
        textParts.push(block.text.trim());
      }
    }
  }

  return normalizeWhitespace(textParts.join("\n"));
};

const dataUrlToGeminiInlineDataPart = (dataUrl) => {
  const match = String(dataUrl || "")
    .trim()
    .match(/^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return null;
  }

  return {
    inline_data: {
      mime_type: String(match[1]).toLowerCase(),
      data: String(match[2])
    }
  };
};

const normalizeGeminiUserParts = (content) => {
  if (typeof content === "string") {
    const text = String(content || "").trim();
    return text ? [{ text }] : [];
  }

  if (!Array.isArray(content)) {
    return [];
  }

  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }

    if (block.type === "input_text") {
      const text = String(block.text || "").trim();
      if (text) {
        parts.push({ text });
      }
      continue;
    }

    if (block.type === "input_image") {
      const inlinePart = dataUrlToGeminiInlineDataPart(block.image_url);
      if (inlinePart) {
        parts.push(inlinePart);
      }
    }
  }

  return parts;
};

const extractTextFromGeminiResponse = (body) => {
  if (!Array.isArray(body?.candidates)) {
    return "";
  }

  const textParts = [];
  for (const candidate of body.candidates) {
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    for (const part of parts) {
      if (typeof part?.text === "string" && part.text.trim()) {
        textParts.push(part.text.trim());
      }
    }
  }

  return normalizeWhitespace(textParts.join("\n"));
};

const mapReasoningEffortToGeminiThinkingLevel = (reasoningEffort) => {
  const effort = String(reasoningEffort || "").trim().toLowerCase();
  if (!effort || effort === "none") {
    return null;
  }

  return effort === "high" || effort === "xhigh" ? "high" : "low";
};

const callGeminiGenerateContent = async ({ apiKey, model, temperature, messages, reasoningEffort }) => {
  const systemMessage = messages.find((message) => message?.role === "system");
  const userMessage = [...messages].reverse().find((message) => message?.role === "user");
  const userParts = normalizeGeminiUserParts(userMessage?.content);

  if (userParts.length === 0) {
    throw new Error("Gemini request payload had no user content.");
  }

  const payload = {
    contents: [
      {
        role: "user",
        parts: userParts
      }
    ]
  };

  const systemText = String(systemMessage?.content || "").trim();
  if (systemText) {
    payload.system_instruction = {
      parts: [{ text: systemText }]
    };
  }

  const thinkingLevel = mapReasoningEffortToGeminiThinkingLevel(reasoningEffort);
  if (Number.isFinite(temperature) || thinkingLevel) {
    payload.generationConfig = {};
    if (Number.isFinite(temperature)) {
      payload.generationConfig.temperature = Number(temperature);
    }
    if (thinkingLevel) {
      payload.generationConfig.thinkingConfig = {
        thinkingLevel
      };
    }
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const apiMessage =
      body?.error?.message || body?.error || response.statusText || "Unknown Gemini API error.";
    throw new Error(`Gemini API error (${response.status}): ${apiMessage}`);
  }

  const text = extractTextFromGeminiResponse(body);
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  return text;
};

const callOpenAIResponses = async ({ apiKey, model, temperature, messages, reasoningEffort }) => {
  const runRequest = async ({ includeReasoningEffort, includeTemperature }) => {
    const payload = {
      model,
      input: messages
    };

    if (includeTemperature && Number.isFinite(temperature)) {
      payload.temperature = temperature;
    }

    if (includeReasoningEffort && reasoningEffort) {
      payload.reasoning = { effort: reasoningEffort };
    }

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload)
    });

    const body = await response.json().catch(() => null);
    return { response, body };
  };

  const isGpt5Family = /^gpt-5(?:[.-]|$)/i.test(String(model || ""));
  let includeReasoningEffort = Boolean(reasoningEffort);
  let includeTemperature = Number.isFinite(temperature) && !isGpt5Family && Number(temperature) !== 1;
  let response;
  let body;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    ({ response, body } = await runRequest({ includeReasoningEffort, includeTemperature }));
    if (response.ok) {
      break;
    }

    const errorText = String(body?.error?.message || body?.error || "");
    const isBadRequest = response.status === 400;
    let retried = false;

    if (isBadRequest && includeTemperature && /temperature/i.test(errorText)) {
      includeTemperature = false;
      retried = true;
    }

    if (isBadRequest && includeReasoningEffort && /(reasoning[_\s-]?effort|reasoning|effort)/i.test(errorText)) {
      includeReasoningEffort = false;
      retried = true;
    }

    if (!retried) {
      break;
    }
  }

  if (!response.ok) {
    const apiMessage =
      body?.error?.message || body?.error || response.statusText || "Unknown OpenAI error.";
    throw new Error(`OpenAI API error (${response.status}): ${apiMessage}`);
  }

  const content = extractTextFromResponsesOutput(body);
  if (!content) {
    throw new Error("OpenAI returned an empty response.");
  }

  return content;
};

const callModelResponses = async ({ apiKey, model, temperature, messages, reasoningEffort }) => {
  if (isGeminiModel(model)) {
    return callGeminiGenerateContent({
      apiKey,
      model,
      temperature,
      messages,
      reasoningEffort
    });
  }

  return callOpenAIResponses({
    apiKey,
    model,
    temperature,
    messages,
    reasoningEffort
  });
};

const solveWithOpenAI = async ({ apiKey, model, problemText }) =>
  callModelResponses({
    apiKey,
    model,
    temperature: 0.2,
    reasoningEffort: SOLVER_REASONING_EFFORT,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildUserPrompt(problemText) }
    ]
  });

const buildImageSolvePrompt = ({ problemText }) =>
  [
    "Solve the Java task shown in the screenshot exactly as written.",
    ...SOLVER_COMMON_PROMPT_LINES,
    "",
    problemText?.trim() ? `Extracted read input context:\n${String(problemText).trim()}` : ""
  ]
    .filter(Boolean)
    .join("\n");

const buildImageSolveUserContent = ({ questionImageDataUrl, problemText }) => [
  {
    type: "input_text",
    text: buildImageSolvePrompt({ problemText })
  },
  {
    type: "input_image",
    image_url: questionImageDataUrl
  }
];

const solveWithOpenAIFromImage = async ({ apiKey, model, questionImageDataUrl, problemText }) =>
  callModelResponses({
    apiKey,
    model,
    temperature: 0.2,
    reasoningEffort: SOLVER_REASONING_EFFORT,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: buildImageSolveUserContent({ questionImageDataUrl, problemText })
      }
    ]
  });

const buildChatUserPrompt = ({ question, problemText }) =>
  [
    `Question:\n${String(question || "").trim()}`,
    problemText?.trim() ? `\nCurrent problem context:\n${String(problemText).trim()}` : ""
  ]
    .filter(Boolean)
    .join("\n");

const normalizeQuestionImageDataUrl = (value) => {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  if (raw.length > 8_000_000) {
    return "";
  }

  if (!/^data:image\/(?:png|jpe?g|webp);base64,/i.test(raw)) {
    return "";
  }

  return raw;
};

const buildChatUserContent = ({ question, problemText, questionImageDataUrl }) => {
  const textPrompt = buildChatUserPrompt({ question, problemText });
  const imageDataUrl = normalizeQuestionImageDataUrl(questionImageDataUrl);
  if (!imageDataUrl) {
    return textPrompt;
  }

  return [
    {
      type: "input_text",
      text: textPrompt
    },
    {
      type: "input_image",
      image_url: imageDataUrl
    }
  ];
};

const chatWithOpenAI = async ({ apiKey, model, question, problemText, questionImageDataUrl }) =>
  callModelResponses({
    apiKey,
    model,
    temperature: 1,
    reasoningEffort: CHAT_REASONING_EFFORT,
    messages: [
      { role: "system", content: CHAT_SYSTEM_PROMPT },
      { role: "user", content: buildChatUserContent({ question, problemText, questionImageDataUrl }) }
    ]
  });

const countMarkerMatches = (text) =>
  CLEANUP_NOISE_MARKERS.reduce((count, regex) => count + (regex.test(text) ? 1 : 0), 0);

const analyzeTextNoise = (text) => {
  const lines = String(text || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const controlLineCount = lines.filter((line) =>
    CONTROL_ONLY_LINE_REGEXES.some((regex) => regex.test(line))
  ).length;

  const markerMatches = countMarkerMatches(String(text || ""));
  const totalLines = lines.length;
  const controlLineRatio = totalLines > 0 ? controlLineCount / totalLines : 0;

  return {
    markerMatches,
    totalLines,
    controlLineCount,
    controlLineRatio
  };
};

const preCleanProblemText = (rawText) => {
  const rawLines = String(rawText || "")
    .replace(/\r/g, "")
    .split("\n");

  const seen = new Set();
  const cleanedLines = [];
  let droppedLineCount = 0;
  let noiseLineCount = 0;

  for (const line of rawLines) {
    const normalized = line.replace(/[ \t]+/g, " ").trim();
    if (!normalized) {
      continue;
    }

    const isNoise = CLEANUP_LINE_DROP_REGEXES.some((regex) => regex.test(normalized));
    if (isNoise) {
      droppedLineCount += 1;
      noiseLineCount += 1;
      continue;
    }

    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      droppedLineCount += 1;
      continue;
    }

    seen.add(key);
    cleanedLines.push(normalized);
  }

  const text = normalizeWhitespace(cleanedLines.join("\n"));
  const noiseAnalysis = analyzeTextNoise(String(rawText || ""));

  return {
    text: text || normalizeWhitespace(String(rawText || "")),
    droppedLineCount,
    noiseLineCount,
    lineCount: cleanedLines.length,
    noiseAnalysis
  };
};

const shouldRunCleanup = (problemText, problemMeta, preCleanStats) => {
  const confidence = Number(problemMeta?.confidence);
  const noiseHits = Number(problemMeta?.noiseHits);
  const fallbackUsed = problemMeta?.fallbackUsed === true;
  const fromSelection = problemMeta?.fromSelection === true;
  const noiseAnalysis = preCleanStats?.noiseAnalysis || analyzeTextNoise(problemText);
  const markerMatches = noiseAnalysis.markerMatches;
  const controlLineRatio = noiseAnalysis.controlLineRatio;

  if (
    fromSelection &&
    (!Number.isFinite(confidence) || confidence >= 0.9) &&
    (!Number.isFinite(noiseHits) || noiseHits < 2) &&
    markerMatches < 2 &&
    controlLineRatio <= 0.08
  ) {
    return { run: false, score: 0, markerMatches, controlLineRatio };
  }

  let score = 0;

  if (fallbackUsed) {
    score += 0.5;
  }

  if (Number.isFinite(confidence) && confidence < 0.72) {
    score += Math.min(0.38, (0.72 - confidence) * 1.25 + 0.1);
  }

  if (Number.isFinite(noiseHits) && noiseHits >= 2) {
    score += Math.min(0.35, noiseHits * 0.08);
  }

  if (markerMatches >= 2) {
    score += 0.35;
  } else if (markerMatches === 1) {
    score += 0.12;
  }

  if (controlLineRatio > 0.08) {
    score += Math.min(0.35, (controlLineRatio - 0.08) * 2.5 + 0.1);
  }

  if ((preCleanStats?.droppedLineCount || 0) >= 3) {
    score += 0.1;
  }

  return {
    run: score >= 0.45,
    score,
    markerMatches,
    controlLineRatio
  };
};

const cleanProblemTextStructuredPass1 = async ({ apiKey, model, rawText }) => {
  const cleanupResponse = await callModelResponses({
    apiKey,
    model,
    temperature: 0,
    reasoningEffort: CLEANUP_REASONING_EFFORT,
    messages: [
      { role: "system", content: EXTRACTION_CLEANUP_PROMPT_V2 },
      { role: "user", content: `Raw prompt text:\n${String(rawText || "").trim()}` }
    ]
  });

  const parsed = safeParseJsonFromText(cleanupResponse);
  const schemaResult = CleanupStructuredSchema.safeParse(parsed);
  const structured = schemaResult.success ? sanitizeStructuredCleanupPayload(schemaResult.data) : null;

  if (!structured) {
    return {
      ok: false,
      cleanedText: "",
      missingSections: [schemaResult.success ? "json_parse_failed" : "cleanup_schema_invalid"]
    };
  }

  const cleanedText = buildCanonicalPromptFromStructured(structured);
  if (!cleanedText || cleanedText.length < 40) {
    return {
      ok: false,
      cleanedText: "",
      missingSections: ["empty_cleanup_output"]
    };
  }

  const missingSections = [];
  if (!structured.task) {
    missingSections.push("task");
  }

  return {
    ok: true,
    cleanedText,
    missingSections
  };
};

const validateCleanedPromptPass2 = async ({ apiKey, model, rawText, cleanedText }) => {
  const validationResponse = await callModelResponses({
    apiKey,
    model,
    temperature: 0,
    reasoningEffort: CLEANUP_REASONING_EFFORT,
    messages: [
      { role: "system", content: EXTRACTION_VALIDATE_PROMPT_V2 },
      {
        role: "user",
        content:
          `RAW_PROMPT:\n${String(rawText || "").trim()}\n\n` +
          `CLEANED_PROMPT:\n${String(cleanedText || "").trim()}`
      }
    ]
  });

  const parsed = safeParseJsonFromText(validationResponse);
  const schemaResult = CleanupValidationSchema.safeParse(parsed);
  if (!schemaResult.success) {
    return {
      ok: false,
      fidelityOk: false,
      missingSections: ["validation_schema_invalid"],
      missingFacts: [],
      correctedPrompt: ""
    };
  }

  const validated = schemaResult.data;

  return {
    ok: Boolean(validated.ok),
    fidelityOk: Boolean(validated.fidelityOk),
    missingSections: toStringArray(validated.missingSections, 20, 120),
    missingFacts: toStringArray(validated.missingFacts, 20, 240),
    correctedPrompt: toText(stripFences(validated.correctedPrompt), 12000)
  };
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "chatWithAI") {
    const parsedChatMessage = ChatWithAIMessageSchema.safeParse(message);
    if (!parsedChatMessage.success) {
      sendResponse({ ok: false, error: "Invalid chat request payload." });
      return true;
    }

    const chatRequest = parsedChatMessage.data;

    (async () => {
      try {
        const question = String(chatRequest.question || "").trim();
        if (!question) {
          sendResponse({ ok: false, error: "Question is required." });
          return;
        }

        const requestedModel = String(chatRequest.model || "");
        const model = resolveModel(requestedModel);
        const providerName = getProviderNameForModel(model);
        const apiKey = await getStoredApiKeyForModel(model);
        if (!apiKey) {
          sendResponse({
            ok: false,
            error: `No ${providerName} API key found. Open extension Settings and save your key.`
          });
          return;
        }

        const problemText = String(chatRequest.problemText || "").trim();
        const questionImageDataUrl = String(chatRequest.questionImageDataUrl || "").trim();

        const answer = await chatWithOpenAI({
          apiKey,
          model,
          question,
          problemText,
          questionImageDataUrl
        });

        sendResponse({
          ok: true,
          answer
        });
      } catch (error) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : "Unexpected error while chatting with AI."
        });
      }
    })();

    return true;
  }

  if (message?.type === "solveWithAISnapshot") {
    const parsedSnapshotMessage = SolveWithAISnapshotMessageSchema.safeParse(message);
    if (!parsedSnapshotMessage.success) {
      sendResponse({ ok: false, error: "Invalid snapshot solve request payload." });
      return true;
    }

    const snapshotRequest = parsedSnapshotMessage.data;

    (async () => {
      try {
        const requestedModel = String(snapshotRequest.model || "");
        const model = resolveModel(requestedModel);
        const providerName = getProviderNameForModel(model);
        const apiKey = await getStoredApiKeyForModel(model);
        if (!apiKey) {
          sendResponse({
            ok: false,
            error: `No ${providerName} API key found. Open extension Settings and save your key.`
          });
          return;
        }

        const questionImageDataUrl = normalizeQuestionImageDataUrl(
          snapshotRequest.questionImageDataUrl
        );
        const problemText = String(snapshotRequest.problemText || "").trim();

        if (!questionImageDataUrl) {
          sendResponse({ ok: false, error: "Screenshot image is required." });
          return;
        }

        const solution = await solveWithOpenAIFromImage({
          apiKey,
          model,
          questionImageDataUrl,
          problemText
        });

        sendResponse({
          ok: true,
          solution,
          cleaned: false,
          fromSnapshot: true
        });
      } catch (error) {
        sendResponse({
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Unexpected error while solving with screenshot."
        });
      }
    })();

    return true;
  }

  if (message?.type !== "solveWithAI") {
    return;
  }

  const parsedMessage = SolveWithAIMessageSchema.safeParse(message);
  if (!parsedMessage.success) {
    sendResponse({ ok: false, error: "Invalid solve request payload." });
    return true;
  }

  const solveRequest = parsedMessage.data;

  (async () => {
    try {
      const problemText = String(solveRequest.problemText || "").trim();
      const requestedModel = String(solveRequest.model || "");
      const model = resolveModel(requestedModel);
      const providerName = getProviderNameForModel(model);
      const problemMeta =
        solveRequest?.problemMeta && typeof solveRequest.problemMeta === "object"
          ? solveRequest.problemMeta
          : null;

      if (!problemText) {
        sendResponse({ ok: false, error: "Problem text is required." });
        return;
      }

      const apiKey = await getStoredApiKeyForModel(model);
      if (!apiKey) {
        sendResponse({
          ok: false,
          error: `No ${providerName} API key found. Open extension Settings and save your key.`
        });
        return;
      }

      const preClean = preCleanProblemText(problemText);
      const cleanupDecision = shouldRunCleanup(problemText, problemMeta, preClean);

      let finalProblemText = preClean.text || problemText;
      let cleaned = finalProblemText !== problemText;
      let cleanupWarning = "";

      const cleanupDiagnostics = {
        triggered: cleanupDecision.run,
        pass1Ok: false,
        pass2Ok: false,
        fallbackUsed: false,
        droppedLineCount: preClean.droppedLineCount,
        missingSections: [],
        instructionFidelityChecked: false
      };

      if (cleanupDecision.run) {
        const cleanupInputText = preClean.text || problemText;
        let candidateText = cleanupInputText;

        try {
          const pass1 = await cleanProblemTextStructuredPass1({
            apiKey,
            model,
            rawText: cleanupInputText
          });

          cleanupDiagnostics.pass1Ok = pass1.ok;
          cleanupDiagnostics.missingSections.push(...pass1.missingSections);

          if (pass1.ok && pass1.cleanedText) {
            candidateText = pass1.cleanedText;
          } else {
            cleanupDiagnostics.fallbackUsed = true;
          }
        } catch (error) {
          cleanupDiagnostics.fallbackUsed = true;
          cleanupWarning = "Structured prompt cleanup failed. Solving with fallback text.";
          console.warn("Structured prompt cleanup failed:", error);
        }

        finalProblemText = candidateText.trim() || cleanupInputText;

        try {
          const pass2 = await validateCleanedPromptPass2({
            apiKey,
            model,
            rawText: cleanupInputText,
            cleanedText: finalProblemText
          });

          cleanupDiagnostics.instructionFidelityChecked = true;
          cleanupDiagnostics.missingSections.push(...pass2.missingSections);

          if (pass2.ok && pass2.fidelityOk) {
            cleanupDiagnostics.pass2Ok = true;
          } else if (pass2.correctedPrompt) {
            finalProblemText = pass2.correctedPrompt;
            cleanupDiagnostics.pass2Ok = true;
          } else {
            cleanupDiagnostics.fallbackUsed = true;
            if (!cleanupWarning) {
              cleanupWarning =
                "Instruction-fidelity validation found issues. Solving with safest cleaned text.";
            }
          }
        } catch (error) {
          cleanupDiagnostics.instructionFidelityChecked = true;
          cleanupDiagnostics.fallbackUsed = true;
          if (!cleanupWarning) {
            cleanupWarning = "Instruction-fidelity validation failed. Solving with fallback text.";
          }
          console.warn("Instruction-fidelity validation failed:", error);
        }

        cleaned = finalProblemText.trim() !== problemText;
      }

      finalProblemText = finalProblemText.trim() || problemText;
      cleanupDiagnostics.missingSections = [...new Set(cleanupDiagnostics.missingSections)];

      const solution = await solveWithOpenAI({
        apiKey,
        model,
        problemText: finalProblemText
      });

      sendResponse({
        ok: true,
        solution,
        cleaned,
        cleanupWarning: cleanupWarning || undefined,
        cleanupDiagnostics
      });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "Unexpected error while solving with AI."
      });
    }
  })();

  return true;
});
