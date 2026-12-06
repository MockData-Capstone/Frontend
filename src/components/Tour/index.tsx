import { Link } from 'react-router-dom';
import { useTourStatus } from '../../hooks/useTourStatus';
import type { Tour } from '../../types';
import './Tour.css';

// 진행 중인 집보기 안내 띠 (UI 결정): 다른 멤버가 호스트면 참여하는 길, 내가 지금 호스트면 송출 화면으로 돌아가는 길.
// 투어가 시작돼도 자동으로 옮기지 않고 여기서 들어오게 한다. 진행 중인 집보기가 없으면 아무것도 그리지 않는다.
// 호스트를 넘기면(TOUR-11) 넘겨받은 멤버 기준으로 바뀐다.
export default function TourBanner({ workspaceId, meId }: { workspaceId: number; meId: number | null }) {
  const { tour } = useTourStatus(workspaceId);
  return <TourInProgressBanner workspaceId={workspaceId} meId={meId} tour={tour} />;
}

// 투어 상태를 이미 가진 화면(집보기 준비)이 같은 안내를 그릴 때 쓴다.
export function TourInProgressBanner({
  workspaceId,
  meId,
  tour,
}: {
  workspaceId: number;
  meId: number | null;
  tour: Tour | null | undefined;
}) {
  if (!tour) return null;
  const mine = tour.host.userId === meId;
  return (
    <div className="tour-banner">
      <div className="tour-banner__box">
        <p className="tour-banner__text">
          {mine ? '집보기를 송출하고 있어요.' : `${tour.host.nickname} 님이 집보기 중이에요.`}
        </p>
        <Link
          to={`/workspaces/${workspaceId}/${mine ? 'tour/broadcast' : 'tour'}`}
          className="button button--primary"
        >
          {mine ? '송출 화면으로' : '집보기 참여'}
        </Link>
      </div>
    </div>
  );
}
