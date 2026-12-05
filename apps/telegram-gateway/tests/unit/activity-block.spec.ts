import { describe, expect, it } from 'vitest';
import { renderActivityBlock } from '../../src/egress/activity-block';

const step = (over: Partial<Parameters<typeof renderActivityBlock>[0][number]> = {}) => ({
  stepId: 's1',
  label: 'caldav_create_event',
  status: 'running' as const,
  ...over,
});

describe('renderActivityBlock', () => {
  it('renders status icons and agent attribution', () => {
    const html = renderActivityBlock(
      [
        step(),
        step({ stepId: 's2', status: 'done', agentAttribution: 'agent-reseau' }),
        step({ stepId: 's3', status: 'error' }),
      ],
      false,
    );
    expect(html).toContain('⚙️ <code>caldav_create_event</code>');
    expect(html).toContain('✅ [agent-reseau] <code>caldav_create_event</code>');
    expect(html).toContain('⛔');
    expect(html.startsWith('<blockquote expandable>')).toBe(true);
  });

  it('adds masked/truncated arguments and duration only in verbose mode', () => {
    const steps = [step({ argumentsSummary: 'x'.repeat(300), durationMs: 320 })];
    expect(renderActivityBlock(steps, false)).not.toContain('320');
    const verbose = renderActivityBlock(steps, true);
    expect(verbose).toContain('(320 ms)');
    expect(verbose).toContain('…');
  });

  it('caps the block at 1 200 characters', () => {
    const steps = Array.from({ length: 100 }, (_, index) =>
      step({ stepId: `s${index}`, label: 'a'.repeat(50) }),
    );
    const html = renderActivityBlock(steps, false);
    expect(html.length).toBeLessThanOrEqual(1200 + '<blockquote expandable></blockquote>'.length);
    expect(html).toContain('…');
  });

  it('returns empty when there are no steps', () => {
    expect(renderActivityBlock([], false)).toBe('');
  });
});
