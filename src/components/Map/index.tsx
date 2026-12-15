import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { loadKakaoMaps } from '../../lib/kakaoMap';
import { bearingDegrees, distanceMeters, nearestPanoId, ROADVIEW_RADIUS_M } from '../../lib/roadview';
import './Map.css';
import {
  clampRect,
  coveredRect,
  dockedRect,
  isFull,
  moveRect,
  PRESETS,
  resizeRect,
  visibleCenter,
  type Box,
  type PresetId,
  type Rect,
} from './pip';

export interface MapMarker {
  id: number;
  label: string;
  latitude: number;
  longitude: number;
  // 있으면 [A] 이름 꼴의 말풍선 마커로 그린다 (UI v0.4.3 지도 마커)
  name?: string;
  // 회색 마커 — 그룹 홈(06)의 추천 위치처럼 후보지(테라코타)와 구분할 때
  tone?: 'muted';
}

// 추천 범위 (법정동 경계 다각형). rings는 고리마다 [위도, 경도] 점 목록.
// id는 같은 추천 위치 마커의 id와 맞춰 강조를 함께 받는다. 동이 여럿이면 같은 id로 여러 개를 넘긴다.
export interface MapArea {
  id: number;
  rings: [number, number][][];
}

// 실거래가처럼 범위 안에 찍는 작은 점. label은 점 안 글자(예: 월세 "45"), dim이면 흐리게(조건 밖)
export interface MapDot {
  id: number;
  latitude: number;
  longitude: number;
  label: string;
  title: string;
  dim?: boolean;
}

// 지도 위 글 상자 (예: 동 이름, 아래 줄 text는 있으면 붙인다). 누를 수 없다.
export interface MapLabel {
  id: string;
  latitude: number;
  longitude: number;
  title: string;
  text?: string;
}

export type MapLayer = 'map' | 'terrain' | 'roadview';

export interface RoadviewTarget {
  latitude: number;
  longitude: number;
  // 있으면 로드뷰를 이 장소 쪽으로 돌려서 연다 (후보지 상세)
  name?: string;
}

export interface MapPin {
  latitude: number;
  longitude: number;
  // 화면 낭독기용 이름
  name: string;
}

// 집핏 핀: 브랜드 색 물방울 안에 로고(집) 모양
const PIN_SVG = `<svg width="36" height="46" viewBox="0 0 36 46" aria-hidden="true">
  <path d="M18 44.5S2 28.6 2 17.5a16 16 0 0 1 32 0C34 28.6 18 44.5 18 44.5Z" fill="currentColor" stroke="#fff" stroke-width="2"/>
  <g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(8 7.5) scale(.833)">
    <path d="M3 11.5 12 4l9 7.5"/>
    <path d="M5 10v9a1 1 0 0 0 1 1h3v-5h6v5h3a1 1 0 0 0 1-1v-9"/>
  </g>
</svg>`;

interface MapViewProps {
  // 배열이 바뀔 때마다 마커를 다시 그리고 지도 범위를 다시 맞춘다 — 부모에서 useMemo로 넘길 것.
  markers: MapMarker[];
  activeId?: number | null;
  // 검색한 곳 등으로 지도를 옮긴다. 새 객체를 넘길 때마다 옮긴다. 확대 레벨은 level(기본 4),
  // rings(동 경계)가 있으면 레벨 대신 그 경계 전체가 보이게 맞춘다.
  focus?: { latitude: number; longitude: number; level?: number; rings?: [number, number][][] } | null;
  // 지도 위에 떠서 한쪽을 가리는 카드 (상단바 검색 결과 카드, 집 정보 창). focus로 옮길 때 그 자리가 카드에 가리지 않는 빈 곳 가운데에 오게 한다.
  focusCover?: RefObject<HTMLElement | null>;
  // 검색한 집 주소에 꽂는 집핏 핀 (LOC-03). 마커와 달리 지도 범위를 다시 맞추지 않고 누를 수도 없다.
  pin?: MapPin | null;
  onMarkerClick?: (id: number) => void;
  onMarkerHover?: (id: number, hovering: boolean) => void;
  // [지도|경사도|로드뷰] 세그먼트와 확대·축소 버튼
  controls?: boolean;
  autoHideLayerNotice?: boolean;
  // 이 위치의 로드뷰를 연다 (후보지 상세의 [로드뷰 보기]). 새 객체를 넘길 때마다 연다.
  roadviewAt?: RoadviewTarget | null;
  // 로드뷰 창이 열리고 닫힐 때 (부모 버튼 문구를 맞춘다)
  onRoadviewChange?: (open: boolean) => void;
  // 지도 위 안내 상자 (예: "AI 추천 2곳 / 저장한 후보지 3곳")
  info?: { title: string; detail?: string } | null;
  // 추천 범위 동 경계. 새로 그릴 때 지도 범위를 경계에 맞춘다 — 부모에서 useMemo로 넘길 것.
  areas?: MapArea[];
  // false면 경계를 그려도 지도를 옮기지 않는다 (후보지에 마우스를 올려 볼 때)
  fitAreas?: boolean;
  // 주면 이 값이 바뀔 때만(처음 포함) 마커·동 경계에 지도 범위를 맞춘다. 다른 멤버가 일으킨 추천·후보지 변경으로
  // 내가 보던 지도가 움직이지 않게 한다. 주지 않으면 마커·경계가 바뀔 때마다 맞춘다.
  fitKey?: number;
  // 범위 안 실거래가 점. 배열이 바뀔 때마다 다시 그린다 — 부모에서 useMemo로 넘길 것.
  dots?: MapDot[];
  activeDotId?: number | null;
  onDotClick?: (id: number) => void;
  // 동 단위 시세 같은 글 상자. 배열이 바뀔 때마다 다시 그린다 — 부모에서 useMemo로 넘길 것.
  labels?: MapLabel[];
  // 이름 마커를 꼬리 없는 흰 상자(동 라벨과 같은 모양)로 그린다. 좌표 바로 아래에 붙는다 (위치추천 지도)
  boxMarkers?: boolean;
}

