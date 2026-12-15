import { useState, type CSSProperties, type RefObject, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

// 왼쪽 패널에 붙은 변(왼쪽)은 두고, 나머지 세 변과 오른쪽 두 모서리를 끌어 크기를 바꾼다.
const GRIPS = ['n', 's', 'e', 'ne', 'se'] as const;
type Grip = (typeof GRIPS)[number];

const MIN_WIDTH = 320;
const MIN_HEIGHT = 240;
// 지도 오른쪽에 남길 폭 (CSS max-width와 같다)
const RIGHT_GAP = 24;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// 추천 위치의 집 정보 창. 왼쪽 패널 오른쪽에 펼쳐진다(모바일은 전체 화면이고 크기를 바꾸지 않는다).
// 크기는 CSS 변수로만 넘겨서 모바일 규칙(전체 화면)이 그대로 이긴다.
// ref: 지도가 이 창에 가리지 않는 곳으로 옮길 때 쓴다
export default function DealsDrawer({
  ref,
  label,
  onClose,
  children,
}: {
  ref: RefObject<HTMLDivElement | null>;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [size, setSize] = useState<{ width: number; top: number; bottom: number } | null>(null);

  const startResize = (grip: Grip) => (e: ReactPointerEvent<HTMLDivElement>) => {
    const drawer = ref.current;
    const frame = drawer?.offsetParent as HTMLElement | null;
    if (!drawer || !frame || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const frameHeight = frame.clientHeight;
    const maxWidth = frame.clientWidth - drawer.offsetLeft - RIGHT_GAP;
    const start = {
      x: e.clientX,
      y: e.clientY,
      width: drawer.offsetWidth,
      top: drawer.offsetTop,
      bottom: frameHeight - drawer.offsetTop - drawer.offsetHeight,
    };
    const move = (event: PointerEvent) => {
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      let { width, top, bottom } = start;
      if (grip.includes('e')) width = clamp(start.width + dx, Math.min(MIN_WIDTH, maxWidth), maxWidth);
      if (grip.includes('n')) top = clamp(start.top + dy, 0, frameHeight - start.bottom - MIN_HEIGHT);
      if (grip.includes('s')) bottom = clamp(start.bottom - dy, 0, frameHeight - start.top - MIN_HEIGHT);
      setSize({ width, top, bottom });
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const style = size
    ? ({
        '--deals-drawer-width': `${size.width}px`,
        '--deals-drawer-top': `${size.top}px`,
        '--deals-drawer-bottom': `${size.bottom}px`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      ref={ref}
      className="deals-drawer"
      role="dialog"
      aria-modal="false"
      aria-label={label}
      style={style}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="deals-drawer__scroll">{children}</div>
      {GRIPS.map((grip) => (
        <div
          key={grip}
          className={`deals-drawer__grip deals-drawer__grip--${grip}`}
          aria-hidden="true"
          onPointerDown={startResize(grip)}
        />
      ))}
    </div>
  );
}
