import test from 'node:test';
import assert from 'node:assert/strict';
import { presentations } from '../presentation.js';

const user = { event_name: 'message.user', display_text: 'Hello' };
const reply = {
  event_name: 'message.assistant',
  message_id: 'a',
  display_text: 'Answer',
  payload: {
    widgets: [{ kind: 'option', widget_id: 'w', data: { options: ['First', 'Second'] } }],
  },
};
const turn = { id: '1', prompt: 'Hello', result: 'Answer' };
const media = (kind, path) => ({
  event_name: 'delta.presentation',
  payload: { kind, data: { [kind + 's']: [{ path }] } },
});

test('keeps actions and media with their originating turn', () => {
  const history = {
    result: {
      chat_events: [
        user,
        reply,
        media('image', 'sandbox://workspace/a.webp'),
        media('video', 'https://example.org/b.mp4'),
        media('video', '../bad'),
        user,
        { ...reply, message_id: 'b', payload: {} },
        media('image', 'workspace/b.webp'),
      ],
    },
  };
  const replies = presentations(history, [
    { ...turn, messageId: 'a' },
    { ...turn, id: '2', messageId: 'b' },
    { ...turn, id: '3' },
  ]);
  assert.deepEqual(
    replies.get('1').map((p) => p.kind),
    ['option', 'option', 'image', 'video'],
  );
  assert.equal(replies.get('1')[2].path, 'workspace/a.webp');
  assert.equal(replies.get('2')[0].path, 'workspace/b.webp');
  assert.equal(replies.has('3'), false);
});

test('matches older replies without message IDs and ignores private content', () => {
  const hidden = media('image', 'private.png');
  hidden.payload.visibility = 'private';
  const events = [
    user,
    reply,
    hidden,
    {
      event_name: 'delta.presentation',
      payload: { kind: 'action', data: { title: 'Open', url: 'https://example.org/' } },
    },
  ];
  const parts = presentations({ chat_events: events }, [turn]).get('1');
  assert.deepEqual(
    parts.map((p) => p.label),
    ['First', 'Second', 'Open'],
  );
  assert.equal(parts.at(-1).kind, 'link');
});

import { jobParts } from '../presentation.js';
test('MCP resolves only media belonging to the selected account and job', async () => {
  const job = { ...turn, accountId: 'a', chatId: 'c' };
  const connect = (account, run) => {
    assert.equal(account, 'a');
    return run({
      historyRaw: async (id) => {
        assert.equal(id, 'c');
        return {
          chat_events: [
            user,
            reply,
            media('image', 'workspace/test.webp'),
            media('video', 'https://example.org/test.mp4'),
          ],
        };
      },
      fetchMedia: async (path) => {
        assert.equal(path, 'workspace/test.webp');
        return Buffer.from('sample');
      },
    });
  };
  const { parts } = await jobParts(job, undefined, connect);
  assert.equal(parts[2].index, 2);
  assert.equal(parts[2].path, undefined);
  assert.equal((await jobParts(job, 2, connect)).data, Buffer.from('sample').toString('base64'));
  assert.equal((await jobParts(job, 3, connect)).url, 'https://example.org/test.mp4');
  await assert.rejects(jobParts(job, 0, connect));
});
