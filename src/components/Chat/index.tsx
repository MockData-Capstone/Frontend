import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CHAT_MAX_LENGTH, type Chat, type PendingMessage } from '../../hooks/useChat';
import { bundleTitle, groupTourMessages, type ChatEntry } from '../../lib/tourChat';
import { chatDayKey, formatChatClock, formatChatDay, formatChatTime } from '../../lib/time';
import type { MemberProfile } from '../../types';
import type { ChatMessage, SharedPlace } from '../../types/search';
import Avatar from '../Avatar';
import MemberProfileModal from '../MemberProfileModal';
import SharedPlaceCard from '../SharedPlaceCard';
import './Chat.css';

// 11 그룹 홈의 대화 (CHAT-01·02, UI v0.4 §6). 목록과 입력창을 따로 내보낸다 — 11 왼쪽 패널에서 둘 사이에
// "함께 정한 조건"·추천 위치·[대화 분석하기]가 들어간다. 상태는 hooks/useChat이 들고 있다.
// 그룹 대화에서는 집보기 화면에서 보낸 메시지를 "지민 님의 집보기 · 후보지 · 대화 n개" 묶음으로 접고, 누르면 펼친다 (집보기 설계 B5).
// 집보기 화면은 묶지 않고 맨 위에 "집보기 시작" 줄을 둔다 (startLabel).
// 그룹 대화는 날이 바뀔 때 "2026년 11월 30일" 구분선을 넣고, 말풍선 옆에는 시각만 둔다 (2026-12-06 Figma 개선안).

const DEFAULT_EMPTY_TEXT = '아직 대화가 없어요. 원하는 동네와 조건을 이야기해 보세요.';

// 맨 아래에서 이만큼 안을 보고 있으면 새 메시지가 올 때 따라 내려간다.
const STICK_THRESHOLD_PX = 80;
// 맨 위에서 이만큼 안으로 올라오면 이전 기록을 불러온다.
const LOAD_OLDER_THRESHOLD_PX = 60;

