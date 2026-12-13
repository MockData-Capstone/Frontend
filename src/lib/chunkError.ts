// 새 버전이 배포된 뒤 예전에 열어 둔 창에서 화면 조각(조건 확정·설정·집보기 등 들어갈 때 불러오는 화면)을 못 받는 경우.
// 배포 서버는 최신 빌드만 두고, 없는 파일을 요청하면 index.html을 돌려주므로 브라우저가 모듈로 읽지 못한다.
// 이때는 새로고침하면 최신 화면을 받으므로 한 번 자동으로 새로고침한다.

const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chrome·Edge
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /is not a valid JavaScript MIME type/i,
  /Unable to preload CSS/i, // Vite가 화면의 CSS를 못 받았을 때
];

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'ChunkLoadError') return true;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(error.message));
}

// 자동 새로고침 뒤에도 같은 오류가 나면(서버 문제 등) 무한 새로고침하지 않도록, 직전 자동 새로고침에서 이만큼 지나야 다시 한다.
export const CHUNK_RELOAD_INTERVAL_MS = 30_000;

export function shouldReloadForChunkError(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || !Number.isFinite(lastReloadAt) || now - lastReloadAt >= CHUNK_RELOAD_INTERVAL_MS;
}

const RELOAD_KEY = 'zipfit.chunkReloadAt';

// 새로고침해도 되면 시각을 남기고 true. 저장소가 막힌 창에서는 무한 새로고침을 막을 수 없어 자동으로 하지 않는다.
export function markChunkReload(now = Date.now()): boolean {
  try {
    const saved = sessionStorage.getItem(RELOAD_KEY);
    if (!shouldReloadForChunkError(saved === null ? null : Number(saved), now)) return false;
    sessionStorage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}
