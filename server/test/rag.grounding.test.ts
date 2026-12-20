import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyAnswerGrounding,
  hasSufficientRerankConfidence,
  isAbstentionResponse,
} from '../src/utils/grounding';
import type { SearchResult } from '../src/services/vectorStore.service';

function makeResult(text: string, score: number): SearchResult {
  return {
    chunk: {
      id: 'c1',
      fileName: 'manual.pdf',
      pageNumber: 1,
      chunkIndex: 0,
      text,

    },
    score,
  };
}

test('verifyAnswerGrounding marks grounded answers with matching numbers and terms', () => {
  const excerpts = [
    'Pump 5 operates at 1,250 RPM and requires 45 PSI baseline pressure.',
  ];
  const answer = 'Pump 5 operates at 1250 RPM with a baseline pressure of 45 PSI.';

  const report = verifyAnswerGrounding(answer, excerpts);
  assert.equal(report.status, 'grounded');
  assert.deepEqual(report.ungroundedNumbers, []);
  assert.ok(report.score >= 0.45);
});

test('verifyAnswerGrounding flags fabricated numbers as low_confidence', () => {
  const excerpts = ['The warranty lasts for 24 months from purchase date.'];
  const answer = 'The warranty lasts for 36 months and covers up to $500.';

  const report = verifyAnswerGrounding(answer, excerpts);
  assert.equal(report.status, 'low_confidence');
  assert.ok(report.ungroundedNumbers.includes('36'));
  assert.ok(report.ungroundedNumbers.includes('500'));
});

test('verifyAnswerGrounding detects abstention responses', () => {
  const report = verifyAnswerGrounding(
    'I cannot find this information in the uploaded documents.',
    ['Unrelated excerpt']
  );
  assert.equal(report.status, 'abstained');
  assert.equal(isAbstentionResponse('The provided documents do not mention this.'), true);
});

test('hasSufficientRerankConfidence gates off-topic cross-encoder logits', () => {
  assert.equal(hasSufficientRerankConfidence([], false), false);
  assert.equal(hasSufficientRerankConfidence([makeResult('off topic', -6.5)], false), false);
  assert.equal(hasSufficientRerankConfidence([makeResult('relevant', -1.2)], false), true);
  assert.equal(hasSufficientRerankConfidence([makeResult('rrf fallback', 0.016)], false), true);
  assert.equal(hasSufficientRerankConfidence([makeResult('overview', -9.0)], true), true);
});
