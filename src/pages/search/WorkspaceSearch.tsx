import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useHeaderSearchSlot } from '../../app/providers/HeaderSearchSlotContext';
import { useAuth } from '../../app/providers/useAuth';
import { useWorkspace } from '../../app/providers/useWorkspace';
import GroupMembers from '../../components/GroupMembers';
import { useWorkspaceMessages } from '../../app/providers/useWorkspaceSocket';
import Analyzing from '../../components/Analyzing';
import { ChatComposer, ChatMessageList } from '../../components/Chat';
import ComparisonModal from '../../components/Comparison';
import ConditionChips from '../../components/ConditionChips';
import GroupSelect from '../../components/GroupSelect';
import MapView, { type MapArea, type MapDot, type MapLabel, type MapMarker } from '../../components/Map';
import HeaderSearch from '../../components/HeaderSearch';
import { useToast } from '../../components/Toast/useToast';
import VoteModal from '../../components/Vote';
import { useChat } from '../../hooks/useChat';
import { useGroupConditions } from '../../hooks/useGroupConditions';
import { useRoadviewAccess } from '../../hooks/useRoadviewAccess';
import { getErrorMessage } from '../../lib/authApi';
import { removeCandidate } from '../../lib/candidateApi';
import { dealDotLabel, dealPrice, isDongRecommendation } from '../../lib/rentDealApi';
import { acceptSuggestion, applyChanges, conditionChanges, getSuggestions, savedConditionChanges, talkedSince, withGroupCondition } from '../../lib/conditionApi';
import { POLICY_DOCS } from '../../lib/policy';
import { vehicleVerdict, vehicleVerdictSummary } from '../../lib/roadview';
import type { Candidate } from '../../types';
import type { RentDongStat, Suggestion } from '../../types/search';
import { badgeNumber, isHouseCandidate, recommendationNumbers, slopeSummary, toMarkers } from '../candidates/format';
import CandidateDetailModal from '../candidates/CandidateDetailModal';
import { useHouseGroups } from './useHouseGroups';
import RemoveCandidateDialog from '../candidates/RemoveCandidateDialog';
import AiFeed from './AiFeed';
import AnalysisDoneDialog from './AnalysisDoneDialog';
import ConditionBox from './ConditionBox';
import RentDealPanel from './RentDealPanel';
import { useRecommendations } from './useRecommendations';
import { useCandidateDeals } from './useCandidateDeals';
import { useDongAreas } from './useDongAreas';
import { useRentDeals } from './useRentDeals';
import { useWorkspaceCandidates } from './useWorkspaceCandidates';
import AddressLookupCard from './AddressLookupCard';
import type { PlaceResult } from '../../lib/kakaoMap';
import '../candidates/CandidateList.css';
import './WorkspaceSearch.css';

export type GroupTab = 'chat' | 'candidates' | 'ai';

