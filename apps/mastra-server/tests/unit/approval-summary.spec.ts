import { describe, expect, it } from 'vitest';
import { HitlSuspensionEventSchema } from '@shared/hitl/protocol';
import { describeApprovalRequest } from '../../src/hitl/approval-summary';

describe('describeApprovalRequest', () => {
  it('summarises a create with the event title and key fields', () => {
    const card = describeApprovalRequest('create_event', 'caldav-mcp', {
      context: {
        summary: '📢 Réunion publique',
        calendar_id: 'reunions',
        start: '2026-12-06T18:00:00+01:00',
        end: '2026-12-06T19:00:00+01:00',
      },
    });
    expect(card.summary).toBe('Création — 📢 Réunion publique');
    expect(card.prompt).toContain('create_event');
    expect(card.context[0]).toEqual({ label: 'Outil', value: 'caldav-mcp/create_event' });
    expect(card.context.map((entry) => entry.label)).toEqual([
      'Outil',
      'Titre',
      'Calendrier',
      'Début',
      'Fin',
    ]);
  });

  it('labels delete and update actions', () => {
    expect(describeApprovalRequest('delete_event', 'caldav-mcp', { uid: 'abc' }).summary).toBe(
      'Suppression à valider',
    );
    expect(
      describeApprovalRequest('update_event', 'caldav-mcp', { uid: 'abc', summary: 'X' }).summary,
    ).toBe('Modification — X');
  });

  it('masks secrets, truncates long values and caps the card', () => {
    const card = describeApprovalRequest('create_event', 'caldav-mcp', {
      context: {
        summary: 'S'.repeat(300),
        token: 'sk-abcdefghijklmnop1234',
        description: 'd'.repeat(500),
        one: 'a',
        two: 'b',
        three: 'c',
        four: 'd',
      },
    });
    const json = JSON.stringify(card);
    expect(json).not.toContain('sk-abcdefghijklmnop1234');
    expect(card.context.length).toBeLessThanOrEqual(6);
    for (const entry of card.context) {
      expect(entry.label.length).toBeLessThanOrEqual(40);
      expect(entry.value.length).toBeLessThanOrEqual(200);
    }
    expect(() =>
      HitlSuspensionEventSchema.parse({
        suspensionId: 's1',
        kind: 'confirm',
        prompt: card.prompt,
        summary: card.summary,
        context: card.context,
        threadId: '1:2',
        agentId: 'calendar',
        expiresAt: new Date().toISOString(),
      }),
    ).not.toThrow();
  });
});