export function ChatMessageList({
  chat,
  meId,
  workspaceId,
  bundleTours = true,
  startLabel,
  emptyText = DEFAULT_EMPTY_TEXT,
  dayDividers = bundleTours,
  tourPanelHost,
  onOpenPlace,
}: {
  chat: Chat;
  meId: number | null;
  workspaceId: number;
  // 집보기 대화를 묶음으로 접는다 (그룹 대화). 집보기 화면은 false
  bundleTours?: boolean;
  // 목록 맨 위 구분 줄 (집보기 화면: "집보기 시작 · 오후 3:05")
  startLabel?: string;
  emptyText?: string;
  // 날짜 구분선을 넣고 말풍선 시각에서 날짜를 뺀다. 기본은 그룹 대화(bundleTours)일 때만
  dayDividers?: boolean;
  tourPanelHost?: HTMLElement | null;
  // 공유한 집 주소 카드의 [지도에서 보기]. 없으면(집보기 화면) 버튼을 두지 않는다
  onOpenPlace?: (place: SharedPlace) => void;
}) {
  // 상대 프로필을 누르면 프로필 팝업을 연다 (MEM-07).
  const [profileTarget, setProfileTarget] = useState<MemberProfile | null>(null);
  // 펼친 집보기 묶음 (ChatEntry key)
  const [openBundles, setOpenBundles] = useState<ReadonlySet<string>>(() => new Set());
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 769px)').matches);
  const [selectedTourMessage, setSelectedTourMessage] = useState<number | null>(null);
  const [tourPanelAnchor, setTourPanelAnchor] = useState<HTMLButtonElement | null>(null);
  const tourPanelId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  // 이전 기록을 위에 붙이기 직전의 스크롤 — 붙인 뒤에도 보던 메시지가 그 자리에 있게 한다.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const pendingCount = useRef(0);

  useEffect(() => {
    if (!tourPanelHost) return;
    const query = window.matchMedia('(min-width: 769px)');
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [tourPanelHost]);

  const firstId = chat.messages[0]?.messageId ?? null;
  const lastKey = chat.pending.at(-1)?.clientMessageId ?? chat.messages.at(-1)?.messageId ?? null;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // 내가 새로 보낸 메시지는 어디를 보고 있었든 보이게 내려간다.
    if (chat.pending.length > pendingCount.current) stickToBottom.current = true;
    pendingCount.current = chat.pending.length;
    if (anchor.current) {
      if (chat.loadingOlder) return;
      list.scrollTop = list.scrollHeight - anchor.current.height + anchor.current.top;
      anchor.current = null;
      return;
    }
    if (stickToBottom.current) list.scrollTop = list.scrollHeight;
  }, [firstId, lastKey, chat.status, chat.loadingOlder, chat.pending.length]);

  // 아래 칸(조건·추천 위치)이 커져 목록 높이가 줄어도, 맨 아래를 보고 있었으면 맨 아래에 둔다.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const handleScroll = () => {
    const list = listRef.current;
    if (!list) return;
    stickToBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < STICK_THRESHOLD_PX;
    if (list.scrollTop < LOAD_OLDER_THRESHOLD_PX && chat.hasOlder && !chat.loadingOlder) {
      anchor.current = { height: list.scrollHeight, top: list.scrollTop };
      chat.loadOlder();
    }
  };

  const isMine = (message: ChatMessage) => meId !== null && message.sender?.userId === meId;
  const entries: ChatEntry[] = bundleTours
    ? groupTourMessages(chat.messages)
    : chat.messages.map((message) => ({ kind: 'message', message }));
  const panelMode = desktop && Boolean(tourPanelHost);
  const selectedBundle = panelMode && selectedTourMessage !== null
    ? entries.find((entry) => entry.kind === 'bundle' && entry.messages.some(({ messageId }) => messageId === selectedTourMessage))
    : undefined;

  // 다른 멤버의 메시지는 보낸 사람이 바뀔 때만 이름을 붙인다. 묶음 앞뒤와 묶음 안 첫 메시지에서는 다시 붙인다.
  const renderMessages = (messages: ChatMessage[], previous: ChatMessage | undefined) =>
    messages.map((message, i) => {
      const before = i === 0 ? previous : messages[i - 1];
      const showSender =
        !isMine(message) &&
        message.sender !== null &&
        (before === undefined || before.sender?.userId !== message.sender.userId);
      return (
        <MessageItem
          key={message.messageId}
          message={message}
          mine={isMine(message)}
          showSender={showSender}
          clockOnly={dayDividers}
          onOpenProfile={setProfileTarget}
          onOpenPlace={onOpenPlace}
        />
      );
    });

  const toggleBundle = (key: string) =>
    setOpenBundles((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <div className="chat-messages" ref={listRef} onScroll={handleScroll} role="log" aria-label="대화">
      {chat.loadingOlder && <p className="chat-messages__hint">이전 대화를 불러오는 중...</p>}
      {chat.status === 'loading' && <p className="chat-messages__hint">불러오는 중...</p>}
      {chat.status === 'error' && (
        <div className="chat-messages__status">
          <p className="chat-messages__error">{chat.error}</p>
          <button type="button" className="button button--secondary" onClick={chat.reload}>
            다시 불러오기
          </button>
        </div>
      )}
      {startLabel && chat.status === 'ready' && !chat.hasOlder && <p className="chat-divider">{startLabel}</p>}
      {chat.status === 'ready' && chat.messages.length === 0 && chat.pending.length === 0 && (
        <p className="chat-messages__hint">{emptyText}</p>
      )}
      <ol className="chat-messages__list">
        {entries.map((entry, i) => {
          const before = entries[i - 1];
          const at = entryTime(entry);
          // 날이 바뀌면 구분선을 넣고, 다음 메시지에는 보낸 사람을 다시 붙인다
          const newDay = dayDividers && chatDayKey(at) !== (before ? chatDayKey(entryTime(before)) : null);
          const divider = newDay ? (
            <li key={`day-${at}`} className="chat-day" aria-label={formatChatDay(at)}>
              <span>{formatChatDay(at)}</span>
            </li>
          ) : null;
          if (entry.kind === 'bundle') {
            return [
              divider,
              <TourBundle
                key={entry.key}
                entry={entry}
                clockOnly={dayDividers}
                open={panelMode ? selectedBundle === entry : openBundles.has(entry.key)}
                panelId={panelMode ? tourPanelId : undefined}
                panelAnchorRef={panelMode && selectedBundle === entry ? setTourPanelAnchor : undefined}
                onToggle={() => {
                  if (panelMode) setSelectedTourMessage(selectedBundle === entry ? null : entry.messages[0].messageId);
                  else toggleBundle(entry.key);
                }}
              >
                {!panelMode && openBundles.has(entry.key) && renderMessages(entry.messages, undefined)}
              </TourBundle>,
            ];
          }
          const previous = !newDay && before?.kind === 'message' ? before.message : undefined;
          return [divider, renderMessages([entry.message], previous)[0]];
        })}
        {dayDividers && chat.pending.length > 0 && (() => {
          // 보내는 중인 메시지는 오늘 날짜다. 마지막 메시지가 다른 날이면 오늘 구분선을 먼저 넣는다
          const today = new Date().toISOString();
          const last = entries.at(-1);
          if (last && chatDayKey(entryTime(last)) === chatDayKey(today)) return null;
          return (
            <li className="chat-day" aria-label={formatChatDay(today)}>
              <span>{formatChatDay(today)}</span>
            </li>
          );
        })()}
        {chat.pending.map((item) => (
          <PendingItem key={item.clientMessageId} item={item} onRetry={chat.retry} onDiscard={chat.discard} />
        ))}
      </ol>
      {tourPanelHost && tourPanelAnchor && selectedBundle?.kind === 'bundle' && createPortal(
        <TourChatPanel
          id={tourPanelId}
          title={bundleTitle(selectedBundle.tour, selectedBundle.messages.length)}
          anchor={tourPanelAnchor}
          host={tourPanelHost}
        >
          {renderMessages(selectedBundle.messages, undefined)}
        </TourChatPanel>,
        tourPanelHost,
      )}
      <MemberProfileModal workspaceId={workspaceId} member={profileTarget} onClose={() => setProfileTarget(null)} />
    </div>
  );
}