// 06 그룹 홈 (UI v0.4.3). 왼쪽 패널은 [대화 | 후보지 N | ZIPFIT AI] 탭, 가운데는 지도, 오른쪽 위에 저장한 후보지 카드.
// - 대화(06): 멤버 대화 · 대화에서 논의 중인 조건 · [대화 분석하기] · 입력창 (CHAT-01·02, REC-01)
// - 후보지(08): 후보지 카드(평균 경사·차량 진입·투표) · [후보지 비교] [투표하기] [조건 검토·확정] (CAND, VOTE, CMP)
// - ZIPFIT AI(06-A): 공유 분석 결과 — 추출 조건 · 추천 이유 · 추가 제안 (REC-01~03)
// 상단 조건 칩은 그룹 조건(COND-01)을 바로 고친다. 분석이 끝나면 완료 팝업(06-B)을 띄운다.
export default function WorkspaceSearch({ tab: routeTab }: { tab?: 'candidates' }) {
  const { workspace } = useWorkspace();
  const { me } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  // 후보지 상세의 [후보지에서 보기]로 오면 그 후보지를 선택해 둔다
  const focusId = (location.state as { focus?: number } | null)?.focus ?? null;
  const tab: GroupTab = routeTab ?? (params.get('tab') === 'ai' ? 'ai' : 'chat');
  const meId = me?.id ?? null;
  const chat = useChat(workspace.id, meId);
  const [tourPanelHost, setTourPanelHost] = useState<HTMLDivElement | null>(null);
  const conditions = useGroupConditions(workspace.id);
  const { candidates, error: candidatesError, drop } = useWorkspaceCandidates(workspace.id, meId);
  // 비교표는 후보지 2곳부터 만든다(백엔드 409 NOT_ENOUGH_CANDIDATES, CMP-01)
  const canCompare = (candidates?.length ?? 0) >= 2;
  const recommendations = useRecommendations(workspace.id, candidates);
  // 주소로 추가한 집을 그 집이 속한 동의 지역 후보지 카드 안에 넣는다
  const houseGroups = useHouseGroups(candidates);
  // 차량 진입 1차 판단: 후보지 반경 안에 로드뷰가 있는지
  const roadviewStates = useRoadviewAccess(
    (candidates ?? []).map((c) => ({ id: c.candidateId, latitude: c.latitude, longitude: c.longitude })),
  );
  const vehicleText = (c: Candidate) => {
    const state = roadviewStates[c.candidateId] ?? 'checking';
    return vehicleVerdictSummary(vehicleVerdict(c.location.vehicleAccess, state), state);
  };
  // 지도 마커 id는 후보지 candidateId, 추천 위치 -recommendationId (둘이 겹치지 않게)
  const [activeMarker, setActiveMarker] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(focusId);
  const [focus, setFocus] = useState<{ latitude: number; longitude: number } | null>(null);
  // 상단바 검색에서 고른 집 주소(번지·건물·장소). 지도 위 카드로 경사·차량 진입을 보여 준다. 동 전체(지역)는 지도만 옮긴다.
  const [lookup, setLookup] = useState<PlaceResult | null>(null);
  const pin = useMemo(
    () => (lookup ? { latitude: lookup.latitude, longitude: lookup.longitude, name: lookup.name } : null),
    [lookup],
  );
  const [modal, setModal] = useState<'vote' | 'compare' | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [later, setLater] = useState<Suggestion['type'][]>([]);
  const [accepting, setAccepting] = useState<Suggestion['type'] | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  // 실거래 핀은 조건과 상관없이 처음부터 모두 찍는다(조건 밖은 흐리게). 체크를 끄면 조건에 맞는 거래만 남긴다.
  const [showAllDeals, setShowAllDeals] = useState(true);
  // 추천 카드를 눌러 연 집 정보 창. 첫 추천의 집 정보는 지도 핀용으로 자동으로 받지만 창은 누를 때만 연다
  const [dealsOpen, setDealsOpen] = useState(false);
  const [activeDeal, setActiveDeal] = useState<number | null>(null);
  // 로드뷰 창이 열려 있으면 지도 위 저장한 후보지 카드를 숨긴다(카드가 지도 밖에 겹쳐 있어 로드뷰 창을 덮는다).
  const [roadviewOpen, setRoadviewOpen] = useState(false);
  // 저장한 후보지 카드를 펼쳤는지. 접으면 제목 줄만 남는다. 후보지 상세의 [후보지에서 보기]로 오면 펼쳐서 보여 준다.
  const [savedOpen, setSavedOpen] = useState(() => focusId !== null || loadSavedOpen());
  // CAND-03 삭제 확인창을 띄운 후보지
  const [removeTarget, setRemoveTarget] = useState<Candidate | null>(null);
  // 후보지를 누르면 페이지를 옮기지 않고 상세를 팝업으로 띄운다
  const [detailId, setDetailId] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const watching = useRef(false);
  // 지도를 마커·동 경계에 맞추는 때: 처음 열 때, 내가 [대화 분석하기]를 눌러 끝났을 때, 내가 추천을 눌렀을 때.
  // 다른 멤버의 분석·후보지 변경은 마커만 바꾸고 내가 보던 지도 위치는 그대로 둔다.
  const [fitKey, setFitKey] = useState(0);
  const requestedByMe = useRef(false);
  const lookupCardRef = useRef<HTMLElement>(null);

  const base = `/workspaces/${workspace.id}`;
  const { analysis, items } = recommendations;
  // 추천 위치의 집 정보 (동 경계, 실거래가 점·목록, 매물 사이트 링크). 첫 추천 위치는 버튼 없이 바로 띄운다.
  // 후보지 상세에서 [후보지에서 보기]로 왔으면 그 후보지를 가리지 않게 자동으로 띄우지 않는다.
  const firstRecommendation = useMemo(
    () => (focusId === null ? (items.find((i) => i.latitude !== null && i.longitude !== null) ?? null) : null),
    [focusId, items],
  );
  // 상단 조건을 바꾸면(내가 저장, 다른 멤버의 확정·수정) 조건에 맞는 거래·매물 링크를 바로 다시 받는다 (REC-02).
  const rentDeals = useRentDeals(workspace.id, firstRecommendation, conditions.revision);
  // 후보지에 마우스를 올리면 그 후보지의 동 경계·실거래 핀을 지도에 그린다(지도는 옮기지 않는다).
  // 띄워 두면 추천 위치의 집 정보보다 앞서 지도에 그리고, 추천 위치의 [이 동네 집 정보 보기]를 누르면 지운다.
  const candidateDeals = useCandidateDeals(workspace.id, candidates, conditions.revision);
  const candidateTarget = candidateDeals.data ? candidateDeals.target : null;
  const mapDeals = candidateTarget ? candidateDeals.data : rentDeals.data;
  const inProgress = recommendations.requesting || analysis?.status === 'IN_PROGRESS';
  // 분석은 대화만 읽어서 그룹 조건을 모른다. 그룹 조건이 있으면 보증금·월세 등은 그룹 조건으로 보여 주고,
  // 그룹 조건을 정한 뒤 분석 전까지 나눈 대화가 있을 때만 대화 값을 바꿀 거리로 내놓는다.
  const groupCondition = conditions.confirmed ? conditions.current : null;
  const shownConditions = analysis?.conditions ? withGroupCondition(analysis.conditions, groupCondition) : null;
  const analysisChanges =
    groupCondition && conditions.confirmed && analysis?.conditions &&
    talkedSince(chat.messages, conditions.confirmed.updatedAt, analysis.requestedAt)
      ? conditionChanges(groupCondition, analysis.conditions, analysis.previousConditions)
      : [];

  // 분석을 지켜보던 중(진행 중을 본 뒤) 완료되면 06-B 팝업을 한 번 띄운다
  useEffect(() => {
    if (inProgress) watching.current = true;
    else if (watching.current && analysis?.status === 'COMPLETED') {
      watching.current = false;
      setDoneOpen(true);
      if (requestedByMe.current) {
        requestedByMe.current = false;
        setFitKey((k) => k + 1);
      }
    } else if (analysis?.status === 'FAILED') {
      watching.current = false;
      requestedByMe.current = false;
    }
  }, [inProgress, analysis?.status]);

  const loadSuggestions = () =>
    getSuggestions(workspace.id)
      .then(setSuggestions)
      .catch(() => {});
  useEffect(() => {
    void loadSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.id]);
  useWorkspaceMessages((message) => {
    if (['RECOMMENDATION_COMPLETED', 'CONDITION_SUGGESTION_ACCEPTED', 'CANDIDATE_ADDED', 'CANDIDATE_UPDATED', 'CANDIDATE_REMOVED'].includes(message.type)) {
      void loadSuggestions();
    }
  });

  // 후보지 1, 2, 3 … 다음 번호부터 아직 추가하지 않은 추천 위치 번호 (후보지와 추천은 마커 색으로만 구분)
  const recommendationNumber = useMemo(() => recommendationNumbers(items, candidates ?? []), [items, candidates]);
  const markers = useMemo<MapMarker[]>(
    () => [
      ...toMarkers(candidates ?? []),
      // 후보지로 추가한 추천 위치는 후보지 마커로 보이니 따로 그리지 않는다.
      ...items.flatMap((item): MapMarker[] =>
        !item.addedAsCandidate && item.latitude !== null && item.longitude !== null
          ? [
              {
                id: -item.recommendationId,
                label: recommendationNumber.get(item.recommendationId) ?? '',
                name: item.placeName,
                latitude: item.latitude,
                longitude: item.longitude,
                tone: 'muted',
              },
            ]
          : [],
      ),
    ],
    [candidates, items, recommendationNumber],
  );

  // 동 단위 추천은 모두 그 동 범위를 지도에 그린다. 마우스를 올린 후보지, 또는 집 정보를 보는 예전 역 단위 추천이 있으면
  // 그 범위도 그린다(같은 동은 한 번만, 후보지가 먼저). id는 그 후보지·추천 마커와 같아서 마커를 강조하면 경계도 강조된다.
  const dongAreas = useDongAreas(workspace.id, items);
  const shownStats = useMemo(() => {
    const list: { id: number; stat: RentDongStat }[] = [];
    if (candidateTarget) list.push(...(candidateDeals.data?.dongStats ?? []).map((stat) => ({ id: candidateTarget.candidateId, stat })));
    else if (rentDeals.target && !isDongRecommendation(rentDeals.target)) {
      const id = -rentDeals.target.recommendationId;
      list.push(...(rentDeals.data?.dongStats ?? []).map((stat) => ({ id, stat })));
    }
    list.push(...dongAreas.map(({ recommendationId, stat }) => ({ id: -recommendationId, stat })));
    const seen = new Set<string>();
    return list.filter(({ stat }) => !seen.has(stat.dong) && Boolean(seen.add(stat.dong)));
  }, [candidateTarget, candidateDeals.data, rentDeals.target, rentDeals.data, dongAreas]);
  const areas = useMemo<MapArea[]>(
    () =>
      shownStats.flatMap(({ id, stat }): MapArea[] =>
        stat.boundary && stat.boundary.length > 0 ? [{ id, rings: stat.boundary }] : [],
      ),
    [shownStats],
  );
  const dots = useMemo<MapDot[]>(
    () =>
      (mapDeals?.deals ?? []).flatMap((deal, i): MapDot[] =>
        candidateTarget || showAllDeals || deal.matchesCondition
          ? [
              {
                id: i + 1,
                latitude: deal.latitude,
                longitude: deal.longitude,
                label: dealDotLabel(deal),
                title: `${deal.name ?? deal.type} ${dealPrice(deal)}`,
                dim: !deal.matchesCondition,
              },
            ]
          : [],
      ),
    [mapDeals, candidateTarget, showAllDeals],
  );
  // 동 가운데 바로 아래에 동 이름만 붙인다. 시세는 목록에 있으니 지도에는 쓰지 않고,
  // 같은 이름의 마커(동 추천·후보지)가 이미 있으면 상자가 둘로 보이지 않게 라벨을 그리지 않는다.
  const dongLabels = useMemo<MapLabel[]>(() => {
    const markerNames = new Set(markers.map((m) => m.name));
    return shownStats.flatMap(({ stat }): MapLabel[] =>
      !markerNames.has(stat.dong) && stat.latitude !== null && stat.longitude !== null
        ? [{ id: stat.dong, latitude: stat.latitude, longitude: stat.longitude, title: stat.dong }]
        : [],
    );
  }, [shownStats, markers]);
  const loadDeals = (recommendationId: number) => {
    const item = items.find((i) => i.recommendationId === recommendationId);
    if (!item || item.latitude === null || item.longitude === null) return;
    setActiveDeal(null);
    setShowAllDeals(true);
    candidateDeals.clear();
    setFocus({ latitude: item.latitude, longitude: item.longitude });
    setFitKey((k) => k + 1);
    void rentDeals.load(item);
    setDealsOpen(true);
  };
  // 후보지를 고르면 그 위치를 지도 정가운데로 옮긴다
  const focusCandidate = (candidateId: number) => {
    const c = (candidates ?? []).find((x) => x.candidateId === candidateId);
    if (c) setFocus({ latitude: c.latitude, longitude: c.longitude });
  };
  const requestAnalysis = () => {
    requestedByMe.current = true;
    void recommendations.requestAnalysis();
  };
  // 새 탭으로 열기(Ctrl·가운데 단추)는 그대로 두고, 그냥 누르면 팝업으로 연다
  const openDetail = (e: ReactMouseEvent, candidateId: number) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setDetailId(candidateId);
  };
  const closeDeals = () => {
    rentDeals.close();
    setActiveDeal(null);
    setDealsOpen(false);
  };

  // 떠날 때는 지금 강조된 게 자기일 때만 지운다. 후보지(id > 0)면 그 후보지의 동 경계·실거래 핀을 띄운다.
  const hover = (id: number, hovering: boolean) => {
    setActiveMarker((current) => (hovering ? id : current === id ? null : current));
    if (id > 0) {
      if (hovering && candidateDeals.target?.candidateId !== id) setActiveDeal(null);
      candidateDeals.preview(hovering ? id : null);
    }
  };

  const setSavedCardOpen = (open: boolean) => {
    setSavedOpen(open);
    saveSavedOpen(open);
  };

  const accept = async (type: Suggestion['type']) => {
    setAccepting(type);
    try {
      // 조건을 확정한 그룹은 수락하는 즉시 그룹 조건이 바뀐다. 확정 전이면 초안에만 들어간다.
      const wasConfirmed = conditions.confirmed !== null;
      setSuggestions(await acceptSuggestion(workspace.id, type));
      showToast(
        wasConfirmed
          ? '제안을 그룹 조건에 반영했어요. 모든 멤버에게 공유돼요.'
          : '제안을 조건 초안에 넣었어요. 조건 검토에서 확정해 주세요.',
      );
    } catch (err) {
      showToast(getErrorMessage(err, '제안을 수락하지 못했어요.'));
    } finally {
      setAccepting(null);
    }
  };

  // 06-B 분석 완료 창의 [대화 값으로 바꾸기]. 창에 보여 준 항목(analysisChanges)만 그룹 조건(상단 칩)에 덮어쓴다.
  const applyAnalysis = async () => {
    if (!analysis?.conditions) return [];
    const before = conditions.current;
    const saved = await conditions.save(applyChanges(before, analysis.conditions, analysisChanges));
    return savedConditionChanges(before, saved, analysisChanges);
  };

  const remove = async () => {
    if (!removeTarget) return;
    const { candidateId, name } = removeTarget;
    setRemoving(true);
    try {
      await removeCandidate(candidateId);
      drop(candidateId);
      setSelected((current) => (current === candidateId ? null : current));
      setActiveMarker((current) => (current === candidateId ? null : current));
      setRemoveTarget(null);
      showToast(`${name} 후보지를 삭제했어요.`);
    } catch (err) {
      showToast(getErrorMessage(err, '후보지를 삭제하지 못했어요.'));
    } finally {
      setRemoving(false);
    }
  };
  // CAND-03 그룹 멤버면 누가 추가한 후보지든 삭제할 수 있다.
  const removeButton = (c: Candidate, className: string) => (
    <button
      type="button"
      className={className}
      onClick={() => setRemoveTarget(c)}
      title={`${c.name} 삭제`}
      aria-label={`${c.name} 후보지 삭제`}
      aria-haspopup="dialog"
    >
      <TrashIcon />
    </button>
  );

  const hasChat = chat.messages.length > 0;
  const count = candidates?.length;
  const canVote = count !== undefined && count > 0;
  const recommendedCount = items.filter((i) => !i.addedAsCandidate).length;
  const chosen = selected ?? (activeMarker !== null && activeMarker > 0 ? activeMarker : null);
  const title = tab === 'ai' ? 'ZIPFIT AI' : tab === 'candidates' ? (count === undefined ? '후보지' : `후보지 ${count}곳`) : '대화';
  const visibleSuggestions = suggestions.filter((s) => !later.includes(s.type));
  const searchSlot = useHeaderSearchSlot();

  return (
    <div className="search-layout">
      {/* 장소 검색은 상단바 [집보기] 오른쪽 돋보기 단추로 둔다. 그 자리만큼 대화 패널이 위까지 올라간다. */}
      {searchSlot &&
        createPortal(
          <HeaderSearch
            onSelect={(place) => {
              setFocus({ latitude: place.latitude, longitude: place.longitude });
              setLookup(place.category === '지역' ? null : place);
            }}
          />,
          searchSlot,
        )}
      <div className="search-layout__body">
        <aside className="candidate-panel search-panel">
          <div className="candidate-panel__head">
            {/* 제목 줄을 없애 대화 칸을 넓힌다. 제목은 화면 읽기용으로만 두고, 탭 줄 오른쪽에 [멤버]·[그룹 전환] 아이콘 */}
            <h1 className="search-panel__sr-title">{title}</h1>
            <div className="search-panel__tab-row">
              <nav className="candidate-panel__tabs" aria-label="그룹 홈 탭">
                <Link to={`${base}/search`} className={`candidate-panel__tab${tab === 'chat' ? ' is-active' : ''}`} aria-current={tab === 'chat' ? 'page' : undefined}>
                  대화
                </Link>
                <Link to={`${base}/candidates`} className={`candidate-panel__tab${tab === 'candidates' ? ' is-active' : ''}`} aria-current={tab === 'candidates' ? 'page' : undefined}>
                  후보지 {count ?? ''}
                </Link>
                <Link to={`${base}/search?tab=ai`} className={`candidate-panel__tab${tab === 'ai' ? ' is-active' : ''}`} aria-current={tab === 'ai' ? 'page' : undefined}>
                  ZIPFIT AI
                </Link>
              </nav>
              <div className="search-panel__icons">
                <GroupMembers workspaceId={workspace.id} memberCount={workspace.memberCount} />
                <GroupSelect workspace={workspace} tab={tab} />
              </div>
            </div>
          </div>

          {tab === 'chat' && (
            <>
              <ChatMessageList
                chat={chat}
                meId={meId}
                workspaceId={workspace.id}
                tourPanelHost={tourPanelHost}
                onOpenPlace={(place) => {
                  // 공유받은 집 주소도 검색한 것처럼 핀을 꽂고 카드를 연다(후보지로 추가할 수 있게)
                  setFocus({ latitude: place.latitude, longitude: place.longitude });
                  setLookup({
                    id: `shared:${place.latitude},${place.longitude}`,
                    name: place.name,
                    category: '주소',
                    address: place.address,
                    latitude: place.latitude,
                    longitude: place.longitude,
                  });
                }}
              />
              <div className="search-panel__bottom">
                <div className="search-panel__info">
                  <ConditionBox workspaceId={workspace.id} extracted={analysis?.conditions ?? null} />
                </div>
                <div className="search-panel__analyze">
                  <button
                    type="button"
                    className="button button--primary button--lg"
                    onClick={requestAnalysis}
                    disabled={inProgress || !hasChat}
                    title={!inProgress && !hasChat ? '대화를 나눈 뒤 분석할 수 있어요.' : undefined}
                  >
                    {inProgress ? '분석 중이에요…' : '대화 분석하기'}
                  </button>
                  {inProgress ? (
                    <p className="search-panel__hint" role="status">
                      대화를 분석하고 있어요. 끝나면 추천 위치를 알려 드려요.
                    </p>
                  ) : (
                    // 호갱노노 AI 안내처럼, 무엇이 어디로 가는지 누르기 전에 알린다 (개인정보 처리방침 제2조)
                    <p className="search-panel__hint">
                      대화는 닉네임 없이 AI 분석 서버로 보내요. 결과는 참고용이에요.{' '}
                      <Link
                        to={`${POLICY_DOCS.privacy.path}#privacy-ai`}
                        className="search-panel__more"
                        target="_blank"
                        rel="noreferrer"
                      >
                        자세히
                      </Link>
                    </p>
                  )}
                  {!inProgress && analysis?.status === 'FAILED' && (
                    <p className="search-panel__error" role="alert">
                      {analysis.failureMessage ?? '대화를 분석하지 못했어요. 잠시 후 다시 시도해 주세요.'}
                    </p>
                  )}
                  {recommendations.error && (
                    <p className="search-panel__error" role="alert">
                      {recommendations.error}
                    </p>
                  )}
                </div>
              </div>
              <ChatComposer onSend={chat.send} />
            </>
          )}

          {tab === 'ai' && (
            <div className="candidate-panel__body">
              <AiFeed
                analysis={analysis}
                conditions={shownConditions}
                grouped={groupCondition !== null}
                items={items}
                numbers={recommendationNumber}
                suggestions={visibleSuggestions}
                hasChat={hasChat}
                inProgress={inProgress}
                conditionsPath={`${base}/conditions`}
                adding={recommendations.adding}
                activeId={activeMarker !== null && activeMarker < 0 ? -activeMarker : null}
                onHover={(recommendationId, hovering) => hover(-recommendationId, hovering)}
                onAdd={(recommendationId) => {
                  // 추가하면 후보지 탭으로 넘어가 방금 추가한 후보지를 보여 준다
                  void recommendations.add(recommendationId).then((added) => {
                    if (added) navigate(`${base}/candidates`);
                  });
                }}
                onAccept={(type) => void accept(type)}
                onLater={(type) => setLater((list) => [...list, type])}
                accepting={accepting}
                onRequest={requestAnalysis}
                onGoChat={() => navigate(`${base}/search`)}
                dealsTargetId={rentDeals.target?.recommendationId ?? null}
                onLoadDeals={loadDeals}
              />
              {recommendations.error && (
                <p className="search-panel__error" role="alert">
                  {recommendations.error}
                </p>
              )}
            </div>
          )}

          {tab === 'candidates' && (
            <>
              <div className="candidate-panel__body">
                {candidatesError && <p className="candidate-panel__error">{candidatesError}</p>}
                {!candidatesError && !candidates && <p className="candidate-panel__hint">불러오는 중...</p>}
                {candidates?.length === 0 && (
                  <p className="candidate-panel__hint">
                    아직 추가된 후보지가 없어요. ZIPFIT AI 탭에서 추천 위치를 후보지로 추가해 보세요.
                  </p>
                )}
                {candidates && candidates.length > 0 && (
                  <ul className="candidate-panel__cards">
                    {candidates.map((c, i) => {
                      // 지역 후보지 안에 묶인 집은 그 지역 카드 안에서 보여 준다
                      if (houseGroups.grouped.has(c.candidateId)) return null;
                      const { slope, vehicleAccess } = c.location;
                      const estimated = Boolean(slope?.estimated || vehicleAccess?.estimated);
                      const housesInside = houseGroups.inside[c.candidateId] ?? [];
                      return (
                        <li key={c.candidateId} className={`candidate-panel__item${housesInside.length > 0 ? ' has-houses' : ''}`}>
                          <Link
                            to={`${base}/candidates/${c.candidateId}`}
                            onClick={(e) => openDetail(e, c.candidateId)}
                            className={`candidate-card${activeMarker === c.candidateId ? ' is-active' : ''}`}
                            onMouseEnter={() => hover(c.candidateId, true)}
                            onMouseLeave={() => hover(c.candidateId, false)}
                            onFocus={() => hover(c.candidateId, true)}
                            onBlur={() => hover(c.candidateId, false)}
                          >
                            {/* 2026-12-06 Figma 개선안: 번호·이름 한 줄, 경사(+추정치) / 차량 진입 / 찬반 순으로 줄인 카드 */}
                            <span className="candidate-card__head">
                              <span className={`letter-badge${activeMarker === c.candidateId ? ' letter-badge--outline' : ''}`}>
                                {badgeNumber(i)}
                              </span>
                              <span className="candidate-card__name">
                                {c.name}
                                {isHouseCandidate(c) && <span className="house-tag">집</span>}
                              </span>
                            </span>
                            {c.placeName !== c.name && <span className="candidate-card__place">{c.placeName}</span>}
                            {c.location.analyzing && !slope ? (
                              <span className="candidate-card__slope">
                                <Analyzing label="입지 분석 중" compact />
                              </span>
                            ) : (
                              <span className="candidate-card__slope analyzing-reveal">
                                {slopeSummary(slope)}
                                {estimated && <span className="candidate-card__estimated">추정치</span>}
                              </span>
                            )}
                            {!(c.location.analyzing && !vehicleAccess) && (
                              <span className="candidate-card__vehicle analyzing-reveal">{vehicleText(c)}</span>
                            )}
                            <span className="candidate-card__votes">
                              찬성 {c.votes.agreeCount} · 반대 {c.votes.disagreeCount}
                            </span>
                          </Link>
                          {removeButton(c, 'candidate-card__remove')}
                          {housesInside.length > 0 && (
                            <ul className="candidate-card__houses" aria-label={`${c.name} 안의 집`}>
                              {housesInside.map((house) => {
                                const number = badgeNumber(candidates.indexOf(house));
                                const active = activeMarker === house.candidateId;
                                return (
                                  <li key={house.candidateId}>
                                    <Link
                                      to={`${base}/candidates/${house.candidateId}`}
                                      onClick={(e) => openDetail(e, house.candidateId)}
                                      className={`candidate-house${active ? ' is-active' : ''}`}
                                      onMouseEnter={() => hover(house.candidateId, true)}
                                      onMouseLeave={() => hover(house.candidateId, false)}
                                      onFocus={() => hover(house.candidateId, true)}
                                      onBlur={() => hover(house.candidateId, false)}
                                    >
                                      <span className={`letter-badge${active ? ' letter-badge--outline' : ''}`}>{number}</span>
                                      <span className="candidate-house__name">
                                        {house.name}
                                        <span className="house-tag">집</span>
                                      </span>
                                      <span className="candidate-house__slope">
                                        {house.location.analyzing && !house.location.slope ? '분석 중' : slopeSummary(house.location.slope)}
                                      </span>
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              <div className="candidate-panel__actions">
                <div className="candidate-panel__action-row">
                  <button type="button" className="button button--primary" onClick={() => setModal('compare')} aria-haspopup="dialog" disabled={!canCompare} title={canCompare ? undefined : '후보지를 2곳 이상 추가하면 비교할 수 있어요'}>
                    후보지 비교
                  </button>
                  <button
                    type="button"
                    className="button button--outline"
                    onClick={() => setModal('vote')}
                    aria-haspopup="dialog"
                    disabled={!canVote}
                    aria-describedby={count === 0 ? 'candidate-panel-vote-hint' : undefined}
                  >
                    투표하기
                  </button>
                </div>
                {count === 0 && (
                  <p id="candidate-panel-vote-hint" className="candidate-vote-hint">{VOTE_EMPTY_HINT}</p>
                )}
                <Link to={`${base}/conditions`} className="button button--outline">
                  조건 검토 · 확정
                </Link>
              </div>
            </>
          )}
        </aside>
        {/* 집 정보: 왼쪽 패널 오른쪽으로 펼쳐지는 창 (모바일은 전체 화면) */}
        {tab === 'ai' && dealsOpen && rentDeals.target && (
          <div
            className="deals-drawer"
            role="dialog"
            aria-modal="false"
            aria-label={`${rentDeals.target.placeName} 집 정보`}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closeDeals();
            }}
          >
            <RentDealPanel
              target={rentDeals.target}
              data={rentDeals.data}
              loading={rentDeals.loading}
              error={rentDeals.error}
              showAll={showAllDeals}
              activeId={candidateTarget ? null : activeDeal}
              onShowAll={setShowAllDeals}
              onHover={setActiveDeal}
              onClose={closeDeals}
            />
          </div>
        )}
        <div className="search-layout__main">
          <div className="search-toolbar">
            <ConditionChips
              value={conditions.current}
              disabled={!conditions.loaded}
              onApply={async (next) => {
                try {
                  await conditions.save(next);
                  showToast('그룹 조건을 바꿨어요. 모든 멤버에게 공유돼요.');
                } catch (err) {
                  throw new Error(getErrorMessage(err, err instanceof Error ? err.message : '조건을 저장하지 못했어요.'), { cause: err });
                }
              }}
            />
          </div>
          <div className="search-layout__map">
            {tab === 'chat' && <div className="search-layout__tour-panel" ref={setTourPanelHost} />}
            <MapView
              markers={markers}
              activeId={activeMarker ?? chosen}
              focus={focus}
              focusCover={lookupCardRef}
              pin={pin}
              onMarkerClick={(id) => {
                // 후보지는 카드에서 선택(상세 보기 버튼), 추천 위치는 ZIPFIT AI 목록을 강조한다.
                if (id > 0) {
                  setSelected(id);
                  focusCandidate(id);
                  // 카드를 접어 뒀으면 펼쳐서 고른 후보지를 보여 준다
                  if (tab !== 'candidates') setSavedCardOpen(true);
                } else {
                  setActiveMarker(id);
                  if (tab !== 'ai') navigate(`${base}/search?tab=ai`);
                }
              }}
              onMarkerHover={hover}
              onRoadviewChange={setRoadviewOpen}
              areas={areas}
              fitAreas={!candidateTarget}
              fitKey={fitKey}
              dots={dots}
              labels={dongLabels}
              boxMarkers
              activeDotId={activeDeal}
              onDotClick={(id) => {
                // 지도 점을 누르면 ZIPFIT AI 탭의 같은 거래를 강조하고 보이게 한다. 후보지 핀은 그 점만 강조한다(목록이 없다).
                setActiveDeal(id);
                if (candidateTarget) return;
                if (tab !== 'ai') navigate(`${base}/search?tab=ai`);
                requestAnimationFrame(() => document.getElementById(`rent-deal-${id}`)?.scrollIntoView({ block: 'nearest' }));
              }}
              controls
              autoHideLayerNotice
              info={
                // 검색한 집 주소를 보는 동안에는 핀을 가리지 않게 안내 상자를 숨긴다
                !lookup && (items.length > 0 || (count ?? 0) > 0)
                  ? {
                      title: `AI 추천 ${recommendedCount}곳 / 저장한 후보지 ${count ?? 0}곳`,
                      detail: '재분석해도 저장한 후보지는 유지돼요.',
                    }
                  : null
              }
            />
            {lookup && (
              <AddressLookupCard
                ref={lookupCardRef}
                className={roadviewOpen ? 'is-behind-roadview' : undefined}
                place={lookup}
                workspaceId={workspace.id}
                onClose={() => setLookup(null)}
                onShare={chat.send}
                onAdded={(candidate) => {
                  setLookup(null);
                  setSelected(candidate.candidateId);
                  if (tab !== 'candidates') setSavedCardOpen(true);
                  showToast(`${candidate.name}을(를) 후보지에 추가했어요.`);
                }}
              />
            )}
            {tab !== 'candidates' && (
              <section
                className={`saved-card${savedOpen ? '' : ' is-collapsed'}${roadviewOpen ? ' is-behind-roadview' : ''}${lookup ? ' is-behind-lookup' : ''}`}
                aria-labelledby="saved-card-title"
              >
                {/* 접으면 제목 줄만 남아 지도를 가리지 않는다. 제목 줄 전체가 접기·펼치기 단추다 */}
                <h2 className="saved-card__title">
                  <button
                    type="button"
                    className="saved-card__head"
                    aria-expanded={savedOpen}
                    aria-controls="saved-card-body"
                    onClick={() => setSavedCardOpen(!savedOpen)}
                  >
                    <span id="saved-card-title">{count === undefined ? '저장한 후보지' : `저장한 후보지 ${count}곳`}</span>
                    {/* 접기·펼치기는 꺾쇠 아이콘만 보인다 (열림 ∧ / 닫힘 ∨). 글자는 화면 낭독기용 */}
                    <span className="saved-card__toggle">
                      <span className="saved-card__sr">{savedOpen ? '접기' : '펼치기'}</span>
                      <span className="saved-card__chevron" aria-hidden="true" />
                    </span>
                  </button>
                </h2>
                {savedOpen && (
                  <div id="saved-card-body" className="saved-card__body">
                    {candidatesError && <p className="search-candidates__error">{candidatesError}</p>}
                    {count === 0 && <p className="saved-card__hint">추천 위치를 후보지로 추가해 보세요.</p>}
                    {candidates && candidates.length > 0 && (
                      <ul className="saved-card__list">
                        {candidates.map((c, i) => {
                          const isChosen = chosen === c.candidateId;
                          return (
                            <li key={c.candidateId}>
                              <div
                                className={`saved-card__item${isChosen ? ' is-chosen' : ''}`}
                                onMouseEnter={() => hover(c.candidateId, true)}
                                onMouseLeave={() => hover(c.candidateId, false)}
                              >
                                <button
                                  type="button"
                                  className="saved-card__select"
                                  aria-pressed={isChosen}
                                  onClick={() => {
                                    setSelected(c.candidateId);
                                    focusCandidate(c.candidateId);
                                  }}
                                >
                                  <span className={`letter-badge${isChosen ? ' letter-badge--outline' : ''}`}>{badgeNumber(i)}</span>
                                  <span className="saved-card__text">
                                    <span className="saved-card__name">
                                      {c.name}
                                      {isHouseCandidate(c) && <span className="house-tag">집</span>}
                                    </span>
                                    {c.location.analyzing && !c.location.slope ? (
                                      <Analyzing label="입지 분석 중" compact />
                                    ) : (
                                      <>
                                        <strong className="saved-card__slope analyzing-reveal">{slopeSummary(c.location.slope)}</strong>
                                        <span className="saved-card__vehicle analyzing-reveal">{vehicleText(c)}</span>
                                      </>
                                    )}
                                  </span>
                                </button>
                                {isChosen && (
                                  <div className="saved-card__item-actions">
                                    {removeButton(c, 'saved-card__remove')}
                                    <Link
                                      to={`${base}/candidates/${c.candidateId}`}
                                      onClick={(e) => openDetail(e, c.candidateId)}
                                      className="button button--primary button--sm"
                                    >
                                      상세 보기
                                    </Link>
                                  </div>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <div className="saved-card__actions">
                      <button type="button" className="button button--outline" onClick={() => setModal('compare')} aria-haspopup="dialog" disabled={!canCompare} title={canCompare ? undefined : '후보지를 2곳 이상 추가하면 비교할 수 있어요'}>
                        후보지 비교
                      </button>
                      <button
                        type="button"
                        className="button button--outline"
                        onClick={() => setModal('vote')}
                        aria-haspopup="dialog"
                        disabled={!canVote}
                        aria-describedby={count === 0 ? 'saved-card-vote-hint' : undefined}
                      >
                        투표하기
                      </button>
                      {count === 0 && (
                        <p id="saved-card-vote-hint" className="candidate-vote-hint saved-card__wide">{VOTE_EMPTY_HINT}</p>
                      )}
                      <Link to={`${base}/conditions`} className="button button--outline saved-card__wide">
                        조건 검토 · 확정
                      </Link>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
      {modal === 'vote' && <VoteModal onClose={() => setModal(null)} />}
      {modal === 'compare' && <ComparisonModal onClose={() => setModal(null)} />}
      {detailId !== null && (
        <CandidateDetailModal
          candidateId={detailId}
          onClose={() => setDetailId(null)}
          onSelect={setDetailId}
          onShowOnMap={(id) => {
            setDetailId(null);
            setSelected(id);
            setActiveMarker(id);
            focusCandidate(id);
            if (tab !== 'candidates') setSavedCardOpen(true);
          }}
        />
      )}
      <RemoveCandidateDialog
        candidate={removeTarget}
        number={badgeNumber(Math.max(0, (candidates ?? []).findIndex((c) => c.candidateId === removeTarget?.candidateId)))}
        busy={removing}
        onConfirm={() => void remove()}
        onClose={() => setRemoveTarget(null)}
      />
      {doneOpen && analysis && (
        <AnalysisDoneDialog
          conditions={shownConditions}
          grouped={groupCondition !== null}
          changes={analysisChanges}
          items={items}
          numbers={recommendationNumber}
          onApply={analysisChanges.length > 0 ? applyAnalysis : undefined}
          onShow={() => {
            setDoneOpen(false);
            navigate(`${base}/search?tab=ai`);
          }}
          onClose={() => setDoneOpen(false)}
        />
      )}
    </div>
  );
}

const VOTE_EMPTY_HINT = '후보지를 추가하면 투표할 수 있어요.';

// 저장한 후보지 카드를 접고 편 선택은 이 브라우저에 기억한다.
// 고른 적이 없으면 펼쳐 두되, 높이가 낮은 PC 화면에서는 지도를 가리지 않게 접은 채로 시작한다.
const SAVED_CARD_COLLAPSED_KEY = 'zipfit.savedCard.collapsed';

function loadSavedOpen() {
  try {
    const saved = localStorage.getItem(SAVED_CARD_COLLAPSED_KEY);
    if (saved !== null) return saved !== '1';
  } catch {
    // 저장이 막힌 창에서는 화면 크기만 본다
  }
  return !window.matchMedia('(min-width: 769px) and (max-height: 760px)').matches;
}

function saveSavedOpen(open: boolean) {
  try {
    localStorage.setItem(SAVED_CARD_COLLAPSED_KEY, open ? '0' : '1');
  } catch {
    // 저장이 막혀도 이번 화면에서는 그대로 접고 편다
  }
}

function TrashIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M6 6l1 14h10l1-14" />
      <path d="M10 11v5M14 11v5" />
    </svg>
  );
}
