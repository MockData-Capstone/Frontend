import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useHeaderSearchSlot } from '../../app/providers/HeaderSearchSlotContext';
import { useAuth } from '../../app/providers/useAuth';
import { useWorkspace } from '../../app/providers/useWorkspace';
import { useWorkspaceMessages, useWorkspaceReconnect } from '../../app/providers/useWorkspaceSocket';
import Analyzing from '../../components/Analyzing';
import HeaderSearch from '../../components/HeaderSearch';
import MapView, { type RoadviewTarget } from '../../components/Map';
import { useAnalyzingRefresh } from '../../hooks/useAnalyzingRefresh';
import { useRoadviewAccess } from '../../hooks/useRoadviewAccess';
import { getErrorMessage } from '../../lib/authApi';
import {
  getCandidate,
  getCandidates,
  removeCandidate,
  renameCandidate,
} from '../../lib/candidateApi';
import { vehicleBasis, vehicleVerdict } from '../../lib/roadview';
import type { Candidate, CandidateRemovedData } from '../../types';
import {
  badgeNumber,
  formatMeters,
  formatPercent,
  gradeLabel,
  isHouseCandidate,
  noiseLabel,
  sunlightLabel,
  toMarkers,
  vehicleLabel,
} from './format';
import ListingSearchDialog from './ListingSearchDialog';
import RemoveCandidateDialog from './RemoveCandidateDialog';
import { applyCandidateMessage, isCandidateMessage } from './realtime';
import './CandidateDetail.css';

const NAME_MAX_LENGTH = 50; // Backend Candidate.NAME_MAX_LENGTH

// 다른 후보지로 이동하면 key로 다시 마운트해 이름 수정 중이던 상태 등을 버린다.
export default function CandidateDetailPage() {
  const { candidateId } = useParams<{ candidateId: string }>();
  return <CandidateDetail key={candidateId} candidateId={Number(candidateId)} />;
}

// 그룹 홈에서 후보지를 누르면 페이지를 옮기지 않고 팝업으로 띄운다. 팝업일 때는 목록 링크 대신 닫기를 부른 쪽에 맡긴다.
export interface CandidateDetailModalProps {
  onClose: () => void;
  // 지도 마커로 다른 후보지를 고름
  onSelect: (candidateId: number) => void;
}

