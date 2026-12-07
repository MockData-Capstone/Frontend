import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-login-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { login, loginErrorMessage } = await server.ssrLoadModule('/src/lib/authApi.ts');
const { api } = await server.ssrLoadModule('/src/lib/api.ts');
const failure = (status, data) => ({ response: { status, data } });

test('only wrong credentials are reported as a wrong email or password', () => {
  assert.match(loginErrorMessage(failure(401, { code: 'INVALID_CREDENTIALS' })), /이메일 또는 비밀번호/);
  for (const error of [failure(500, { code: 'INTERNAL_ERROR' }), failure(502, '<html>Bad Gateway</html>'), failure(401, {})]) {
    assert.match(loginErrorMessage(error), /지금은 로그인할 수 없어요/);
  }
  for (const error of [{ code: 'ERR_NETWORK' }, { code: 'ECONNABORTED' }]) {
    assert.match(loginErrorMessage(error), /서버에 연결할 수 없어요/);
  }
});

test('the login request gives up instead of waiting forever', async () => {
  api.defaults.adapter = async (config) => {
    assert.equal(config.timeout, 10_000);
    return { data: { accessToken: 't' }, status: 200, headers: {}, config };
  };
  await login({ email: 'a@example.invalid', password: 'x' });
});
