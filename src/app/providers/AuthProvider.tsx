import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import axios from 'axios';
import { getTokens, refreshTokens, setTokens, subscribeTokens } from '../../lib/api';
import { getMe, logout as logoutApi } from '../../lib/authApi';
import LoadState from '../../components/LoadState';
import type { MeResponse } from '../../types';
import { AuthContext, type AuthContextValue, type AuthTokens } from './AuthContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [accessToken, setAccessTokenState] = useState<string | null>(
    () => getTokens()?.accessToken ?? null,
  );
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meFailed, setMeFailed] = useState(false);
  const [meAttempt, setMeAttempt] = useState(0);
  const [sessionStatus, setSessionStatus] = useState<'loading' | 'ready' | 'error'>(
    () => getTokens() ? 'ready' : 'loading',
  );
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  // api.ts가 토큰의 단일 source다 — 401 인터셉터가 거기서 바로 로그아웃시킬 수 있어서다.
  // 여기서는 렌더에 쓸 accessToken만 거울처럼 맞춘다.
  useEffect(
    () =>
      subscribeTokens((tokens) => {
        setAccessTokenState(tokens?.accessToken ?? null);
        if (!tokens) {
          setMe(null);
          setMeFailed(false);
        }
      }),
    [],
  );

  useEffect(() => {
    if (getTokens()) return;
    let cancelled = false;
    // StrictMode의 두 effect도 api.ts의 같은 재발급 요청을 공유한다.
    refreshTokens().then(
      () => { if (!cancelled) setSessionStatus('ready'); },
      (error: unknown) => {
        if (cancelled) return;
        // 쿠키가 없거나 만료된 방문자는 정상적인 비로그인 상태다.
        const anonymous = axios.isAxiosError(error) && error.response?.status === 401;
        setSessionStatus(anonymous ? 'ready' : 'error');
      },
    );
    return () => { cancelled = true; };
  }, [restoreAttempt]);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    getMe()
      .then((data) => {
        if (cancelled) return;
        setMe(data);
        setMeFailed(false);
      })
      // 이미 받은 값이 있으면 그대로 두고, 없을 때만 화면이 실패로 알린다.
      .catch(() => {
        if (!cancelled) setMeFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, meAttempt]);

  const reloadMe = useCallback(() => {
    setMeFailed(false);
    setMeAttempt((attempt) => attempt + 1);
  }, []);

  const signIn = useCallback((tokens: AuthTokens) => {
    setTokens(tokens);
  }, []);

  const signOut = useCallback(() => logoutApi(), []);

  // 내 정보 화면에서 닉네임·사진을 바꾸면 서버 응답으로 바로 맞춘다 (상단바 아바타 등)
  const updateMe = useCallback((next: MeResponse) => setMe(next), []);

  const value = useMemo<AuthContextValue>(
    () => ({ accessToken, me, meFailed, reloadMe, signIn, signOut, updateMe }),
    [accessToken, me, meFailed, reloadMe, signIn, signOut, updateMe],
  );

  return (
    <AuthContext.Provider value={value}>
      {sessionStatus === 'ready' ? children : (
        <LoadState
          status={sessionStatus}
          onRetry={() => {
            setSessionStatus('loading');
            setRestoreAttempt((attempt) => attempt + 1);
          }}
        />
      )}
    </AuthContext.Provider>
  );
}
