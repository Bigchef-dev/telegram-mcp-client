import { describe, expect, it } from 'vitest';
import {
  INBOUND_ROUTING,
  OUTBOUND_KIND_CATALOG,
  classifyInbound,
  isSupportedOutboundKind,
} from '../../src/contracts/media-catalog';

describe('media catalog', () => {
  it('classifies every known content type with a valid path', () => {
    const paths = new Set(['text', 'voice', 'image', 'poll', 'forwarded', 'unsupported']);
    for (const [type, path] of Object.entries(INBOUND_ROUTING)) {
      expect(paths.has(path), type).toBe(true);
    }
  });

  it('routes the primary types', () => {
    expect(classifyInbound('text')).toBe('text');
    expect(classifyInbound('voice')).toBe('voice');
    expect(classifyInbound('audio')).toBe('voice');
    expect(classifyInbound('photo')).toBe('image');
    expect(classifyInbound('poll')).toBe('poll');
  });

  it('defaults unknown types to unsupported', () => {
    expect(classifyInbound('totally-unknown')).toBe('unsupported');
    expect(classifyInbound('sticker')).toBe('unsupported');
  });

  it('exposes the 16 outbound kinds', () => {
    expect(OUTBOUND_KIND_CATALOG).toHaveLength(16);
    expect(isSupportedOutboundKind('poll')).toBe(true);
    expect(isSupportedOutboundKind('nope')).toBe(false);
  });
});
