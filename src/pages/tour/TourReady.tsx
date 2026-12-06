import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/providers/useAuth';
import { useWorkspace } from '../../app/providers/useWorkspace';
import Dialog from '../../components/Dialog';
import LoadState from '../../components/LoadState';
import { TourInProgressBanner } from '../../components/Tour';
import { useTourStatus } from '../../hooks/useTourStatus';
import type { Tour } from '../../types';
import { badgeNumber } from '../candidates/format';
import { useWorkspaceCandidates } from '../search/useWorkspaceCandidates';
import { buildChecklist } from './checklist';
import TourChecklist from './TourChecklist';
// 후보지 고르기(.candidate-picker)는 조건 확정 화면의 것을 그대로 쓴다.
import '../Conditions.css';
import './Tour.css';

// TOUR-10 집보기 준비 (미니게임 대신). 볼 후보지를 고르고 현장에서 확인할 것을 본 뒤, 현장에 가는 멤버가 호스트로 시작한다.
// 시작하면 송출 화면(24)으로 가서 카메라 권한을 받은 뒤 시작 API를 부른다. 진행 중인 집보기가 있으면 시작할 수 없다.
// 투어를 시작하면 녹화도 함께 시작되므로(TOUR-07) 시작 전에 확인 창으로 알린다.
export default function TourReady() {
  const { workspace } = useWorkspace();
  const { me } = useAuth();
  const meId = me?.id ?? null;
  const [searchParams] = useSearchParams();
  const { tour } = useTourStatus(workspace.id);
  // [다시 시도]는 후보지 영역을 새로 그려 목록을 다시 불러온다.
  const [attempt, setAttempt] = useState(0);

  return (
    <>
      <TourInProgressBanner workspaceId={workspace.id} meId={meId} tour={tour} />
      <div className="tour-ready">
        <div className="tour-ready__heading">
          <h1 className="tour-ready__title">집보기 준비</h1>
          <p className="tour-ready__subtitle">
            볼 후보지와 현장에서 확인할 것을 정하고, 갈 사람이 시작해요. 다른 멤버는 실시간 영상으로 함께 봐요.
          </p>
        </div>
        <div className="tour-ready__columns">
          <TourReadyForm
            key={attempt}
            workspaceId={workspace.id}
            meId={meId}
            requestedId={Number(searchParams.get('candidateId')) || null}
            tour={tour}
            onRetry={() => setAttempt((value) => value + 1)}
          />
          <TourReadyGuide />
        </div>
      </div>
    </>
  );
}

// 볼 후보지 고르기 → 그 후보지의 확인 목록 → [호스트로 집보기 시작]. 첫 선택은 ?candidateId=, 없으면 1번.
// 고른 후보지는 멤버마다 따로이고 서버에 저장하지 않는다 (시작할 때 송출 화면에 넘긴다).
function TourReadyForm({
  workspaceId,
  meId,
  requestedId,
  tour,
  onRetry,
}: {
  workspaceId: number;
  meId: number | null;
  requestedId: number | null;
  // undefined: 확인 중, null: 진행 중인 집보기 없음
  tour: Tour | null | undefined;
  onRetry: () => void;
}) {
  const navigate = useNavigate();
  const { candidates, error } = useWorkspaceCandidates(workspaceId, meId);
  const [selected, setSelected] = useState<number | null>(requestedId);
  const [confirming, setConfirming] = useState(false);

  if (error) {
    return (
      <section className="tour-ready__card">
        <LoadState status="error" onRetry={onRetry} />
      </section>
    );
  }
  if (candidates === null) {
    return (
      <section className="tour-ready__card">
        <LoadState status="loading" />
      </section>
    );
  }

  // 고른 후보지가 그사이 지워졌거나 주소의 후보지가 없으면 1번을 고른 것으로 본다.
  const index = Math.max(0, candidates.findIndex((c) => c.candidateId === selected));
  const candidate = candidates.at(index) ?? null;
  const items = candidate ? buildChecklist(candidate.location) : [];

  const start = () => {
    if (candidate) navigate(`/workspaces/${workspaceId}/tour/broadcast?candidateId=${candidate.candidateId}`);
  };

  return (
    <section className="tour-ready__card">
      <p id="tour-ready-candidate" className="tour-ready__label">
        볼 후보지
      </p>
      {candidate ? (
        <>
          <div className="candidate-picker" role="radiogroup" aria-labelledby="tour-ready-candidate">
            {candidates.map((c, i) => {
              const checked = c.candidateId === candidate.candidateId;
              return (
                <button
                  key={c.candidateId}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  className="candidate-picker__item"
                  onClick={() => setSelected(c.candidateId)}
                >
                  <span className={`letter-badge${checked ? ' letter-badge--outline' : ''}`}>{badgeNumber(i)}</span>
                  {c.name}
                  <span className="candidate-picker__meta">
                    찬성 {c.votes.agreeCount} · 반대 {c.votes.disagreeCount}
                    {/* 모바일 폭에서는 줄바꿈을 막으려고 뺀다 */}
                    {c.votes.split && <span className="candidate-picker__split"> · 의견이 갈림</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="tour-ready__label">현장에서 확인할 것 · {items.length}개</p>
          <p className="tour-ready__label-hint">
            {badgeNumber(index)} · {candidate.name}의 입지 분석에서 추정치로 나온 항목이에요. 현장에서 직접 보고
            확인해요.
          </p>
          <TourChecklist items={items} variant="full" />
        </>
      ) : (
        <p className="notice">
          아직 후보지가 없어요. <Link to={`/workspaces/${workspaceId}/search`}>함께 찾기</Link>에서 추천 위치를 후보지로
          추가해 주세요.
        </p>
      )}
      <button
        type="button"
        className="button button--primary button--lg button--block tour-ready__start"
        disabled={!candidate || tour !== null}
        onClick={() => setConfirming(true)}
      >
        호스트로 집보기 시작
      </button>
      <p className="tour-ready__hint">
        {tour
          ? '진행 중인 집보기가 끝나면 시작할 수 있어요.'
          : '시작한 사람이 호스트가 되어 집 영상을 보내요. 휴대폰에서 시작하는 걸 권장해요.'}
      </p>
      <Dialog
        open={confirming}
        title="집보기를 시작할까요?"
        description="시작하면 녹화도 함께 시작돼요. 집보기가 끝날 때까지 녹화돼요."
        cancelLabel="취소"
        confirmLabel="시작"
        onConfirm={start}
        onClose={() => setConfirming(false)}
      />
    </section>
  );
}

function TourReadyGuide() {
  return (
    <aside className="tour-ready__card">
      <h2 className="tour-ready__side-title">집보기는 이렇게 진행돼요</h2>
      <ol className="tour-ready__steps">
        <li>볼 후보지를 골라요.</li>
        <li>현장에 가는 멤버가 [호스트로 집보기 시작]을 눌러 영상을 보내요.</li>
        <li>다른 멤버는 알림을 받고 영상과 확인 목록을 함께 봐요.</li>
        <li>끝나면 본 후보지 상세로 돌아와요.</li>
      </ol>
      <p className="tour-ready__info">혼자여도 시작할 수 있어요. 집보기는 시작부터 끝까지 녹화돼요.</p>
    </aside>
  );
}