// 크기 조절 손잡이: 네 변과 네 모서리. 위·왼쪽을 끌면 창 위치도 같이 옮긴다.
const GRIPS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
type Grip = (typeof GRIPS)[number];
const PANEL_MIN_WIDTH = 260;
const PANEL_MIN_HEIGHT = 220;

function TourChatPanel({ id, title, anchor, host, children }: {
  id: string;
  title: string;
  anchor: HTMLButtonElement;
  host: HTMLElement;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLElement>(null);
  // 사용자가 끌어서 옮긴 만큼(위·왼쪽 손잡이). 기본 위치는 대화 줄 오른쪽이다.
  const shift = useRef({ x: 0, y: 0 });
  const positionRef = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const list = anchor.closest('.chat-messages');
    if (!panel || !list) return;

    const position = () => {
      const row = anchor.getBoundingClientRect();
      const viewport = list.getBoundingClientRect();
      const map = host.getBoundingClientRect();
      const topLimit = 48;
      const bottomLimit = Math.max(topLimit, map.height - panel.offsetHeight - 12);
      const left = row.right - map.left + 4 + shift.current.x;
      panel.style.left = `${Math.max(8, Math.min(left, map.width - panel.offsetWidth - 8))}px`;
      panel.style.top = `${Math.min(bottomLimit, Math.max(topLimit, row.top - map.top - 8 + shift.current.y))}px`;
      panel.style.visibility = row.bottom > viewport.top && row.top < viewport.bottom ? 'visible' : 'hidden';
    };
    positionRef.current = position;

    position();
    const observer = new ResizeObserver(position);
    observer.observe(host);
    observer.observe(list);
    observer.observe(anchor);
    // 크기를 바꾸면 지도 칸 안에 들어오게 위치를 다시 맞춘다
    observer.observe(panel);
    list.addEventListener('scroll', position, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener('scroll', position);
    };
  }, [anchor, host]);

  const startResize = (grip: Grip) => (e: ReactPointerEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const start = { px: e.clientX, py: e.clientY, w: panel.offsetWidth, h: panel.offsetHeight, sx: shift.current.x, sy: shift.current.y };
    const map = host.getBoundingClientRect();
    const maxW = map.width - 16;
    const maxH = map.height - 60;
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.px;
      const dy = ev.clientY - start.py;
      let w = start.w;
      let h = start.h;
      if (grip.includes('e')) w = clamp(start.w + dx, PANEL_MIN_WIDTH, maxW);
      if (grip.includes('w')) w = clamp(start.w - dx, PANEL_MIN_WIDTH, maxW);
      if (grip.includes('s')) h = clamp(start.h + dy, PANEL_MIN_HEIGHT, maxH);
      if (grip.includes('n')) h = clamp(start.h - dy, PANEL_MIN_HEIGHT, maxH);
      // 위·왼쪽 손잡이는 반대편 변이 제자리에 있도록 늘어난 만큼 창을 옮긴다
      shift.current = {
        x: grip.includes('w') ? start.sx - (w - start.w) : shift.current.x,
        y: grip.includes('n') ? start.sy - (h - start.h) : shift.current.y,
      };
      panel.style.width = `${w}px`;
      panel.style.height = `${h}px`;
      positionRef.current();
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

  return (
    <section ref={panelRef} className="chat-tour-panel" id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <ol className="chat-messages__list chat-tour-panel__messages">{children}</ol>
      {GRIPS.map((grip) => (
        <div
          key={grip}
          className={`chat-tour-panel__grip chat-tour-panel__grip--${grip}`}
          aria-hidden="true"
          onPointerDown={startResize(grip)}
        />
      ))}
    </section>
  );
}

