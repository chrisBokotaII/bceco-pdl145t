import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALLOWED_MESSAGE_REACTIONS,
  MESSAGE_DELETE_EVERYONE_WINDOW_MS,
  MESSAGE_EDIT_WINDOW_MS,
} from '../messagingActions.ts';

describe('messaging action policy', () => {
  it('exposes WhatsApp-like reaction set', () => {
    assert.deepEqual([...ALLOWED_MESSAGE_REACTIONS], ['👍', '❤️', '😂', '😮', '😢', '🙏', '👏', '🎉']);
  });

  it('keeps edit/delete windows aligned at 15 minutes', () => {
    assert.equal(MESSAGE_EDIT_WINDOW_MS, 15 * 60 * 1000);
    assert.equal(MESSAGE_DELETE_EVERYONE_WINDOW_MS, 15 * 60 * 1000);
  });
});
