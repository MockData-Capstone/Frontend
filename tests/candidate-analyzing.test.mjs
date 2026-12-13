import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  cacheDir: 'node_modules/.vite-candidate-analyzing-tests', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom',
});
after(() => server.close());
const { applyCandidateMessage } = await server.ssrLoadModule('/src/pages/candidates/realtime.ts');

const analyzing = {
  candidateId: 3, name: '칠성동1가', placeName: '칠성동1가', latitude: 35.87, longitude: 128.6,
  kakaoPlaceId: null, recommendationId: 1, addedBy: null, createdAt: '2026-12-13T08:00:00Z',
  location: { slope: null, vehicleAccess: null, sunlight: null, noise: null, analyzing: true },
  votes: { agreeCount: 0, disagreeCount: 0, split: false, myChoice: null },
};
const other = { ...analyzing, candidateId: 4, name: '동인동1가' };
const analyzedLocation = {
  slope: { averagePercent: 2.5, maxPercent: 12.3, grade: 'STEEP', destination: '칠성시장역', source: 'x', estimated: true },
  vehicleAccess: { access: 'POSSIBLE', reason: 'r', source: 's', estimated: true, widthMeters: null },
  sunlight: null, noise: null, analyzing: false,
};

test('analysis finished: CANDIDATE_UPDATED with location fills only that candidate and clears analyzing', () => {
  const message = { type: 'CANDIDATE_UPDATED', data: { candidateId: 3, name: '칠성동1가', location: analyzedLocation } };
  const [updated, untouched] = applyCandidateMessage([analyzing, other], message, 1);
  assert.equal(updated.location.analyzing, false);
  assert.equal(updated.location.slope.averagePercent, 2.5);
  assert.equal(updated.location.vehicleAccess.access, 'POSSIBLE');
  assert.equal(untouched, other);
});

test('rename notice without location keeps the current location (still analyzing)', () => {
  const message = { type: 'CANDIDATE_UPDATED', data: { candidateId: 3, name: '새 이름' } };
  const [renamed] = applyCandidateMessage([analyzing], message, 1);
  assert.equal(renamed.name, '새 이름');
  assert.equal(renamed.location, analyzing.location);
});

test('analysis result for a candidate not in the list (already removed) changes nothing', () => {
  const message = { type: 'CANDIDATE_UPDATED', data: { candidateId: 99, name: '없음', location: analyzedLocation } };
  const list = [analyzing];
  assert.deepEqual(applyCandidateMessage(list, message, 1), list);
});