// 묶음은 첫 메시지 날짜에 구분선을 붙인다
function entryTime(entry: ChatEntry): string {
  return entry.kind === 'bundle' ? entry.messages[0].createdAt : entry.message.createdAt;
}

function MessageItem({
  message,
  mine,
  showSender,
  clockOnly,
  onOpenProfile,
  onOpenPlace,
}: {
  message: ChatMessage;
  mine: boolean;
  showSender: boolean;
  clockOnly: boolean;
  onOpenProfile: (member: MemberProfile) => void;
  onOpenPlace?: (place: SharedPlace) => void;
}) {
  return (
    <li className={`chat-message${mine ? ' chat-message--mine' : ''}`}>
      {showSender && message.sender && (
        <button
          type="button"
          className="chat-message__sender"
          onClick={() => message.sender && onOpenProfile(message.sender)}
          aria-label={`${message.sender.nickname} 프로필 보기`}
        >
          <Avatar nickname={message.sender.nickname} profileImageUrl={message.sender.profileImageUrl} />
          <span className="chat-message__nickname">{message.sender.nickname}</span>
        </button>
      )}
      <div className="chat-message__row">
        {/* 작성자가 탈퇴하면 서버가 작성자와 내용을 지우고 deleted로 준다 (AUTH-06) */}
        {message.place && !message.deleted ? (
          <SharedPlaceCard place={message.place} onOpen={onOpenPlace} />
        ) : (
          <p className={`chat-message__bubble${message.deleted ? ' is-deleted' : ''}`}>
            {message.deleted ? '탈퇴한 사용자의 메시지입니다' : message.content}
          </p>
        )}
        <time className="chat-message__meta" dateTime={message.createdAt}>
          {clockOnly ? formatChatClock(message.createdAt) : formatChatTime(message.createdAt)}
        </time>
      </div>
    </li>
  );
}

