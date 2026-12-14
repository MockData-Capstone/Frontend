import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../app/providers/useAuth';
import AddressLocation from '../components/AddressLocation';
import ConditionChips from '../components/ConditionChips';
import Header from '../components/Header';
import MapView, { type MapMarker } from '../components/Map';
import HeaderSearch from '../components/HeaderSearch';
import type { PlaceSearchState } from '../components/PlaceSearch';
import type { PlaceResult } from '../lib/kakaoMap';
import PolicyFooter from '../components/PolicyFooter';
import { emptyCondition } from '../lib/conditionApi';
import { pendingInvite } from '../lib/invite';
import { lastWorkspaceId, pickEntryWorkspace } from '../lib/lastWorkspace';
import { getMyWorkspaces } from '../lib/workspaceApi';
import type { WorkspaceSummary } from '../types';
import type { HouseCondition } from '../types/search';
import { badgeNumber } from './candidates/format';
import './Home.css';

const KAKAO_JS_KEY: string | undefined = import.meta.env.VITE_KAKAO_JS_KEY;

// 메인(동네 찾기). 흐름도 v0.4 "01 첫 화면 · 지도 열람"과 "01-D 로그인 후 지도 메인" —
// 로그인 전에도 지도와 장소 검색을 쓸 수 있고, 아래 버튼만 로그인 여부에 따라 바뀐다.
// 1단계(지금): 상단바 장소 검색(돋보기 단추), 카카오 지도(지도·확대·축소), 검색 결과 목록, [로그인하고 함께 찾기]·[내 그룹에서 함께 찾기].
// 검색 결과(상세 주소·건물)를 고르면 그 집의 경사·차량 진입을 보여 준다(LOC-03 주소 검색, 로그인 후).
// 조건 칩(월세·보증금·방 구조·면적·차량 진입)은 둘러볼 때 기준으로만 쓰고(그룹 조건은 그룹 안에서 함께 정한다),
// 지도는 [지도|경사도|로드뷰]를 바꿔 볼 수 있다.
export default function Home() {
  const { accessToken } = useAuth();
  const location = useLocation();

  // 로그인·가입·카카오 로그인은 모두 마지막에 메인으로 온다. 초대 링크로 와서 로그인하러 갔던 거면
  // 초대 화면(04)으로 돌려보내 참여를 이어간다 (MEM-02).
  const invite = accessToken ? pendingInvite() : null;
  if (invite) {
    return <Navigate to={`/invite/${invite}`} replace />;
  }

  // 동네 찾기 화면에서 로고를 다시 눌러도 그룹으로 가도록 이동마다 새로 판단한다
  return <HomeEntry key={location.key} loggedIn={Boolean(accessToken)} />;
}

// 주소로 처음 들어왔거나, 로그인 직후이거나, 상단바 zipfit 로고를 눌러 왔을 때 그룹에 속해 있으면, 마지막으로 있던 그룹
// (없거나 이제 내 그룹이 아니면 최근 활동한 그룹)의 함께 찾기(왼쪽 대화)로 바로 보낸다.
// 내 그룹 화면의 [지도 둘러보기]처럼 앱 안에서 일부러 온 경우는 지도를 보여 준다(location.key가 'default'면 첫 진입·새로고침).
function HomeEntry({ loggedIn }: { loggedIn: boolean }) {
  const location = useLocation();
  const firstEntry = location.key === 'default';
  const fromLogo = (location.state as { toRecentGroup?: boolean } | null)?.toRecentGroup === true;
  const [target, setTarget] = useState<string | null | undefined>(
    loggedIn && (firstEntry || fromLogo) ? undefined : null,
  );

  useEffect(() => {
    if (target !== undefined) return;
    let cancelled = false;
    getMyWorkspaces()
      .then((items) => {
        if (cancelled) return;
        // 목록은 최근 활동순이다. 마지막으로 있던 그룹이 아직 목록에 있으면 그 그룹을 먼저 고른다.
        const entry = pickEntryWorkspace(items, lastWorkspaceId());
        setTarget(entry ? `/workspaces/${entry.id}/search` : null);
      })
      .catch(() => {
        if (!cancelled) setTarget(null);
      });
    return () => {
      cancelled = true;
    };
  }, [target]);

  if (target === undefined) return null;
  if (target) return <Navigate to={target} replace />;
  return <HomeMap loggedIn={loggedIn} />;
}

