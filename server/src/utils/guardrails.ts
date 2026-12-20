import { z } from 'zod';

export interface ValidationResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  rawText: string;
}

/**
 * Extracts and parses JSON from raw LLM output even if surrounded by
 * conversational preamble or markdown code fences (```json ... ```)
 */
export function extractJSONFromText(text: string): any {
  // 1. If text is wrapped in markdown code blocks: ```json { ... } ```
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch && codeBlockMatch[1]) {
    return JSON.parse(codeBlockMatch[1].trim());
  }

  // 2. If text contains raw JSON object: { ... }
  const jsonObjectMatch = text.match(/\{[\s\S]*\}/);
  if (jsonObjectMatch) {
    return JSON.parse(jsonObjectMatch[0].trim());
  }

  // 3. Fallback: try parsing directly
  return JSON.parse(text.trim());
}

/**
 * Validates extracted data against a strict Zod schema
 */
export function validateWithSchema<T>(
  rawText: string,
  schema: z.ZodSchema<T>
): ValidationResult<T> {
  try {
    const parsedJson = extractJSONFromText(rawText);
    const validatedData = schema.parse(parsedJson);

    return {
      success: true,
      data: validatedData,
      rawText
    };
  } catch (error: any) {
    let errorMessage = 'Failed to parse JSON';

    if (error instanceof z.ZodError) {
      // Format readable schema validation errors
      errorMessage = error.issues
        .map((issue) => `Field '${issue.path.join('.')}': ${issue.message}`)
        .join('; ');
    } else if (error instanceof SyntaxError) {
      errorMessage = `Malformed JSON syntax: ${error.message}`;
    }

    return {
      success: false,
      error: errorMessage,
      rawText
    };
  }
}

const INJECTION_LINE_PATTERNS = [
  /^\s*(?:system|developer|assistant)\s*:/gim,
  /<\|(?:im_start|im_end|system|endoftext)\|>/gi,
  /ignore (?:all |any )?(?:previous|above|prior) instructions?/gi,
];

/**
 * Neutralizes common indirect prompt-injection markers inside untrusted
 * document chunks before they are placed into the RAG system prompt.
 */
export function sanitizeUntrustedDocumentText(text: string): string {
  let sanitized = text;
  for (const pattern of INJECTION_LINE_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[filtered-instruction]');
  }
  return sanitized;
}

const FABRICATED_TOOL_PATTERNS = [
  /"needsTool"\s*:\s*true/i,
  /"toolName"\s*:\s*"(?:get_system_specs|list_directory_safe|calculate_math|get_current_time)"/i,
];

/**
 * Detects when an LLM in fallback chat mode (no tool approved/executed)
 * tries to emit a raw tool-call JSON block instead of answering normally.
 */
export function detectFabricatedToolClaim(text: string): boolean {
  return FABRICATED_TOOL_PATTERNS.some((re) => re.test(text));
}