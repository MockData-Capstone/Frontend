import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-invite-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
const values = new Map();
globalThis.sessionStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: (key) => values.delete(key),
};
after(() => server.close());
beforeEach(() => values.clear());
const invite = await server.ssrLoadModule('/src/lib/invite.ts');

test('viewing an invitation remembers where to return but never asks to join', () => {
  invite.rememberInvite('seen');
  assert.equal(invite.pendingInvite(), 'seen');
  assert.equal(invite.inviteJoinRequested('seen'), false);
});

test('pressing the join button asks to join that invitation only', () => {
  invite.requestInviteJoin('chosen');
  assert.equal(invite.inviteJoinRequested('chosen'), true);
  invite.rememberInvite('another');
  assert.equal(invite.inviteJoinRequested('another'), false);
});

test('giving up keeps the return address and drops the join request; finishing clears both', () => {
  invite.requestInviteJoin('chosen');
  invite.cancelInviteJoin();
  assert.equal(invite.pendingInvite(), 'chosen');
  assert.equal(invite.inviteJoinRequested('chosen'), false);
  invite.requestInviteJoin('chosen');
  invite.clearPendingInvite();
  assert.equal(invite.pendingInvite(), null);
  assert.equal(invite.inviteJoinRequested('chosen'), false);
});

test('only login and signup screens count as continuing to join', () => {
  for (const path of ['/invite/abc', '/login', '/login/link-account', '/signup', '/signup/complete', '/signup/kakao', '/oauth/kakao/callback', '/password-reset', '/policy/terms']) {
    assert.equal(invite.isInviteJoinFlow(path), true, path);
  }
  for (const path of ['/', '/workspaces', '/account', '/loginx']) assert.equal(invite.isInviteJoinFlow(path), false, path);
});