const APP_KEY: string | undefined = import.meta.env.VITE_KAKAO_JS_KEY;
// 마커가 없을 때 보여줄 위치: 입지 분석 시범 지역인 대구(시청)
const DEFAULT_CENTER = { latitude: 35.8714, longitude: 128.6014 };
const LAYER_NOTICE_DURATION_MS = 5000;
// 기본값을 매번 새 배열로 만들면 그리기 효과가 렌더마다 다시 돈다
const NO_AREAS: MapArea[] = [];
const NO_DOTS: MapDot[] = [];
const NO_LABELS: MapLabel[] = [];
// 실거래 점 묶기: 지도 화면을 이 크기(px) 격자로 나눠 한 칸에 2개 이상이면 "N건" 하나로 보인다
const DOT_CELL_PX = 48;
// 묶음 안 점들이 이 안(도)에 모여 있으면 같은 건물로 본다
const SAME_SPOT_DEG = 0.00005;
// 이 레벨 이하로 확대하면 묶지 않고, 같은 건물 거래는 그 자리를 중심으로 둥글게 펼쳐 하나씩 찍는다
const SPREAD_LEVEL = 3;
// 추천 범위 경계 색 (--success 초록, 강조는 --danger 테라코타)
const AREA_COLOR = '#3e7772';
const AREA_ACTIVE_COLOR = '#aa6557';

// 로드뷰는 지도 위에 떠 있는 PiP 창으로 연다. 창 크기는 이 브라우저에 기억한다(위치는 열려 있는 동안만).
const PIP_KEY = 'zipfit.roadview.pip';

function loadPipSize(): Box | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PIP_KEY) ?? 'null') as Box | null;
    return saved && saved.w > 0 && saved.h > 0 ? saved : null;
  } catch {
    return null;
  }
}

function savePipSize(size: Box) {
  try {
    localStorage.setItem(PIP_KEY, JSON.stringify({ w: Math.round(size.w), h: Math.round(size.h) }));
  } catch {
    // 저장이 막혀도 이번 화면에서는 그대로 쓴다
  }
}

// 로드뷰 자리에 세우는 집 모양 캐릭터 (네이버·카카오 지도의 로드뷰 아이콘 역할). 꼬리 끝이 그 자리를 가리키고, 색은 CSS color를 따른다.
const WALKER_SVG =
  '<svg class="map-roadview-pin__walker" viewBox="0 0 36 46">' +
  '<path d="M18 2.5 33 14.5V31a3 3 0 0 1-3 3h-8l-4 9.5-4-9.5H6a3 3 0 0 1-3-3V14.5Z" fill="#fff" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>' +
  '<circle cx="13" cy="22" r="2.4" fill="currentColor"/><circle cx="23" cy="22" r="2.4" fill="currentColor"/>' +
  '<path d="M14 27.5q4 3.2 8 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
  '</svg>';

type RoadviewStatus =
  | { kind: 'loading' }
  | { kind: 'none' }
  // distance: 파노라마를 다 불러와 위치를 알게 되면 채운다
  | { kind: 'found'; distance: number | null };

export default function MapView(props: MapViewProps) {
  if (!APP_KEY) {
    return (
      <div className="map-view">
        <p className="map-view__message">
          {/* 설정 방법은 개발 중에만 보여준다 */}
          {import.meta.env.DEV
            ? '지도를 표시하려면 .env.local에 VITE_KAKAO_JS_KEY를 설정해 주세요.'
            : '지금은 지도를 표시할 수 없어요.'}
        </p>
      </div>
    );
  }
  return <KakaoMapView {...props} appKey={APP_KEY} />;
}

