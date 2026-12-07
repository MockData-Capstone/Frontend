import { Link } from 'react-router-dom';
import { useAuth } from '../app/providers/useAuth';
import { useWorkspace } from '../app/providers/useWorkspace';
import Header from '../components/Header';
import PolicyFooter from '../components/PolicyFooter';
import './Group.css';

// 없는 주소 안내. 시안에 없는 화면이라 초대 오류(07-08)와 같은 카드를 그대로 쓴다.
// 자동으로 다른 곳에 보내지 않는다 — 주소가 틀렸다는 걸 알 수 있어야 한다.
function NotFoundCard({ to, state, label }: { to: string; state?: unknown; label: string }) {
  return (
    <main className="group-page">
      <section className="group-card group-card--narrow">
        <h1 className="group-card__name">페이지를 찾을 수 없어요</h1>
        <p className="group-card__desc">주소가 잘못됐거나 사라진 페이지예요.</p>
        <Link to={to} state={state} className="button button--primary group-card__submit">
          {label}
        </Link>
      </section>
    </main>
  );
}

export default function NotFound() {
  const { accessToken } = useAuth();
  return (
    <div className="page page--group">
      <Header />
      {/* 로고와 같다: 로그인했으면 마지막으로 있던 그룹으로, 아니면 동네 찾기로 */}
      <NotFoundCard to="/" state={accessToken ? { toRecentGroup: true } : undefined} label="메인으로 가기" />
      <PolicyFooter />
    </div>
  );
}

// 그룹 안의 없는 주소. 상단바는 그룹 틀(WorkspaceLayout)이 그린다.
export function WorkspaceNotFound() {
  const { workspace } = useWorkspace();
  return <NotFoundCard to={`/workspaces/${workspace.id}/search`} label="함께 찾기로 가기" />;
}
