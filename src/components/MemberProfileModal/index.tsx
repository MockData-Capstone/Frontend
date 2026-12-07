import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { getErrorCode } from '../../lib/authApi';
import { getMemberProfile } from '../../lib/workspaceApi';
import { parseInstant } from '../../lib/time';
import type { MemberProfile, MemberProfileDetail } from '../../types';
import Avatar from '../Avatar';
import './MemberProfileModal.css';

// MEM-07 채팅에서 상대 프로필을 누르면 뜨는 팝업. 이름·사진·가입일·참여일·나와 함께 속한 그룹을 보여준다.
// 바깥 클릭, Esc, [닫기]로 닫힌다. 열리면 [닫기]에 포커스를 두고, 닫히면 누른 프로필로 포커스를 돌려준다.
// 불러오는 동안에도 채팅에 있던 이름·사진(member)은 바로 보여준다.

const DATE_FORMAT = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

function formatDate(value: string): string {
  const time = parseInstant(value);
  return Number.isNaN(time) ? '' : DATE_FORMAT.format(new Date(time));
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; profile: MemberProfileDetail }
  | { status: 'error'; message: string };

export default function MemberProfileModal({
  workspaceId,
  member,
  onClose,
}: {
  workspaceId: number;
  member: MemberProfile | null;
  onClose: () => void;
}) {
  if (!member) return null;
  return createPortal(
    <ProfilePanel key={`${workspaceId}:${member.userId}`} workspaceId={workspaceId} member={member} onClose={onClose} />,
    document.body,
  );
}

function ProfilePanel({
  workspaceId,
  member,
  onClose,
}: {
  workspaceId: number;
  member: MemberProfile;
  onClose: () => void;
}) {
  const titleId = useId();
  const nameId = useId();
  const sharedId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    let cancelled = false;
    getMemberProfile(workspaceId, member.userId)
      .then((profile) => {
        if (!cancelled) setState({ status: 'ready', profile });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const gone = getErrorCode(error) === 'MEMBER_NOT_FOUND';
        setState({
          status: 'error',
          message: gone ? '이 그룹을 나간 멤버예요.' : '프로필을 불러오지 못했어요.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, member.userId]);

  // 열 때 [닫기]로 포커스를 옮기고, 닫힐 때 연 버튼으로 돌려준다.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const profile = state.status === 'ready' ? state.profile : null;
  const nickname = profile?.nickname ?? member.nickname;
  const imageUrl = profile ? profile.profileImageUrl : member.profileImageUrl;

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="member-profile" role="dialog" aria-modal="true" aria-labelledby={`${titleId} ${nameId}`}>
        <div className="member-profile__bar">
          <h2 id={titleId} className="member-profile__title">
            멤버 프로필
          </h2>
          <button ref={closeRef} type="button" className="member-profile__close" onClick={onClose} aria-label="닫기">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="member-profile__head">
          <Avatar nickname={nickname} profileImageUrl={imageUrl} />
          <p id={nameId} className="member-profile__name">
            {nickname}
            {profile?.role === 'HOST' && <span className="member-profile__badge">호스트</span>}
          </p>
        </div>

        {state.status === 'loading' && <p className="member-profile__hint">불러오는 중...</p>}
        {state.status === 'error' && <p className="member-profile__hint">{state.message}</p>}

        {profile && (
          <>
            <dl className="member-profile__info">
              <div className="member-profile__row">
                <dt>ZIPFIT 가입일</dt>
                <dd>{formatDate(profile.signedUpAt)}</dd>
              </div>
              <div className="member-profile__row">
                <dt>이 그룹 참여일</dt>
                <dd>{formatDate(profile.joinedAt)}</dd>
              </div>
            </dl>

            {/* 서버는 나도 속한 그룹만 준다. 상대의 다른 그룹은 보이지 않는다. */}
            <section className="member-profile__shared" aria-labelledby={sharedId}>
              <h3 id={sharedId} className="member-profile__shared-title">
                나와 함께 속한 그룹 <span>{profile.sharedWorkspaces.length}개</span>
              </h3>
              <ul className="member-profile__groups">
                {profile.sharedWorkspaces.map((group) => (
                  <li key={group.id}>
                    {group.id === workspaceId ? (
                      <div className="member-profile__group">
                        <span className="member-profile__group-name">{group.name}</span>
                        <span className="member-profile__current">현재 그룹</span>
                      </div>
                    ) : (
                      <Link to={`/workspaces/${group.id}`} className="member-profile__group" onClick={onClose}>
                        <span className="member-profile__group-name">{group.name}</span>
                        <span className="member-profile__go" aria-hidden="true">
                          ›
                        </span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