// 15 후보지 상세·입지 분석 (UI v0.4 §6). 경사 그래프·도보 시간은 API에 값이 없어 넣지 않았다.
export function CandidateDetail({ candidateId, modal }: { candidateId: number; modal?: CandidateDetailModalProps }) {
  const { workspace } = useWorkspace();
  const { me } = useAuth();
  const navigate = useNavigate();
  const listPath = `/workspaces/${workspace.id}/candidates`;

  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [all, setAll] = useState<Candidate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // 보고 있는 후보지를 다른 멤버가 제외했다.
  const [removed, setRemoved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // 지역 후보지의 [매물 검색] 창
  const [listingOpen, setListingOpen] = useState(false);
  const [roadviewAt, setRoadviewAt] = useState<RoadviewTarget | null>(null);
  const [roadviewOpen, setRoadviewOpen] = useState(false);
  // 상단바 장소 검색으로 고른 곳 (지도를 옮긴다)
  const [focus, setFocus] = useState<{ latitude: number; longitude: number } | null>(null);
  const searchSlot = useHeaderSearchSlot();

  useEffect(() => {
    let cancelled = false;
    // 목록은 배지 번호(1·2·3)와 지도의 다른 후보지 마커에 쓴다.
    Promise.all([getCandidate(candidateId), getCandidates(workspace.id)])
      .then(([detail, list]) => {
        if (cancelled) return;
        setCandidate(detail);
        setAll(list);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, '후보지 정보를 불러오지 못했어요.'));
      });
    return () => {
      cancelled = true;
    };
  }, [candidateId, workspace.id]);

  // 다른 멤버의 이름 수정·제외·투표와 새 후보지를 바로 반영한다(지도 마커·배지 번호도 같이 바뀐다).
  useWorkspaceMessages((message) => {
    if (!isCandidateMessage(message)) return;
    const meId = me?.id ?? null;
    setAll((list) => applyCandidateMessage(list, message, meId));
    // 내가 [후보지 삭제]를 누른 중이면(busy) 곧 목록으로 가므로 안내를 띄우지 않는다.
    if (
      message.type === 'CANDIDATE_REMOVED' &&
      (message.data as CandidateRemovedData).candidateId === candidateId &&
      !busy
    ) {
      setRemoved(true);
      return;
    }
    // 이 후보지에 대한 이름 수정·투표만 바뀌고, 다른 후보지 통지면 그대로 둔다.
    setCandidate(
      (current) =>
        current &&
        (applyCandidateMessage([current], message, meId).find(
          (c) => c.candidateId === current.candidateId,
        ) ??
          current),
    );
  });

  // 연결이 끊긴 동안 놓친 통지가 있을 수 있어 다시 붙으면 새로 불러온다. 목록과 상세는 같은 응답(CandidateResponse)이라
  // 목록 하나로 둘 다 맞추고, 목록에 이 후보지가 없으면 그사이 다른 멤버가 제외한 것이다.
  useWorkspaceReconnect(() => {
    getCandidates(workspace.id)
      .then((list) => {
        setAll(list);
        const latest = list.find((c) => c.candidateId === candidateId);
        if (latest) {
          setCandidate(latest);
          setError(null);
        } else if (candidate && !busy) {
          setRemoved(true);
        }
      })
      .catch(() => {});
  });

  // 막 추가한 후보지는 입지 분석 결과가 그룹 연결로 온다. 통지를 놓쳐도 결과가 뜨도록 분석 중에는 다시 불러온다.
  useAnalyzingRefresh(Boolean(candidate?.location.analyzing), () => {
    getCandidate(candidateId)
      .then((latest) => setCandidate((current) => (current ? { ...current, location: latest.location } : latest)))
      .catch(() => {});
  });

  const markers = useMemo(() => toMarkers(all), [all]);
  // 상세를 열면 이 후보지를 지도 정가운데에 둔다. 상단바 장소 검색으로 고른 곳이 있으면 그쪽이 먼저다
  const candidateLat = candidate?.latitude ?? null;
  const candidateLng = candidate?.longitude ?? null;
  const mapFocus = useMemo(
    () => focus ?? (candidateLat !== null && candidateLng !== null ? { latitude: candidateLat, longitude: candidateLng } : null),
    [focus, candidateLat, candidateLng],
  );
  const roadviewStates = useRoadviewAccess(
    candidate ? [{ id: candidate.candidateId, latitude: candidate.latitude, longitude: candidate.longitude }] : [],
  );

  if (removed) {
    return (
      <div className="candidate-detail">
        <p className="candidate-detail__hint">다른 멤버가 이 후보지를 삭제했어요.</p>
        {modal ? (
          <button type="button" className="button button--secondary" onClick={modal.onClose}>
            닫기
          </button>
        ) : (
          <Link to={listPath} className="button button--secondary">
            후보지 목록으로
          </Link>
        )}
      </div>
    );
  }

  if (error) {
    return (
      <div className="candidate-detail">
        <p className="candidate-detail__error">{error}</p>
        {modal ? (
          <button type="button" className="button button--secondary" onClick={modal.onClose}>
            닫기
          </button>
        ) : (
          <Link to={listPath} className="button button--secondary">
            후보지 목록으로
          </Link>
        )}
      </div>
    );
  }

  if (!candidate) {
    return (
      <div className="candidate-detail">
        <p className="candidate-detail__hint">불러오는 중...</p>
      </div>
    );
  }

  const index = all.findIndex((c) => c.candidateId === candidate.candidateId);
  // 이름 기본값이 장소명이라, 이름을 바꿨을 때만 원래 장소명을 붙인다.
  const subtitle = [
    index >= 0 ? `${badgeNumber(index)}번 후보지` : null,
    candidate.placeName !== candidate.name ? candidate.placeName : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const { slope, vehicleAccess, sunlight = null, noise = null, analyzing = false } = candidate.location;
  const roadviewState = roadviewStates[candidate.candidateId] ?? 'checking';
  const verdict = vehicleVerdict(vehicleAccess, roadviewState);
  const basis = vehicleBasis(verdict);
  const alleyWidth = vehicleAccess?.widthMeters ?? null;
  // 로드뷰 단추는 열고 닫기를 오간다. 열 때는 후보지 쪽을 바라보게 연다.
  const toggleRoadview = () =>
    setRoadviewAt(
      roadviewOpen ? null : { latitude: candidate.latitude, longitude: candidate.longitude, name: candidate.name },
    );

  const startEditing = () => {
    setNameDraft(candidate.name);
    setActionError(null);
    setEditing(true);
  };

  const handleRename = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = nameDraft.trim();
    if (!name) return;
    if (name === candidate.name) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      setCandidate(await renameCandidate(candidate.candidateId, name));
      setEditing(false);
    } catch (err) {
      setActionError(getErrorMessage(err, '이름을 바꾸지 못했어요.'));
    } finally {
      setBusy(false);
    }
  };


  const handleRemove = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await removeCandidate(candidate.candidateId);
      if (modal) modal.onClose();
      else navigate(listPath, { replace: true });
    } catch (err) {
      setActionError(getErrorMessage(err, '후보지를 삭제하지 못했어요.'));
      setConfirmRemove(false);
      setBusy(false);
    }
  };
  const number = badgeNumber(Math.max(0, all.findIndex((c) => c.candidateId === candidate.candidateId)));

  return (
    <div className="candidate-detail">
      {/* 지도 아래 버튼까지 내려가지 않아도 목록으로 돌아갈 수 있게 맨 위에도 둔다. 팝업이면 팝업 틀의 닫기 단추를 쓴다 */}
      {!modal && (
        <Link to={listPath} className="candidate-detail__back">
          ← 후보지 목록
        </Link>
      )}
      <div className="candidate-detail__heading">
        {editing ? (
          <form className="candidate-detail__rename" onSubmit={handleRename}>
            <input
              className="candidate-detail__rename-input"
              aria-label="후보지 이름"
              value={nameDraft}
              maxLength={NAME_MAX_LENGTH}
              onChange={(e) => setNameDraft(e.target.value)}
              disabled={busy}
              autoFocus
            />
            <button
              type="submit"
              className="button button--primary"
              disabled={busy || !nameDraft.trim()}
            >
              저장
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setEditing(false)}
              disabled={busy}
            >
              취소
            </button>
          </form>
        ) : (
          <h1 className="candidate-detail__title">
            {candidate.name}
            {isHouseCandidate(candidate) && <span className="house-tag">집</span>}
          </h1>
        )}
        {subtitle && <p className="candidate-detail__subtitle">{subtitle}</p>}
      </div>

      {actionError && <p className="candidate-detail__error">{actionError}</p>}

      {searchSlot &&
        !modal &&
        createPortal(
          <HeaderSearch onSelect={(place) => setFocus({ latitude: place.latitude, longitude: place.longitude })} />,
          searchSlot,
        )}
      <div className="candidate-detail__columns">
        <section>
          <div className="candidate-detail__map">
            <MapView
              markers={markers}
              activeId={candidate.candidateId}
              focus={mapFocus}
              onMarkerClick={(id) => {
                if (id === candidate.candidateId) return;
                if (modal) modal.onSelect(id);
                else navigate(`${listPath}/${id}`);
              }}
              roadviewAt={roadviewAt}
              onRoadviewChange={(open) => {
                setRoadviewOpen(open);
                if (!open) setRoadviewAt(null);
              }}
              controls
            />
          </div>
          <div className="candidate-detail__map-actions">
            <button
              type="button"
              className={`button ${roadviewOpen ? 'button--primary' : 'button--secondary'}`}
              aria-pressed={roadviewOpen}
              onClick={toggleRoadview}
            >
              {roadviewOpen ? '로드뷰 닫기' : '로드뷰 보기'}
            </button>
            {!modal && (
              <Link to={listPath} className="button button--secondary">
                후보지 목록
              </Link>
            )}
          </div>
        </section>

        <section>
          <div className="candidate-detail__card">
            <div className="candidate-detail__card-body">
              <h2 className="candidate-detail__card-title">목적지까지 걷는 길</h2>
              {analyzing && !slope ? (
                <Analyzing label="경사도 분석 중" />
              ) : slope && slope.averagePercent !== null ? (
                <div className="analyzing-reveal">
                  {slope.destination && (
                    <p className="candidate-detail__destination">{slope.destination}</p>
                  )}
                  <div className="candidate-detail__numbers">
                    <div>
                      <p className="candidate-detail__number-label">평균 경사</p>
                      <p className="candidate-detail__number">
                        {formatPercent(slope.averagePercent)}
                      </p>
                    </div>
                    {slope.maxPercent !== null && (
                      <div>
                        <p className="candidate-detail__number-label">최대 경사</p>
                        <p className="candidate-detail__number">{formatPercent(slope.maxPercent)}</p>
                      </div>
                    )}
                  </div>
                  {slope.grade && (
                    <span className="candidate-detail__grade">{gradeLabel(slope.grade)}</span>
                  )}
                  <SlopeGauge average={slope.averagePercent} max={slope.maxPercent} />
                  {slope.estimated && (
                    <p className="candidate-detail__estimated">추정치 — 현장 확인 필요</p>
                  )}
                </div>
              ) : (
                <p className="candidate-detail__empty">경로 정보 없음</p>
              )}

              <h3 className="candidate-detail__section-title">차량 진입</h3>
              {analyzing && !vehicleAccess ? (
                <Analyzing label="차량 진입 분석 중" />
              ) : (
                <div className="analyzing-reveal">
                  <div className="candidate-detail__numbers">
                    <div>
                      <p className="candidate-detail__number-label">판정</p>
                      <p className={`candidate-detail__vehicle is-${verdict.access.toLowerCase()}`}>
                        {roadviewState === 'checking' && verdict.stage === 'NONE' ? '확인 중' : vehicleLabel(verdict.access)}
                      </p>
                      {basis && <p className="candidate-detail__basis">{basis}</p>}
                    </div>
                    <div>
                      <p className="candidate-detail__number-label">골목 폭</p>
                      <p className="candidate-detail__number">{alleyWidth !== null ? formatMeters(alleyWidth) : '—'}</p>
                      <p className="candidate-detail__basis">
                        {alleyWidth !== null
                          ? '큰길에서 가장 좁은 곳'
                          : verdict.stage === 'PARCEL'
                            ? '토지 정보로 판정해 폭은 계산하지 않음'
                            : verdict.stage === 'AERIAL'
                              ? 'VLM이 판정해 폭은 계산하지 않음'
                              : '건물 자료 밖이라 계산 못 함'}
                      </p>
                    </div>
                  </div>
                  {verdict.stage !== 'VLM' && <p className="candidate-detail__estimated">추정치 — 현장 확인 필요</p>}
                </div>
              )}

              {/* LOC-04 일조·소음: 백엔드가 추정해 둔 값 (항상 추정치) */}
              <h3 className="candidate-detail__section-title">일조 · 소음</h3>
              <div className="candidate-detail__numbers">
                <div>
                  <p className="candidate-detail__number-label">일조 (동지 기준)</p>
                  {analyzing && !sunlight ? (
                    <Analyzing />
                  ) : sunlight ? (
                    <div className="analyzing-reveal">
                      <p className={`candidate-detail__level is-sun-${sunlight.grade.toLowerCase()}`}>
                        {sunlightLabel(sunlight.grade)}
                      </p>
                      <p className="candidate-detail__basis">{sunlight.message}</p>
                    </div>
                  ) : (
                    <p className="candidate-detail__empty">정보 없음</p>
                  )}
                </div>
                <div>
                  <p className="candidate-detail__number-label">소음 위험</p>
                  {analyzing && !noise ? (
                    <Analyzing />
                  ) : noise ? (
                    <div className="analyzing-reveal">
                      <p className={`candidate-detail__level is-noise-${noise.grade.toLowerCase()}`}>
                        {noiseLabel(noise.grade)}
                      </p>
                      <p className="candidate-detail__basis">
                        {noise.warnings.length > 0 ? `주의할 곳 ${noise.warnings.length}곳` : '주변에 큰 소음원 없음'}
                      </p>
                    </div>
                  ) : (
                    <p className="candidate-detail__empty">정보 없음</p>
                  )}
                </div>
              </div>
              {noise && noise.warnings.length > 0 && (
                <ul className="candidate-detail__warnings">
                  {noise.warnings.map((w) => (
                    <li key={`${w.source}-${w.name ?? w.count}`} className={`is-${w.level.toLowerCase()}`}>
                      {w.message}
                    </li>
                  ))}
                </ul>
              )}
              {(sunlight || noise) && <p className="candidate-detail__estimated">추정치 — 현장 확인 필요</p>}
            </div>

            <div className="candidate-detail__card-actions">
              {/* 주소로 가져온 집은 바로 집보기, 동 단위 지역은 그 동의 매물 검색 */}
              {isHouseCandidate(candidate) ? (
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => navigate(`/workspaces/${workspace.id}/tour/ready?candidateId=${candidate.candidateId}`)}
                >
                  집보기
                </button>
              ) : (
                <button
                  type="button"
                  className="button button--primary"
                  aria-haspopup="dialog"
                  onClick={() => setListingOpen(true)}
                >
                  매물 검색
                </button>
              )}
              <button
                type="button"
                className="button button--secondary"
                onClick={startEditing}
                disabled={editing || busy}
              >
                이름 수정
              </button>
              <button
                type="button"
                className="button button--outline-danger"
                onClick={() => setConfirmRemove(true)}
                disabled={busy}
              >
                후보지 삭제
              </button>
            </div>
          </div>
        </section>
      </div>
      <RemoveCandidateDialog
        candidate={confirmRemove ? candidate : null}
        number={number}
        busy={busy}
        onConfirm={() => void handleRemove()}
        onClose={() => setConfirmRemove(false)}
      />
      <ListingSearchDialog
        workspaceId={workspace.id}
        candidate={listingOpen ? candidate : null}
        onClose={() => setListingOpen(false)}
      />
    </div>
  );
}

// 평균·최대 경사를 등급 구간(완만 5% · 보통 8.3% · 가파름) 위에 표시한다
function SlopeGauge({ average, max }: { average: number; max: number | null }) {
  const scale = 12;
  const pos = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  return (
    <div className="slope-gauge" aria-hidden="true">
      <p className="slope-gauge__title">경사 구간</p>
      <div className="slope-gauge__bar">
        <span className="slope-gauge__zone slope-gauge__zone--gentle" style={{ width: pos(5) }} />
        <span className="slope-gauge__zone slope-gauge__zone--moderate" style={{ width: `calc(${pos(8.3)} - ${pos(5)})` }} />
        <span className="slope-gauge__zone slope-gauge__zone--steep" />
        <span className="slope-gauge__mark" style={{ left: pos(average) }} />
        {max !== null && <span className="slope-gauge__mark slope-gauge__mark--max" style={{ left: pos(max) }} />}
      </div>
      <div className="slope-gauge__legend">
        <span>완만 ~5%</span>
        <span>보통 ~8.3%</span>
        <span>가파름</span>
      </div>
      <p className="slope-gauge__keys">● 평균 · ◆ 최대</p>
    </div>
  );
}