function KakaoMapView({
  appKey,
  markers,
  activeId = null,
  focus = null,
  focusCover,
  pin = null,
  onMarkerClick,
  onMarkerHover,
  controls = false,
  autoHideLayerNotice = false,
  roadviewAt = null,
  onRoadviewChange,
  info = null,
  areas = NO_AREAS,
  fitAreas = true,
  fitKey,
  dots = NO_DOTS,
  activeDotId = null,
  onDotClick,
  labels = NO_LABELS,
  boxMarkers = false,
}: MapViewProps & { appKey: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const roadviewRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<{ container: HTMLElement; viewer: kakao.maps.Roadview } | null>(null);
  const [map, setMap] = useState<kakao.maps.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const [layer, setLayer] = useState<MapLayer>('map');
  const [showLayerNotice, setShowLayerNotice] = useState(false);
  // 닫기(×)로 닫은 안내. 안내 내용이 바뀌거나 같은 모드를 다시 누르면 다시 보인다.
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const layerNoticeTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [roadview, setRoadview] = useState<RoadviewTarget | null>(null);
  const [status, setStatus] = useState<RoadviewStatus>({ kind: 'loading' });
  // pipSize: 사용자가 마지막에 맞춘 창 크기, placed: 열려 있는 동안 옮기거나 키운 자리(없으면 오른쪽 아래에 붙인다)
  const [pipSize, setPipSize] = useState<Box | null>(loadPipSize);
  const [placed, setPlaced] = useState<Rect | null>(null);
  const [rootBox, setRootBox] = useState<Box>({ w: 0, h: 0 });
  // 지금 PiP 창의 자리(지도 크기를 재기 전이면 null)
  const pip = rootBox.w > 0 ? clampRect(placed ?? dockedRect(rootBox, pipSize), rootBox) : null;
  const full = pip !== null && isFull(pip, rootBox);
  const markerRefs = useRef(
    new Map<number, { el: HTMLButtonElement; overlay: kakao.maps.CustomOverlay }>(),
  );

  useEffect(() => () => clearTimeout(layerNoticeTimeout.current), []);

  // fitKey마다 마커·경계에 한 번씩 맞춘다. 데이터가 나중에 오면 그때 맞춘다(NaN은 아직 맞춘 적 없음).
  const fitted = useRef({ markers: NaN, areas: NaN });

  const selectLayer = (nextLayer: MapLayer) => {
    setLayer(nextLayer);
    setClosedNotice(null);
    if (!autoHideLayerNotice) return;

    clearTimeout(layerNoticeTimeout.current);
    const show = nextLayer !== 'map';
    setShowLayerNotice(show);
    if (show) {
      layerNoticeTimeout.current = setTimeout(() => setShowLayerNotice(false), LAYER_NOTICE_DURATION_MS);
    }
  };

  const handleClick = useEffectEvent((id: number) => onMarkerClick?.(id));
  const handleDotClick = useEffectEvent((id: number) => onDotClick?.(id));
  const areaRefs = useRef<{ id: number; polygon: kakao.maps.Polygon }[]>([]);
  // 점 id → 지도에 그린 요소. 묶음에 들어간 점은 그 묶음 요소를 가리킨다(목록에서 고르면 묶음을 강조한다).
  const dotRefs = useRef(new Map<number, { el: HTMLButtonElement; overlay: kakao.maps.CustomOverlay }>());
  // 확대·축소가 끝날 때마다 바뀌어 점 묶음을 다시 계산하게 한다
  const [zoomLevel, setZoomLevel] = useState<number | null>(null);
  const handleHover = useEffectEvent((id: number, hovering: boolean) => onMarkerHover?.(id, hovering));
  const notifyRoadview = useEffectEvent((open: boolean) => onRoadviewChange?.(open));
  // 로드뷰 자리를 지도에서 PiP 창에 가리지 않는 곳에 보이게 옮긴다.
  const reveal = useEffectEvent((position: kakao.maps.LatLng) => {
    if (!map) return;
    map.setCenter(position);
    const target = visibleCenter(pip, rootBox);
    const dx = Math.round(rootBox.w / 2 - target.x);
    const dy = Math.round(rootBox.h / 2 - target.y);
    if (dx || dy) map.panBy(dx, dy);
  });
  const openRoadviewAt = useEffectEvent((target: RoadviewTarget) => {
    setStatus({ kind: 'loading' });
    setRoadview(target);
  });

  useEffect(() => {
    let cancelled = false;
    loadKakaoMaps(appKey)
      .then(() => {
        if (cancelled || !containerRef.current) return;
        const center = new kakao.maps.LatLng(DEFAULT_CENTER.latitude, DEFAULT_CENTER.longitude);
        setMap(new kakao.maps.Map(containerRef.current, { center, level: 5 }));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [appKey]);

  useEffect(() => {
    if (!map) return;
    const registry = markerRefs.current;
    const bounds = new kakao.maps.LatLngBounds();
    for (const marker of markers) {
      const position = new kakao.maps.LatLng(marker.latitude, marker.longitude);
      const el = document.createElement('button');
      el.type = 'button';
      const classes = ['map-marker'];
      if (marker.tone === 'muted') classes.push('map-marker--muted');
      if (marker.name) classes.push('map-marker--named');
      const box = boxMarkers && Boolean(marker.name);
      if (box) classes.push('map-marker--box');
      el.className = classes.join(' ');
      if (box) {
        // 동 라벨과 같은 흰 상자: 테두리만 있는 번호 + 굵은 이름
        const letter = document.createElement('span');
        letter.className = 'map-marker__letter';
        letter.textContent = marker.label;
        const name = document.createElement('strong');
        name.textContent = marker.name ?? '';
        el.append(letter, name);
        el.setAttribute('aria-label', `${marker.label} ${marker.name}`);
      } else if (marker.name) {
        const letter = document.createElement('span');
        letter.className = 'map-marker__letter';
        letter.textContent = marker.label;
        const name = document.createElement('span');
        name.className = 'map-marker__name';
        name.textContent = marker.name;
        el.append(letter, name);
        el.setAttribute('aria-label', `${marker.label} ${marker.name}`);
      } else {
        el.textContent = marker.label;
      }
      el.addEventListener('click', () => handleClick(marker.id));
      el.addEventListener('mouseenter', () => handleHover(marker.id, true));
      el.addEventListener('mouseleave', () => handleHover(marker.id, false));
      // 이름 마커는 말풍선 꼬리가 좌표를 가리키도록 아래쪽을 기준점으로 둔다. 상자 마커는 좌표 바로 아래에 붙인다
      const overlay = new kakao.maps.CustomOverlay({
        position,
        content: el,
        clickable: true,
        ...(box ? { yAnchor: 0 } : marker.name ? { yAnchor: 1.15 } : {}),
      });
      overlay.setMap(map);
      registry.set(marker.id, { el, overlay });
      bounds.extend(position);
    }
    if (markers.length > 0 && (fitKey === undefined || fitted.current.markers !== fitKey)) {
      if (fitKey !== undefined) fitted.current.markers = fitKey;
      if (markers.length === 1) map.setCenter(new kakao.maps.LatLng(markers[0].latitude, markers[0].longitude));
      else map.setBounds(bounds, 90, 90, 90, 90);
    }
    return () => {
      registry.forEach(({ overlay }) => overlay.setMap(null));
      registry.clear();
    };
  }, [map, markers, boxMarkers, fitKey]);

  // 추천 범위 동 경계. 마커보다 아래에 깔리고, 그리면 지도 범위를 경계 전체에 맞춘다.
  useEffect(() => {
    if (!map) return;
    const registry = areaRefs.current;
    const bounds = new kakao.maps.LatLngBounds();
    for (const area of areas) {
      const path = area.rings.map((ring) =>
        ring.map(([lat, lng]) => {
          const point = new kakao.maps.LatLng(lat, lng);
          bounds.extend(point);
          return point;
        }),
      );
      const polygon = new kakao.maps.Polygon({
        path,
        strokeWeight: 2,
        strokeColor: AREA_COLOR,
        strokeOpacity: 0.8,
        strokeStyle: 'shortdash',
        fillColor: AREA_COLOR,
        fillOpacity: 0.08,
      });
      polygon.setMap(map);
      registry.push({ id: area.id, polygon });
    }
    if (fitAreas && areas.some((area) => area.rings.length > 0) && (fitKey === undefined || fitted.current.areas !== fitKey)) {
      if (fitKey !== undefined) fitted.current.areas = fitKey;
      map.setBounds(bounds, 60, 60, 60, 60);
    }
    return () => {
      registry.forEach(({ polygon }) => polygon.setMap(null));
      registry.length = 0;
    };
  }, [map, areas, fitAreas, fitKey]);

  useEffect(() => {
    areaRefs.current.forEach(({ id, polygon }) => {
      const active = id === activeId;
      polygon.setOptions({
        strokeColor: active ? AREA_ACTIVE_COLOR : AREA_COLOR,
        fillColor: active ? AREA_ACTIVE_COLOR : AREA_COLOR,
        fillOpacity: active ? 0.14 : 0.08,
      });
    });
  }, [activeId, map, areas]);

  useEffect(() => {
    if (!map) return;
    const onIdle = () => setZoomLevel(map.getLevel());
    kakao.maps.event.addListener(map, 'idle', onIdle);
    return () => kakao.maps.event.removeListener(map, 'idle', onIdle);
  }, [map]);

  // 범위 안 실거래가 점. 화면에서 가까운 점은 "N건" 묶음 하나로 그리고, 확대하면 풀린다.
  // SPREAD_LEVEL 이하에서는 모두 따로 찍고, 같은 건물 거래는 둥글게 펼친다.
  useEffect(() => {
    if (!map) return;
    const registry = dotRefs.current;
    const overlays: kakao.maps.CustomOverlay[] = [];
    const place = (el: HTMLButtonElement, latitude: number, longitude: number, zIndex: number) => {
      const overlay = new kakao.maps.CustomOverlay({
        position: new kakao.maps.LatLng(latitude, longitude),
        content: el,
        clickable: true,
        zIndex,
      });
      overlay.setMap(map);
      overlays.push(overlay);
      return overlay;
    };
    for (const { dots: group, latitude, longitude } of layoutDots(dots, map, containerRef.current)) {
      const el = document.createElement('button');
      el.type = 'button';
      const allDim = group.every((dot) => dot.dim);
      if (group.length === 1) {
        const [dot] = group;
        el.className = `map-dot${dot.dim ? ' is-dim' : ''}`;
        el.textContent = dot.label;
        el.title = dot.title;
        el.setAttribute('aria-label', dot.title);
        el.addEventListener('click', () => handleDotClick(dot.id));
        registry.set(dot.id, { el, overlay: place(el, latitude, longitude, dot.dim ? 1 : 2) });
        continue;
      }
      const lats = group.map((dot) => dot.latitude);
      const lngs = group.map((dot) => dot.longitude);
      const sameSpot =
        Math.max(...lats) - Math.min(...lats) < SAME_SPOT_DEG && Math.max(...lngs) - Math.min(...lngs) < SAME_SPOT_DEG;
      el.className = `map-dot map-dot--cluster${allDim ? ' is-dim' : ''}`;
      el.textContent = `${group.length}건`;
      el.title = `${sameSpot ? '같은 건물 거래' : '거래'} ${group.length}건 · 누르면 확대해서 하나씩 보기`;
      el.setAttribute('aria-label', el.title);
      el.addEventListener('click', () => {
        // 같은 건물이면 경계 맞추기로는 더 확대되지 않으므로, 펼쳐 보이는 레벨로 바로 확대한다
        if (sameSpot) {
          map.setCenter(new kakao.maps.LatLng(latitude, longitude));
          map.setLevel(SPREAD_LEVEL, { animate: false });
          return;
        }
        const bounds = new kakao.maps.LatLngBounds();
        group.forEach((dot) => bounds.extend(new kakao.maps.LatLng(dot.latitude, dot.longitude)));
        map.setBounds(bounds, 60, 60, 60, 60);
      });
      const overlay = place(el, latitude, longitude, allDim ? 1 : 2);
      group.forEach((dot) => registry.set(dot.id, { el, overlay }));
    }
    return () => {
      overlays.forEach((overlay) => overlay.setMap(null));
      registry.clear();
    };
  }, [map, dots, zoomLevel]);

  // 동 시세 라벨. 점·마커보다 아래에 깔고, 좌표 바로 아래에 붙인다(같은 자리 이름 마커는 좌표 위에 선다)
  useEffect(() => {
    if (!map) return;
    const overlays = labels.map((label) => {
      const el = document.createElement('div');
      el.className = 'map-label';
      const title = document.createElement('strong');
      title.textContent = label.title;
      el.append(title);
      if (label.text) {
        const text = document.createElement('span');
        text.textContent = label.text;
        el.append(text);
      }
      const overlay = new kakao.maps.CustomOverlay({
        position: new kakao.maps.LatLng(label.latitude, label.longitude),
        content: el,
        yAnchor: 0,
        zIndex: 0,
      });
      overlay.setMap(map);
      return overlay;
    });
    return () => overlays.forEach((overlay) => overlay.setMap(null));
  }, [map, labels]);

  useEffect(() => {
    // 묶음 요소는 여러 id가 함께 가리키므로, 먼저 모두 끄고 고른 거래의 요소만 켠다
    dotRefs.current.forEach(({ el, overlay }) => {
      el.classList.remove('is-active');
      overlay.setZIndex(el.classList.contains('is-dim') ? 1 : 2);
    });
    const active = activeDotId === null ? undefined : dotRefs.current.get(activeDotId);
    if (active) {
      active.el.classList.add('is-active');
      active.overlay.setZIndex(5);
    }
  }, [activeDotId, map, dots, zoomLevel]);

  // 마커를 새로 그린 뒤에도 강조가 다시 적용되도록 map·markers에도 반응한다.
  useEffect(() => {
    markerRefs.current.forEach(({ el, overlay }, id) => {
      const active = id === activeId;
      el.classList.toggle('is-active', active);
      overlay.setZIndex(active ? 3 : 1);
    });
  }, [activeId, map, markers]);

  useEffect(() => {
    if (!map || !focus) return;
    const root = rootRef.current?.getBoundingClientRect();
    const cover = focusCover?.current?.getBoundingClientRect();
    const covered =
      root && cover
        ? coveredRect(
            { x: root.left, y: root.top, w: root.width, h: root.height },
            { x: cover.left, y: cover.top, w: cover.width, h: cover.height },
          )
        : null;
    if (focus.rings && focus.rings.length > 0) {
      const bounds = new kakao.maps.LatLngBounds();
      focus.rings.forEach((ring) => ring.forEach(([lat, lng]) => bounds.extend(new kakao.maps.LatLng(lat, lng))));
      // 왼쪽에 붙은 창(집 정보)이 가리면 그 폭만큼 왼쪽 여백을 더 둔다
      const coverLeft = covered && covered.x < 8 && root && covered.w < root.width ? covered.w : 0;
      map.setBounds(bounds, 60, 60, 60, 60 + coverLeft);
      return;
    }
    map.setLevel(focus.level ?? 4);
    map.setCenter(new kakao.maps.LatLng(focus.latitude, focus.longitude));
    if (!root || !covered) return;
    const box = { w: root.width, h: root.height };
    // 카드는 내용을 불러오며 위로 자라므로 지도 세로 전체를 가린다고 보고 옆의 빈 곳 가운데로 옮긴다
    const target = visibleCenter({ ...covered, y: 0, h: box.h }, box);
    const dx = Math.round(box.w / 2 - target.x);
    const dy = Math.round(box.h / 2 - target.y);
    if (dx || dy) map.panBy(dx, dy);
  }, [map, focus, focusCover]);

  useEffect(() => {
    if (!map || !pin) return;
    const el = document.createElement('div');
    el.className = 'map-pin';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `검색한 주소 ${pin.name}`);
    el.innerHTML = PIN_SVG;
    // 핀 끝이 좌표를 가리키고, 후보지·추천 마커보다 위에 보이게 한다
    const overlay = new kakao.maps.CustomOverlay({
      position: new kakao.maps.LatLng(pin.latitude, pin.longitude),
      content: el,
      yAnchor: 1,
      zIndex: 5,
    });
    overlay.setMap(map);
    return () => overlay.setMap(null);
  }, [map, pin]);

  // 경사도: 지형도(음영기복) 타일 / 로드뷰: 로드뷰가 있는 길을 파랗게 겹치고, 지도를 누르면 그 자리 로드뷰를 연다
  useEffect(() => {
    if (!map) return;
    const overlay =
      layer === 'terrain' ? kakao.maps.MapTypeId.TERRAIN : layer === 'roadview' ? kakao.maps.MapTypeId.ROADVIEW : null;
    if (overlay === null) return;
    map.addOverlayMapTypeId(overlay);
    const onClick = (event: { latLng: kakao.maps.LatLng }) =>
      openRoadviewAt({ latitude: event.latLng.getLat(), longitude: event.latLng.getLng() });
    if (layer === 'roadview') kakao.maps.event.addListener(map, 'click', onClick);
    return () => {
      map.removeOverlayMapTypeId(overlay);
      if (layer === 'roadview') kakao.maps.event.removeListener(map, 'click', onClick);
    };
  }, [map, layer]);

  const closeRoadview = () => setRoadview(null);

  const [roadviewRequest, setRoadviewRequest] = useState(roadviewAt);
  if (roadviewAt !== roadviewRequest) {
    setRoadviewRequest(roadviewAt);
    if (roadviewAt) {
      setStatus({ kind: 'loading' });
      setRoadview(roadviewAt);
    } else {
      setRoadview(null);
    }
  }

  useEffect(() => {
    notifyRoadview(roadview !== null);
  }, [roadview]);

  // 로드뷰 창: 반경 안의 가장 가까운 파노라마를 띄우고, 지도에 지금 보는 자리(캐릭터)·방향(부채꼴)을 표시한다.
  // 장소(target.name)가 있으면 그쪽을 바라보게 돌린다.
  useEffect(() => {
    if (!map || !roadview || !roadviewRef.current) return;
    const requested = new kakao.maps.LatLng(roadview.latitude, roadview.longitude);
    // 로드뷰 창 하나에 뷰어는 하나만 만든다. 같은 칸에 뷰어를 또 만들면(개발 모드의 effect 두 번 실행 등) 사진을 불러오지 못한다.
    // 창을 닫으면 칸이 없어지므로 다음에 열 때 새로 만든다.
    const container = roadviewRef.current;
    if (viewerRef.current?.container !== container) {
      viewerRef.current = { container, viewer: new kakao.maps.Roadview(container) };
    }
    const { viewer } = viewerRef.current;
    const pinEl = document.createElement('div');
    pinEl.className = 'map-roadview-pin';
    pinEl.innerHTML = `<span class="map-roadview-pin__cone"></span><span class="map-roadview-pin__ground"></span>${WALKER_SVG}`;
    pinEl.setAttribute('aria-hidden', 'true');
    const pin = new kakao.maps.CustomOverlay({ position: requested, content: pinEl, zIndex: 4 });
    let cancelled = false;
    let attached = false;
    let frame = 0;

    const drawPin = () => {
      frame = 0;
      if (cancelled) return;
      // 지도에는 처음 한 번만 붙이고, 그 뒤로는 자리·방향만 바꾼다.
      if (!attached) {
        pin.setMap(map);
        attached = true;
      }
      pin.setPosition(viewer.getPosition());
      pinEl.style.setProperty('--pan', `${viewer.getViewpoint().pan}deg`);
    };
    // 카카오 로드뷰는 시점을 한 번 바꿔도 viewpoint_changed를 여러 번(실측 4번) 보내므로 한 프레임에 한 번만 그린다.
    const syncPin = () => {
      if (!frame) frame = requestAnimationFrame(drawPin);
    };
    const onInit = () => {
      if (cancelled) return;
      const position = viewer.getPosition();
      const here = { latitude: position.getLat(), longitude: position.getLng() };
      setStatus({ kind: 'found', distance: Math.round(distanceMeters(here, roadview)) });
      if (roadview.name) {
        viewer.setViewpoint({ pan: bearingDegrees(here, roadview), tilt: 0, zoom: 0 });
      }
      drawPin();
      reveal(position);
    };
    kakao.maps.event.addListener(viewer, 'init', onInit);
    kakao.maps.event.addListener(viewer, 'position_changed', syncPin);
    kakao.maps.event.addListener(viewer, 'viewpoint_changed', syncPin);

    nearestPanoId(roadview.latitude, roadview.longitude, ROADVIEW_RADIUS_M)
      .then((panoId) => {
        if (cancelled) return;
        if (panoId === null) {
          // 로드뷰가 없는 자리도 어디를 확인했는지 보이게 빨간 캐릭터로 표시한다 (방향 부채꼴은 숨긴다)
          setStatus({ kind: 'none' });
          pinEl.classList.add('is-none');
          pin.setMap(map);
          attached = true;
          reveal(requested);
          return;
        }
        // 판정은 파노라마가 있는지로 바로 알 수 있으니, 사진을 다 불러오기 전에 먼저 알린다.
        setStatus({ kind: 'found', distance: null });
        viewer.setPanoId(panoId, requested);
      })
      .catch(() => {
        if (!cancelled) setStatus({ kind: 'none' });
      });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      kakao.maps.event.removeListener(viewer, 'init', onInit);
      kakao.maps.event.removeListener(viewer, 'position_changed', syncPin);
      kakao.maps.event.removeListener(viewer, 'viewpoint_changed', syncPin);
      pin.setMap(null);
    };
  }, [map, roadview]);

  // 창 크기가 바뀌면 지도·로드뷰를 새 크기에 맞춘다(카카오 지도는 컨테이너 크기를 스스로 다시 재지 않는다).
  useEffect(() => {
    if (!map) return;
    const target = roadviewRef.current;
    const relayout = () => {
      map.relayout();
      viewerRef.current?.viewer.relayout();
    };
    relayout();
    if (!target || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(relayout);
    observer.observe(target);
    return () => observer.disconnect();
  }, [map, roadview]);

  // 지도 영역 크기를 재 둔다(PiP 창을 지도 안에 맞추는 데 쓴다).
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setRootBox({ w: entry.contentRect.width, h: entry.contentRect.height }),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // Esc로 로드뷰를 닫는다.
  useEffect(() => {
    if (!roadview) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setRoadview(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [roadview]);

  // 창을 끌어 옮기거나(머리줄) 모서리를 끌어 크기를 바꾼다. 크기를 바꾸면 끝날 때 기억한다.
  const drag = (e: PointerEvent<HTMLElement>, apply: (dx: number, dy: number) => Rect, remember: boolean) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    let last: Rect | null = null;
    const move = (ev: globalThis.PointerEvent) => {
      last = apply(ev.clientX - startX, ev.clientY - startY);
      setPlaced(last);
    };
    const stop = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', stop);
      el.removeEventListener('pointercancel', stop);
      if (remember && last && !isFull(last, rootBox)) {
        setPipSize({ w: last.w, h: last.h });
        savePipSize(last);
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  };

  const startMove = (e: PointerEvent<HTMLElement>) => {
    if (!pip || (e.target as HTMLElement).closest('button')) return;
    drag(e, (dx, dy) => moveRect(pip, dx, dy, rootBox), false);
  };

  const startResize = (corner: 'nw' | 'se') => (e: PointerEvent<HTMLElement>) => {
    if (!pip) return;
    e.stopPropagation();
    drag(e, (dx, dy) => resizeRect(pip, corner, dx, dy, rootBox), true);
  };

  // 왼쪽 위 손잡이에서 방향키: ←↑ 키우기, →↓ 줄이기 (오른쪽 아래 모서리는 그대로)
  const resizeByKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!pip) return;
    const step = e.shiftKey ? 60 : 20;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (!(e.key in delta)) return;
    e.preventDefault();
    const next = resizeRect(pip, 'nw', delta[e.key][0], delta[e.key][1], rootBox);
    setPlaced(next);
    setPipSize({ w: next.w, h: next.h });
    savePipSize(next);
  };

  const applyPreset = (preset: PresetId) => {
    const next = dockedRect(rootBox, null, preset);
    setPlaced(next);
    if (preset !== 'large') {
      setPipSize({ w: next.w, h: next.h });
      savePipSize(next);
    }
  };

  const lookAtTarget = () => {
    const viewer = viewerRef.current?.viewer;
    if (!viewer || !roadview) return;
    const position = viewer.getPosition();
    const here = { latitude: position.getLat(), longitude: position.getLng() };
    viewer.setViewpoint({ pan: bearingDegrees(here, roadview), tilt: 0, zoom: 0 });
  };

  const zoom = (delta: number) => {
    if (map) map.setLevel(map.getLevel() + delta, { animate: true });
  };

  const LAYERS: { id: MapLayer; label: string }[] = [
    { id: 'map', label: '지도' },
    { id: 'terrain', label: '경사도' },
    { id: 'roadview', label: '로드뷰' },
  ];

  const open = roadview !== null;
  const noticeKey = layer === 'map' ? (info?.title ?? '') : layer;
  const noticeClosed = closedNotice === noticeKey;
  const fadingNotice = noticeClosed || (autoHideLayerNotice && layer !== 'map' && !showLayerNotice);

  const statusDetail =
    status.kind === 'found'
      ? status.distance === null
        ? `${ROADVIEW_RADIUS_M}m 안에 로드뷰 길이 있어요 · 사진을 불러오는 중`
        : `로드뷰 길까지 ${status.distance}m${roadview?.name ? ` · ${roadview.name} 쪽을 보고 있어요` : ''}`
      : status.kind === 'none'
        ? `${ROADVIEW_RADIUS_M}m 안에 로드뷰 길이 없어요.${layer === 'roadview' ? ' 파란 길 위를 눌러 보세요.' : ''}`
        : null;

  return (
    <div ref={rootRef} className={`map-view${open ? ' has-roadview' : ''}${full ? ' is-roadview-full' : ''}`}>
      <div ref={containerRef} className="map-view__canvas" />
      {failed && <p className="map-view__message">지도를 불러오지 못했어요.</p>}
      {controls && (
        <>
          <div className="map-view__segment" role="group" aria-label="지도 보기 방식">
            {LAYERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={layer === item.id ? 'is-active' : undefined}
                aria-pressed={layer === item.id}
                onClick={() => selectLayer(item.id)}
                disabled={!map}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="map-view__zoom">
            <button type="button" aria-label="확대" onClick={() => zoom(-1)} disabled={!map}>
              +
            </button>
            <button type="button" aria-label="축소" onClick={() => zoom(1)} disabled={!map}>
              −
            </button>
          </div>
        </>
      )}
      {(info || layer !== 'map') && !open && (
        <div
          key={noticeKey}
          className={`map-view__info${fadingNotice ? ' map-view__info--fade-out' : ''}${layer === 'map' && autoHideLayerNotice && !noticeClosed ? ' map-view__info--timed' : ''}`}
          role="status"
        >
          <button
            type="button"
            className="map-view__info-close"
            aria-label="안내 닫기"
            title="닫기"
            tabIndex={fadingNotice ? -1 : undefined}
            onClick={() => setClosedNotice(noticeKey)}
          >
            ×
          </button>
          {layer === 'terrain' ? (
            <>
              <strong>경사도 보기</strong>
              <span>지형 음영으로 언덕을 보여줘요. 후보지별 경사 수치는 상세에서 확인하세요.</span>
            </>
          ) : layer === 'roadview' ? (
            <>
              <strong>로드뷰 보기 · 차량 진입</strong>
              <span>
                파란 길은 로드뷰 촬영 차량이 다닌 길이라 <b>차량 진입 가능</b>, 파란 길이 {ROADVIEW_RADIUS_M}m 안에 없으면{' '}
                <b>진입 불가</b>로 봐요. 지도를 누르면 그 자리를 확인하고 로드뷰를 열어요.
              </span>
            </>
          ) : (
            info && (
              <>
                <strong>{info.title}</strong>
                {info.detail && <span>{info.detail}</span>}
              </>
            )
          )}
        </div>
      )}
      {roadview && (
        <section
          className={`map-view__roadview${full ? ' is-full' : ''}`}
          style={pip ? { left: pip.x, top: pip.y, width: pip.w, height: pip.h } : { visibility: 'hidden' }}
          aria-label="로드뷰"
        >
          <span
            className="map-view__roadview-corner map-view__roadview-corner--nw"
            role="separator"
            aria-label="로드뷰 창 크기 조절 (방향키: ←↑ 키우기, →↓ 줄이기)"
            tabIndex={0}
            onPointerDown={startResize('nw')}
            onKeyDown={resizeByKey}
          />
          <span
            className="map-view__roadview-corner map-view__roadview-corner--se"
            aria-hidden="true"
            onPointerDown={startResize('se')}
          />
          <div
            className="map-view__roadview-bar"
            title="끌어서 옮기기 · 두 번 누르면 크게/보통"
            onPointerDown={startMove}
            onDoubleClick={(e) => {
              if (!(e.target as HTMLElement).closest('button')) applyPreset(full ? 'medium' : 'large');
            }}
          >
            {/* 창 크기와 상관없이 머리줄은 판정 한 줄 + 단추 한 줄로 같게 둔다.
                거리·방향 같은 자세한 설명은 화면에는 숨기고 툴팁과 스크린 리더로만 알린다. */}
            <p className={`map-view__roadview-status is-${status.kind}`} role="status" title={statusDetail ?? undefined}>
              {status.kind === 'loading' && '로드뷰를 찾고 있어요…'}
              {status.kind === 'found' && <b>차량 진입 가능</b>}
              {status.kind === 'none' && <b>차량 진입 불가</b>}
              {statusDetail && <span className="map-view__roadview-detail">{statusDetail}</span>}
            </p>
            <div className="map-view__roadview-actions">
              {roadview.name && status.kind === 'found' && (
                <button type="button" onClick={lookAtTarget} title={`${roadview.name} 쪽으로 시점 돌리기`}>
                  후보지 쪽 보기
                </button>
              )}
              <div className="map-view__roadview-sizes" role="group" aria-label="로드뷰 크기">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={preset.id === 'large' ? full : undefined}
                    onClick={() => applyPreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <button type="button" className="map-view__roadview-close" onClick={closeRoadview}>
                닫기
              </button>
            </div>
          </div>
          <div ref={roadviewRef} className="map-view__roadview-canvas" />
          {status.kind === 'none' && (
            <p className="map-view__roadview-note">
              이 근처({ROADVIEW_RADIUS_M}m 안)에는 로드뷰가 없어요. 로드뷰 촬영 차량이 다니지 않은 곳이라 차량 진입 불가로 봐요.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

interface DotPlacement {
  dots: MapDot[];
  latitude: number;
  longitude: number;
}

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

// 점을 어디에 어떻게 찍을지 정한다. 지금 보이는 지도 영역과 화면 크기로 픽셀당 위도·경도를 구해,
// - SPREAD_LEVEL보다 멀리 보면 DOT_CELL_PX 격자 칸마다 모아 묶음 하나로(자리는 평균)
// - SPREAD_LEVEL 이하면 하나씩, 같은 자리 거래는 그 자리를 중심으로 반지름 SPREAD_PX 원 위에 고르게 펼친다
// 화면 크기를 모르면(그리기 전) 묶지도 펼치지도 않는다.
const SPREAD_PX = 26;
function layoutDots(dots: MapDot[], map: kakao.maps.Map, container: HTMLElement | null): DotPlacement[] {
  const alone = (dot: MapDot): DotPlacement => ({ dots: [dot], latitude: dot.latitude, longitude: dot.longitude });
  const width = container?.clientWidth ?? 0;
  const height = container?.clientHeight ?? 0;
  if (dots.length < 2 || width === 0 || height === 0) return dots.map(alone);
  const bounds = map.getBounds();
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const latPerPx = (ne.getLat() - sw.getLat()) / height;
  const lngPerPx = (ne.getLng() - sw.getLng()) / width;
  if (!(latPerPx > 0) || !(lngPerPx > 0)) return dots.map(alone);

  if (map.getLevel() <= SPREAD_LEVEL) {
    const spots = new Map<string, MapDot[]>();
    for (const dot of dots) {
      const key = `${Math.round(dot.latitude / SAME_SPOT_DEG)}:${Math.round(dot.longitude / SAME_SPOT_DEG)}`;
      const spot = spots.get(key);
      if (spot) spot.push(dot);
      else spots.set(key, [dot]);
    }
    return [...spots.values()].flatMap((spot) => {
      if (spot.length === 1) return spot.map(alone);
      const lat = average(spot.map((dot) => dot.latitude));
      const lng = average(spot.map((dot) => dot.longitude));
      // 많으면 원을 키워 겹치지 않게 한다 (점 하나 약 26px 폭)
      const radius = Math.max(SPREAD_PX, (spot.length * 28) / (2 * Math.PI));
      return spot.map((dot, i) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * i) / spot.length;
        // 화면 y는 아래로 늘고 위도는 위로 늘어서 부호가 반대다
        return {
          dots: [dot],
          latitude: lat - Math.sin(angle) * radius * latPerPx,
          longitude: lng + Math.cos(angle) * radius * lngPerPx,
        };
      });
    });
  }

  const cellLat = latPerPx * DOT_CELL_PX;
  const cellLng = lngPerPx * DOT_CELL_PX;
  const cells = new Map<string, MapDot[]>();
  for (const dot of dots) {
    const key = `${Math.floor(dot.latitude / cellLat)}:${Math.floor(dot.longitude / cellLng)}`;
    const cell = cells.get(key);
    if (cell) cell.push(dot);
    else cells.set(key, [dot]);
  }
  return [...cells.values()].map((cell) =>
    cell.length === 1
      ? alone(cell[0])
      : { dots: cell, latitude: average(cell.map((d) => d.latitude)), longitude: average(cell.map((d) => d.longitude)) },
  );
}