// 집보기 대화 묶음 (B5). 접힌 채로 "누가 · 어느 후보지 · 대화 몇 개"와 마지막 메시지 시각을 보여 준다.
function TourBundle({
  entry,
  clockOnly,
  open,
  panelId,
  panelAnchorRef,
  onToggle,
  children,
}: {
  entry: Extract<ChatEntry, { kind: 'bundle' }>;
  clockOnly: boolean;
  open: boolean;
  panelId?: string;
  panelAnchorRef?: (element: HTMLButtonElement | null) => void;
  onToggle: () => void;
  children: ReactNode;
}) {
  const last = entry.messages[entry.messages.length - 1];
  return (
    <li className={`chat-bundle${panelId ? ' chat-bundle--panel' : ''}${open ? ' is-open' : ''}`}>
      <button ref={panelAnchorRef} type="button" className="chat-bundle__head" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={onToggle}>
        <span className="chat-bundle__title">{bundleTitle(entry.tour, entry.messages.length)}</span>
        <time className="chat-message__meta" dateTime={last.createdAt}>
          {/* 묶음이 자정을 넘기면 마지막 시각에 날짜를 붙인다 */}
          {clockOnly && chatDayKey(last.createdAt) === chatDayKey(entry.messages[0].createdAt)
            ? formatChatClock(last.createdAt)
            : formatChatTime(last.createdAt)}
        </time>
        <ChevronIcon />
      </button>
      {open && !panelId && <ol className="chat-messages__list chat-bundle__list">{children}</ol>}
    </li>
  );
}

function PendingItem({
  item,
  onRetry,
  onDiscard,
}: {
  item: PendingMessage;
  onRetry: (item: PendingMessage) => void;
  onDiscard: (clientMessageId: string) => void;
}) {
  return (
    <li className="chat-message chat-message--mine">
      <div className="chat-message__row">
        {item.place ? (
          <div className="chat-message__pending-place">
            <SharedPlaceCard place={item.place} />
          </div>
        ) : (
          <p className="chat-message__bubble is-pending">{item.content}</p>
        )}
        {item.status === 'sending' && <span className="chat-message__meta">보내는 중…</span>}
      </div>
      {item.status === 'failed' && (
        <p className="chat-message__failed" role="alert">
          <span>{item.error ?? '메시지를 보내지 못했어요.'}</span>
          <button type="button" onClick={() => onRetry(item)}>
            다시 보내기
          </button>
          <button type="button" onClick={() => onDiscard(item.clientMessageId)}>
            삭제
          </button>
        </p>
      )}
    </li>
  );
}

// disabled면 입력할 수 없고 placeholder로 이유를 보여 준다 (집보기가 끝났거나 아직 참여하지 않음).
export function ChatComposer({
  onSend,
  disabled = false,
  placeholder = '메시지를 입력하세요',
}: {
  onSend: (content: string) => boolean;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState('');

  const submit = () => {
    if (!disabled && onSend(text)) setText('');
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  // Enter는 보내기, Shift+Enter는 줄바꿈. 한글 조합 중의 Enter(조합 확정)로는 보내지 않는다.
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submit();
  };

  return (
    <form className="chat-composer" onSubmit={handleSubmit}>
      <textarea
        className="chat-composer__input"
        rows={1}
        value={text}
        maxLength={CHAT_MAX_LENGTH}
        placeholder={placeholder}
        aria-label="메시지 입력"
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <button type="submit" className="chat-composer__send" disabled={disabled || !text.trim()} aria-label="보내기">
        <SendIcon />
      </button>
    </form>
  );
}

function ChevronIcon() {
  return (
    <svg
      className="chat-bundle__chevron"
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
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}
