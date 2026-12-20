import type { SearchResult } from '../services/vectorStore.service';

export type GroundingStatus = 'grounded' | 'low_confidence' | 'abstained';

export interface GroundingReport {
  status: GroundingStatus;
  score: number;
  ungroundedNumbers: string[];
  matchedTerms: number;
  totalTerms: number;
}

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'also', 'another', 'answer',
  'because', 'been', 'before', 'being', 'below', 'between', 'both', 'cannot',
  'could', 'document', 'documents', 'does', 'doing', 'during', 'each', 'either',
  'else', 'even', 'every', 'excerpt', 'excerpts', 'from', 'further', 'have',
  'having', 'here', 'hers', 'herself', 'himself', 'however', 'into', 'itself',
  'just', 'more', 'most', 'mostly', 'must', 'neither', 'none', 'only', 'other',
  'otherwise', 'ours', 'ourselves', 'over', 'provided', 'question', 'same',
  'should', 'since', 'some', 'such', 'than', 'that', 'their', 'theirs', 'them',
  'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'under', 'until', 'very', 'what', 'when', 'where', 'which', 'while', 'with',
  'within', 'without', 'would', 'your', 'yours', 'yourself',
]);

const ABSTENTION_PATTERNS = [
  /i cannot find this information in the uploaded documents/i,
  /not (?:found|mentioned|stated|present) in the (?:provided |uploaded )?(?:documents?|excerpts?)/i,
  /the (?:provided |uploaded )?(?:documents?|excerpts?) do not (?:contain|mention|state|provide)/i,
];

export function isAbstentionResponse(answer: string): boolean {
  const trimmed = answer.trim();
  if (!trimmed) return false;
  return ABSTENTION_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Normalizes numbers like "1,250.50%" -> "1250.50%" for comparison.
 */
function normalizeNumericToken(token: string): string {
  return token.replace(/,/g, '').toLowerCase();
}

/**
 * Extracts standalone numbers/percentages from text, ignoring markdown list ordinals
 * at the start of lines (e.g., "1. First point").
 */
function extractNumbers(text: string): string[] {
  const withoutListOrdinals = text.replace(/^\s*\d+\.\s+/gm, ' ');
  const matches = withoutListOrdinals.match(/\b\d+(?:,\d{3})*(?:\.\d+)?%?(?=\s|$|[.,;:!?)\]])/g) ?? [];
  return Array.from(new Set(matches.map(normalizeNumericToken)));
}

function extractContentTerms(text: string): string[] {
  const tokens = text.toLowerCase().match(/[a-z][a-z0-9_-]{3,}/g) ?? [];
  const unique = new Set<string>();
  for (const t of tokens) {
    if (!STOP_WORDS.has(t)) {
      unique.add(t);
    }
  }
  return Array.from(unique);
}

/**
 * Confidence gate before calling the LLM:
 * - Overview queries always pass (they sample chunks sequentially).
 * - Cross-encoder logits below `minLogit` indicate off-topic retrieval.
 *   (RRF fallback scores are positive ~0.01-0.03, so they safely pass.)
 */
export function hasSufficientRerankConfidence(
  excerpts: SearchResult[],
  isOverview: boolean,
  minLogit = -4.0
): boolean {
  if (excerpts.length === 0) return false;
  if (isOverview) return true;
  const topScore = excerpts[0]?.score;
  if (typeof topScore !== 'number' || !Number.isFinite(topScore)) return true;
  return topScore >= minLogit;
}

/**
 * Deterministic post-generation grounding verifier.
 * Checks whether numbers and content terms in the generated answer
 * actually appear in the retrieved document excerpts.
 */
export function verifyAnswerGrounding(
  answer: string,
  excerpts: string[]
): GroundingReport {
  if (isAbstentionResponse(answer)) {
    return {
      status: 'abstained',
      score: 1,
      ungroundedNumbers: [],
      matchedTerms: 0,
      totalTerms: 0,
    };
  }

  const combinedSource = excerpts.join('\n').toLowerCase();
  const normalizedSourceNoCommas = combinedSource.replace(/(\d),(?=\d{3}\b)/g, '$1');

  const answerNumbers = extractNumbers(answer);
  const ungroundedNumbers = answerNumbers.filter(
    (num) => !normalizedSourceNoCommas.includes(num)
  );

  const answerTerms = extractContentTerms(answer);
  let matchedTerms = 0;
  for (const term of answerTerms) {
    if (combinedSource.includes(term)) {
      matchedTerms++;
    }
  }

  const totalTerms = answerTerms.length;
  const termScore = totalTerms > 0 ? matchedTerms / totalTerms : 1;
  const score = Number(termScore.toFixed(2));

  const status: GroundingStatus =
    ungroundedNumbers.length > 0 || score < 0.45 ? 'low_confidence' : 'grounded';

  return {
    status,
    score,
    ungroundedNumbers,
    matchedTerms,
    totalTerms,
  };
}
