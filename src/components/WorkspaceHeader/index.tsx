import { Link, NavLink, useMatch } from 'react-router-dom';
import { useWorkspaceSocket } from '../../app/providers/useWorkspaceSocket';
import type { WorkspaceDetail } from '../../types';
import ConnectionBanner from '../ConnectionBanner';
import { HomeIcon, MemberLinks } from '../Header';
import NotificationBell from '../Notification/NotificationBell';
import ProfileMenu from '../ProfileMenu';
import '../Header/Header.css';
import './WorkspaceHeader.css';

// 그룹 상단바 (UI v0.4.3 06~17). 맨 앞 동네 둘러보기는 그룹 밖 지도(/)로, 함께 찾기는 그룹 홈(06)으로 간다. 집보기는 집보기 준비(TOUR-10)로 가고,
// 실시간 집보기 시청(17)에서도 켜져 보인다. 오른쪽: [내 그룹](그룹 선택 화면) · 알림 · 프로필 메뉴.
// 그룹 이름·멤버 수는 그룹 설정(내 그룹 → 카드의 [설정])에서 본다.
// 그룹 연결(WorkspaceSocketProvider) 안에서 그려져야 한다 — 끊김 안내 띠가 그룹 연결 상태를 받는다.
export default function WorkspaceHeader({
  workspace,
  searchSlotRef,
}: {
  workspace: WorkspaceDetail;
  // [집보기] 오른쪽 장소 검색 자리 (지도가 있는 화면이 채운다)
  searchSlotRef?: (el: HTMLDivElement | null) => void;
}) {
  const { connected } = useWorkspaceSocket();
  const onTour = useMatch('/workspaces/:workspaceId/tour/*') !== null;

  return (
    <>
      <header className="site-header">
        <div className="site-header__start">
          <nav className="site-header__nav">
            {/* 그룹 밖 동네 찾기(/)로 간다. 앱 안에서 가는 것이라 메인이 다시 그룹으로 돌려보내지 않는다. */}
            <NavLink to="/" end className="site-header__nav-link" aria-label="동네 둘러보기">
              동네<span className="site-header__nav-more">둘러보기</span>
            </NavLink>
            <NavLink
              to={`/workspaces/${workspace.id}/search`}
              className={({ isActive }) =>
                `site-header__nav-link${isActive ? ' is-active' : ''}`
              }
            >
              함께 찾기
            </NavLink>
            <NavLink
              to={`/workspaces/${workspace.id}/candidates`}
              className={({ isActive }) =>
                `site-header__nav-link${isActive ? ' is-active' : ''}`
              }
            >
              후보지
            </NavLink>
            <NavLink
              to={`/workspaces/${workspace.id}/tour/ready`}
              className={({ isActive }) =>
                `site-header__nav-link${isActive || onTour ? ' is-active' : ''}`
              }
            >
              집보기
            </NavLink>
          </nav>
          <div ref={searchSlotRef} className="site-header__search" />
        </div>

        {/* 그룹 안에서는 로고도 그룹 홈(함께 찾기 · 왼쪽에 그룹 대화)으로 간다. 동네 찾기(/)는 그룹 밖 화면이다. */}
        <Link to={`/workspaces/${workspace.id}/search`} className="site-header__logo" title="함께 찾기로 가기">
          <HomeIcon />
          <span>zipfit</span>
        </Link>

        <div className="workspace-header__meta">
          <span className="workspace-header__links">
            <MemberLinks />
          </span>
          <NotificationBell />
          <ProfileMenu />
        </div>
      </header>
      <ConnectionBanner workspaceConnected={connected} />
    </>
  );
}
