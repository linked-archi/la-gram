/**
 * Tests the words that la-gram's window shows for the state of a room (key design decision 156), and when the room may
 * lose changes of the window, which is when la-gram asks before the window closes or leaves the room (157).
 *
 * `start.test.ts` tests that the window shows these words, and `tests/browser/rooms.spec.ts` that a person sees them.
 */
import { describe, expect, it } from 'vitest';
import { changesAtRisk, roomState, type RoomFacts } from '../room-state.js';

const SERVER = 'ws://localhost:1234';
const SINCE = '2026-12-25T14:03:22.000Z';
const FAILED = { since: SINCE, code: 'ENOSPC' };
const OFFLINE = 'No connection to the server. Your changes are kept in this window and sent once the server answers.';

/** What a window knows that has joined a room and is connected, with everything saved, changed by `more`. */
const facts = (more: Partial<RoomFacts> = {}): RoomFacts => ({ status: 'connected', creates: false, serverUrl: SERVER, changes: 'saved', ...more });

describe('the words for the state of a room', () => {
  it('says that the window is joining, or creating the room, and names the server', () => {
    expect(roomState(facts({ status: 'connecting' }))).toEqual({ note: 'joining…', detail: `Joining the room on ${SERVER}.` });
    expect(roomState(facts({ status: 'connecting', creates: true, changes: 'waiting' }))).toEqual({
      note: 'creating…',
      detail: `Creating the room on ${SERVER}.`,
    });
  });

  it('has no note while the window is connected and the server can save', () => {
    expect(roomState(facts())).toEqual({ detail: 'Everything is saved on the server.' });
    expect(roomState(facts({ changes: 'sent' }))).toEqual({ detail: 'Saving your changes.' });
    expect(roomState(facts({ changes: 'waiting' }))).toEqual({ detail: 'Saving your changes.' });
  });

  it('says since when the server cannot save, and why, whatever the window has changed', () => {
    const detail = `The server has not saved the room since ${new Date(SINCE).toLocaleTimeString()} (ENOSPC), and keeps trying.`;
    for (const changes of ['saved', 'sent', 'waiting'] as const) {
      expect(roomState(facts({ changes, saveFailed: FAILED }))).toEqual({ note: 'not saved', detail });
    }
    // A time that cannot be read is shown as the server wrote it.
    expect(roomState(facts({ saveFailed: { since: 'at noon', code: 'EACCES' } })).detail).toBe(
      'The server has not saved the room since at noon (EACCES), and keeps trying.',
    );
  });

  it('gives the reason in the server’s words if the server has any, and then without the code', () => {
    const message = 'The room has 20,480 triples, and this server takes 20,000 at most.';
    expect(roomState(facts({ saveFailed: { since: 'at noon', code: 'too-large', message } }))).toEqual({
      note: 'not saved',
      detail: `The server has not saved the room since at noon, and gives this reason: ${message}`,
    });
  });

  it('says that the window has no connection, and whether changes of its own wait for one', () => {
    expect(roomState(facts({ status: 'disconnected' }))).toEqual({ note: 'offline', detail: OFFLINE });
    expect(roomState(facts({ status: 'disconnected', changes: 'sent' }))).toEqual({ note: 'offline', detail: OFFLINE });
    expect(roomState(facts({ status: 'disconnected', changes: 'waiting' }))).toEqual({
      note: 'offline',
      noteMore: 'changes not sent',
      detail: OFFLINE,
    });
  });

  it('counts changes that the server could not save when it was last heard of as not sent', () => {
    expect(roomState(facts({ status: 'disconnected', changes: 'sent', saveFailed: FAILED }))).toEqual({
      note: 'offline',
      noteMore: 'changes not sent',
      detail: OFFLINE,
    });
    // The window has no change of its own that the server could lose.
    expect(roomState(facts({ status: 'disconnected', saveFailed: FAILED }))).toEqual({ note: 'offline', detail: OFFLINE });
  });
});

describe('changes of the window that the room may lose', () => {
  it('are those that the server has not acknowledged', () => {
    expect(changesAtRisk({ changes: 'waiting' })).toBe(true);
    expect(changesAtRisk({ changes: 'waiting', saveFailed: FAILED })).toBe(true);
  });

  it('are those that the server has acknowledged, only while it cannot save the room', () => {
    expect(changesAtRisk({ changes: 'sent' })).toBe(false);
    expect(changesAtRisk({ changes: 'sent', saveFailed: FAILED })).toBe(true);
  });

  it('are none once the server has saved every change of the window, also while it cannot save what the others change', () => {
    expect(changesAtRisk({ changes: 'saved' })).toBe(false);
    expect(changesAtRisk({ changes: 'saved', saveFailed: FAILED })).toBe(false);
  });
});
