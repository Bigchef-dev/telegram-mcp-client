import { describe, expect, it } from 'vitest';
import {
  FORWARDED_PREFIX,
  formatPoll,
  mergeCaptionAndOcr,
  withForwardedPrefix,
} from '../../src/ingress/text-resolver';

describe('inbound text resolver', () => {
  it('merges caption and OCR without loss', () => {
    expect(mergeCaptionAndOcr('cap', 'ocr')).toBe('cap\nocr');
    expect(mergeCaptionAndOcr('cap', '')).toBe('cap');
    expect(mergeCaptionAndOcr(undefined, 'ocr')).toBe('ocr');
  });

  it('prefixes forwarded messages', () => {
    expect(withForwardedPrefix('hi', true)).toBe(`${FORWARDED_PREFIX}hi`);
    expect(withForwardedPrefix('hi', false)).toBe('hi');
  });

  it('renders a quiz poll with the correct answer', () => {
    const text = formatPoll({
      question: 'Best?',
      options: ['A', 'B'],
      isAnonymous: false,
      allowsMultipleAnswers: false,
      type: 'quiz',
      correctOptionId: 1,
      explanation: 'B is right',
      totalVoterCount: 7,
    });
    expect(text).toContain('QUIZ');
    expect(text).toContain('Correct option: B');
    expect(text).toContain('Explanation: B is right');
    expect(text).toContain('Total votes: 7');
  });
});
