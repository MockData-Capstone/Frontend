import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './app/providers/useAuth';
import { cancelInviteJoin, isInviteJoinFlow } from './lib/invite';
import ErrorBoundary from './components/ErrorBoundary';
import LoadState from './components/LoadState';
import Home from './pages/Home';
import Login from './pages/Login';
import Signup from './pages/Signup';
import SignupComplete from './pages/SignupComplete';
import KakaoCallback from './pages/KakaoCallback';
import WorkspaceList from './pages/WorkspaceList';
import WorkspaceCreate from './pages/WorkspaceCreate';
import WorkspaceInvitePage from './pages/WorkspaceInvite';
import InvitePage from './pages/Invite';
import WorkspaceSearch from './pages/search/WorkspaceSearch';
import CandidateDetail from './pages/candidates/CandidateDetail';
import NotFound, { WorkspaceNotFound } from './pages/NotFound';
import RequireAuth from './components/RequireAuth';
import WorkspaceLayout, { WorkspaceIndexRedirect } from './components/WorkspaceLayout';
import './App.css';

// 자주 쓰지 않거나 무거운 화면(내 정보·설정·조건 확정·집보기 등)은 들어갈 때 불러온다 (첫 화면 번들 크기 줄이기)
const Account = lazy(() => import('./pages/Account'));
const WorkspaceSettings = lazy(() => import('./pages/WorkspaceSettings'));
const PasswordReset = lazy(() => import('./pages/PasswordReset'));
const TourReadyPage = lazy(() => import('./pages/tour/TourReady'));
const TourViewerPage = lazy(() => import('./pages/tour/TourViewer'));
const TourVisitorPage = lazy(() => import('./pages/tour/TourVisitor'));
const TourRecordingsPage = lazy(() => import('./pages/tour/TourRecordings'));
const LinkAccount = lazy(() => import('./pages/LinkAccount'));
const KakaoSignup = lazy(() => import('./pages/KakaoSignup'));
const PolicyPage = lazy(() => import('./pages/policy/PolicyPage'));

function App() {
  const { accessToken } = useAuth();
  const { pathname } = useLocation();

  // [로그인하고 참여하기]를 눌렀다가 로그인하지 않고 다른 화면으로 가면, 나중에 로그인해도 자동 참여시키지 않는다 (MEM-02)
  useEffect(() => {
    if (!accessToken && !isInviteJoinFlow(pathname)) cancelInviteJoin();
  }, [accessToken, pathname]);

  // 화면 오류·새 배포로 화면 조각을 못 받은 경우에도 빈 화면 대신 안내를 보여 준다. 주소가 바뀌면 다시 그려 본다.
  return (
    <ErrorBoundary resetKey={pathname}>
    <Suspense fallback={<LoadState status="loading" />}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/login/link-account" element={<LinkAccount />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/signup/complete" element={<SignupComplete />} />
      <Route path="/signup/kakao" element={<KakaoSignup />} />
      {/* 카카오 디벨로퍼스·백엔드(oauth.kakao.redirect-uri)에 등록한 Redirect URI와 같아야 한다 */}
      <Route path="/oauth/kakao/callback" element={<KakaoCallback />} />
      {/* 04 초대 링크 진입 — 로그인 없이 초대 정보를 보여주고, 로그인 뒤 참여를 이어간다 */}
      <Route path="/invite/:token" element={<InvitePage />} />

      {/* 01 비밀번호 재설정 요청·새 비밀번호 (AUTH-07, 메일 링크 /password-reset?token=) */}
      <Route path="/password-reset" element={<PasswordReset />} />
      {/* 약관 및 정책 (이용약관·개인정보 처리방침) — 로그인 없이 볼 수 있다. /policy는 이용약관으로 보낸다 */}
      <Route path="/policy" element={<PolicyPage />} />
      <Route path="/policy/:doc" element={<PolicyPage />} />
      {/* 12 내 정보 · 탈퇴 */}
      <Route
        path="/account"
        element={
          <RequireAuth>
            <Account />
          </RequireAuth>
        }
      />
      {/* 04 내 그룹 목록 */}
      <Route
        path="/workspaces"
        element={
          <RequireAuth>
            <WorkspaceList />
          </RequireAuth>
        }
      />
      {/* 09 새 그룹 만들기 */}
      <Route
        path="/workspaces/new"
        element={
          <RequireAuth>
            <WorkspaceCreate />
          </RequireAuth>
        }
      />
      {/* 10 그룹 생성 완료·친구 초대 — 그룹 헤더(C)가 아니라 내 그룹 쪽 헤더라 레이아웃 밖에 둔다 */}
      <Route
        path="/workspaces/:workspaceId/invite"
        element={
          <RequireAuth>
            <WorkspaceInvitePage />
          </RequireAuth>
        }
      />
      {/* 24 방문자 송출 — 휴대폰 전체 화면이라 그룹 헤더(레이아웃) 없이 띄운다 */}
      <Route
        path="/workspaces/:workspaceId/tour/broadcast"
        element={
          <RequireAuth>
            <TourVisitorPage />
          </RequireAuth>
        }
      />
      {/* 그룹 안 — 들어가면 11 그룹 홈(함께 찾기)으로 보낸다 */}
      <Route
        path="/workspaces/:workspaceId"
        element={
          <RequireAuth>
            <WorkspaceLayout />
          </RequireAuth>
        }
      >
        <Route index element={<WorkspaceIndexRedirect />} />
        {/* 06 그룹 홈: [대화 | ZIPFIT AI | 후보지] 탭. 후보지 탭(08)은 주소만 다르고 같은 화면이다 */}
        <Route path="search" element={<WorkspaceSearch />} />
        <Route path="candidates" element={<WorkspaceSearch tab="candidates" />} />
        {/* 10 조건 확정 화면은 12-15 사용자 결정으로 없앴다(조건은 지도 위 칩, 매물은 후보지 상세 [매물 검색]). 옛 주소는 함께 찾기로 보낸다 */}
        <Route path="conditions" element={<Navigate to="../search" replace />} />
        {/* 11 그룹 설정 · 멤버 */}
        <Route path="settings" element={<WorkspaceSettings />} />
        <Route path="candidates/:candidateId" element={<CandidateDetail />} />
        {/* 없앤 미니게임의 옛 알림·즐겨찾기 주소는 집보기 준비로 보낸다 */}
        <Route path="minigame" element={<Navigate to="../tour/ready" replace />} />
        <Route path="minigame/:gameId" element={<Navigate to="../tour/ready" replace />} />
        {/* TOUR-10 집보기 준비: 볼 후보지·확인 목록을 보고 호스트로 시작 */}
        <Route path="tour/ready" element={<TourReadyPage />} />
        {/* 23 실시간 집보기 시청 */}
        <Route path="tour" element={<TourViewerPage />} />
        {/* TOUR-08 녹화된 집보기 (다시 보기·삭제) */}
        <Route path="tour/recordings" element={<TourRecordingsPage />} />
        <Route path="*" element={<WorkspaceNotFound />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
    </ErrorBoundary>
  );
}

export default App;
