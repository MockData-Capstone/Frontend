import { NavLink, useMatch } from 'react-router-dom';

// 상단바 왼쪽 [함께 찾기 | 후보지 | 집보기]. 함께 찾기는 그룹 홈(06)으로, 집보기는 집보기 준비(TOUR-10)로 가고,
// 집보기는 실시간 집보기 시청(17)에서도 켜져 보인다. 그룹 상단바와 내 그룹 목록 상단바가 함께 쓴다.
export default function GroupTabs({ workspaceId }: { workspaceId: number }) {
  const onTour = useMatch('/workspaces/:workspaceId/tour/*') !== null;

  return (
    <nav className="site-header__nav">
      <NavLink
        to={`/workspaces/${workspaceId}/search`}
        className={({ isActive }) => `site-header__nav-link${isActive ? ' is-active' : ''}`}
      >
        함께 찾기
      </NavLink>
      <NavLink
        to={`/workspaces/${workspaceId}/candidates`}
        className={({ isActive }) => `site-header__nav-link${isActive ? ' is-active' : ''}`}
      >
        후보지
      </NavLink>
      <NavLink
        to={`/workspaces/${workspaceId}/tour/ready`}
        className={({ isActive }) => `site-header__nav-link${isActive || onTour ? ' is-active' : ''}`}
      >
        집보기
      </NavLink>
    </nav>
  );
}
