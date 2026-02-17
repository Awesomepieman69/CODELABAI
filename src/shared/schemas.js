import { z } from "zod";

const ProblemMetaSchema = z
  .object({
    confidence: z.number().optional(),
    fallbackUsed: z.boolean().optional(),
    boundaryFound: z.boolean().optional(),
    noiseHits: z.number().optional(),
    includesExamples: z.boolean().optional(),
    fromSelection: z.boolean().optional(),
    extractionSource: z.string().optional()
  })
  .passthrough();

export const SolveWithAIMessageSchema = z
  .object({
    type: z.literal("solveWithAI"),
    problemText: z.string(),
    model: z.string().optional(),
    problemMeta: ProblemMetaSchema.nullable().optional()
  })
  .passthrough();

export const SolveWithAISnapshotMessageSchema = z
  .object({
    type: z.literal("solveWithAISnapshot"),
    questionImageDataUrl: z.string(),
    problemText: z.string().optional(),
    model: z.string().optional()
  })
  .passthrough();

export const ChatWithAIMessageSchema = z
  .object({
    type: z.literal("chatWithAI"),
    question: z.string(),
    problemText: z.string().optional(),
    model: z.string().optional(),
    questionImageDataUrl: z.string().optional()
  })
  .passthrough();

export const ContentMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("readProblem") }).passthrough(),
  z.object({ type: z.literal("stopTyping") }).passthrough(),
  z.object({ type: z.literal("submitAndNext") }).passthrough(),
  z.object({ type: z.literal("ensureWorkArea") }).passthrough(),
  z
    .object({
      type: z.literal("typeSolution"),
      code: z.string(),
      wpm: z.union([z.number(), z.string()]).optional()
    })
    .passthrough()
]);

const CleanupExampleSchema = z
  .object({
    input: z.string().optional(),
    output: z.string().optional(),
    notes: z.string().optional()
  })
  .passthrough();

export const CleanupStructuredSchema = z
  .object({
    task: z.string().optional(),
    input: z.string().optional(),
    output: z.string().optional(),
    constraints: z.array(z.string()).optional(),
    examples: z.array(CleanupExampleSchema).optional(),
    notes: z.array(z.string()).optional()
  })
  .passthrough();

export const CleanupValidationSchema = z
  .object({
    ok: z.boolean().optional(),
    missingSections: z.array(z.string()).optional(),
    missingFacts: z.array(z.string()).optional(),
    correctedPrompt: z.string().optional(),
    fidelityOk: z.boolean().optional()
  })
  .passthrough();