function HomeMap({ loggedIn }: { loggedIn: boolean }) {
  const [search, setSearch] = useState<PlaceSearchState>({ status: 'idle' });
  const [focus, setFocus] = useState<{ latitude: number; longitude: number } | null>(null);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [browse, setBrowse] = useState<HouseCondition>(emptyCondition);
  // 로그인했으면 상단바에 [함께 찾기 · 후보지 · 집보기]를 그린다. 그룹이 있으면 마지막으로 있던 그룹(없으면 최근 활동한 그룹),
  // 없으면 이 화면이 함께 찾기다. 내 그룹 화면의 [지도 둘러보기]로 온 그룹 멤버에게는 그 그룹 대화로 돌아가는 버튼을 보여 준다.
  const [entryGroup, setEntryGroup] = useState<WorkspaceSummary | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    getMyWorkspaces()
      .then((items) => {
        if (!cancelled) setEntryGroup(pickEntryWorkspace(items, lastWorkspaceId()));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loggedIn]);

  const places = useMemo(() => (search.status === 'done' ? search.places : []), [search]);
  // 마커 id는 목록 순서(0, 1, 2 …)이고 번호는 카드와 같은 1, 2, 3 …
  const markers = useMemo<MapMarker[]>(
    () =>
      places.map((place, i) => ({
        id: i,
        label: badgeNumber(i),
        name: place.name,
        latitude: place.latitude,
        longitude: place.longitude,
      })),
    [places],
  );
  const activeId = hoverId ?? selectedId;
  const selected = selectedId === null ? null : (places[selectedId] ?? null);

  // 지도에서 마커를 누르면 그 카드를 고르고 목록에서 보이게 한다.
  const selectFromMap = (id: number) => {
    setSelectedId(id);
    listRef.current?.children[id]?.scrollIntoView({ block: 'nearest' });
  };

  const subtitle =
    search.status === 'idle'
      ? '주소, 지역, 지하철역, 학교를 검색해 보세요'
      : search.status === 'searching'
        ? `'${search.keyword}' 검색 중`
        : search.status === 'done'
          ? `'${search.keyword}' 검색 결과 · ${search.places.length}곳`
          : `'${search.keyword}' 검색 결과`;

  return (
    <div className="page page--home">
      <Header
        groupNavigation={loggedIn ? { workspaceId: entryGroup?.id ?? null } : undefined}
        search={
          <HeaderSearch
            onSearchState={(state) => {
              setSearch(state);
              setHoverId(null);
              setSelectedId(null);
            }}
            onSelect={(place, index) => {
              setSelectedId(index);
              setFocus({ latitude: place.latitude, longitude: place.longitude });
            }}
          />
        }
      />

      <main className="home-layout">
        <aside className="home-panel" aria-labelledby="home-panel-title">
          <div className="home-panel__head">
            <h1 id="home-panel-title" className="home-panel__title">
              동네 둘러보기
            </h1>
            <p className="home-panel__subtitle">{subtitle}</p>
          </div>

          <div className="home-panel__body">
            {!KAKAO_JS_KEY ? (
              <p className="home-panel__hint">
                {/* 설정 방법은 개발 중에만 보여준다 */}
                {import.meta.env.DEV
                  ? '지도 키가 없어 검색할 수 없어요. (.env.local의 VITE_KAKAO_JS_KEY)'
                  : '지금은 지도 검색을 쓸 수 없어요.'}
              </p>
            ) : search.status === 'idle' ? (
              <p className="home-panel__hint">위쪽 돋보기 단추를 눌러 검색하면 지도에 위치를 표시해요.</p>
            ) : search.status === 'searching' ? (
              <p className="home-panel__hint">검색하는 중...</p>
            ) : search.status === 'error' ? (
              <p className="home-panel__error" role="alert">
                검색하지 못했어요. 잠시 후 다시 시도해 주세요.
              </p>
            ) : places.length === 0 ? (
              <p className="home-panel__hint">검색 결과가 없어요. 다른 이름으로 검색해 보세요.</p>
            ) : (
              <>
                {selected && <SelectedPlaceLocation place={selected} loggedIn={loggedIn} />}
                <ul ref={listRef} className="home-cards">
                  {places.map((place, i) => (
                    <li key={place.id}>
                      <button
                        type="button"
                        className={`home-card${activeId === i ? ' is-active' : ''}`}
                        aria-pressed={selectedId === i}
                        onClick={() => setSelectedId(i)}
                        onMouseEnter={() => setHoverId(i)}
                        onMouseLeave={() => setHoverId(null)}
                        onFocus={() => setHoverId(i)}
                        onBlur={() => setHoverId(null)}
                      >
                        <span className="home-card__badge" aria-hidden="true">
                          {badgeNumber(i)}
                        </span>
                        <span className="home-card__body">
                          <span className="home-card__name">{place.name}</span>
                          <span className="home-card__address">{place.address}</span>
                          {place.category && <span className="home-card__category">{place.category}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {/* 2단계: 흐름도의 동네 카드(평균 경사·차량 진입·도보 시간)는 지역 정보 API가 생기면 채운다. */}
            {KAKAO_JS_KEY && (
              <p className="home-panel__soon">
                고른 조건은 둘러보기 기준이에요. 그룹에서 멤버와 대화하면 ZIPFIT AI가 조건에 맞는 동네와 경사·차량 진입을 분석해요.
              </p>
            )}
          </div>

          <div className="home-panel__actions">
            {loggedIn && entryGroup ? (
              <>
                <Link to={`/workspaces/${entryGroup.id}/search`} className="button button--primary">
                  {entryGroup.name} 대화로 돌아가기
                </Link>
                <p className="home-panel__note">다른 그룹은 [내 그룹]에서 고를 수 있어요.</p>
              </>
            ) : loggedIn ? (
              <>
                <Link to="/workspaces" className="button button--primary">
                  내 그룹에서 함께 찾기
                </Link>
                <p className="home-panel__note">내 그룹을 선택하거나 새 그룹을 만들어보세요.</p>
              </>
            ) : (
              <>
                <Link to="/login" className="button button--primary">
                  로그인하고 함께 찾기
                </Link>
                <p className="home-panel__note">로그인 전에도 지도와 지역 정보를 둘러볼 수 있어요.</p>
              </>
            )}
            {/* 지도 화면이라 아래쪽 하단 정보 대신 패널 맨 아래에 약관 링크만 둔다 */}
            <PolicyFooter compact />
          </div>
        </aside>

        <div className="home-layout__main">
          <div className="home-toolbar">
            <ConditionChips value={browse} onApply={(next) => setBrowse(next)} />
          </div>
          <div className="home-layout__map">
            <MapView
              markers={markers}
              focus={focus}
              activeId={activeId}
              onMarkerClick={selectFromMap}
              onMarkerHover={(id, hovering) => setHoverId(hovering ? id : null)}
              controls
              autoHideLayerNotice
            />
          </div>
        </div>
      </main>
    </div>
  );
}

// 고른 검색 결과의 경사·차량 진입. 동 전체(지역)는 한 집을 정할 수 없어 상세 주소를 검색하게 안내한다.
function SelectedPlaceLocation({ place, loggedIn }: { place: PlaceResult; loggedIn: boolean }) {
  if (place.category === '지역') {
    return (
      <p className="home-panel__hint home-panel__hint--location">
        동 전체로는 경사·차량 진입을 판단할 수 없어요. 도로명이나 지번까지 넣어 집 주소를 검색해 보세요.
      </p>
    );
  }
  if (!loggedIn) {
    return (
      <p className="home-panel__hint home-panel__hint--location">
        <Link to="/login">로그인</Link>하면 이 위치의 경사와 차량 진입을 볼 수 있어요.
      </p>
    );
  }
  return <AddressLocation key={place.id} address={place.address} />;
}
