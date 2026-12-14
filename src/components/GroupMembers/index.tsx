import { useEffect, useState } from 'react';
import { getMembers } from '../../lib/workspaceApi';
import type { WorkspaceMember } from '../../types';
import Avatar from '../Avatar';
import Dialog from '../Dialog';
import './GroupMembers.css';

// 그룹 홈 탭 줄의 [그룹 전환] 아이콘 왼쪽 [멤버] 아이콘. 누르면 멤버 수와 멤버 목록(사진·이름·호스트·접속 중)을 팝업으로 보여 준다.
// 목록은 팝업을 열 때마다 새로 받는다. 못 받아도 인원수는 그룹 정보(memberCount)로 보인다.
export default function GroupMembers({ workspaceId, memberCount }: { workspaceId: number; memberCount: number }) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<WorkspaceMember[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getMembers(workspaceId)
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceId]);

  const count = members?.length ?? memberCount;

  return (
    <>
      <div className="group-members__trigger">
        <button
          type="button"
          className="group-members__button"
          aria-label={`그룹 멤버 ${memberCount}명 보기`}
          aria-haspopup="dialog"
          onClick={() => {
            setFailed(false);
            setOpen(true);
          }}
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="7.5" r="3.8" />
            <path d="M3.5 19a7.5 7.5 0 0 1 15 0" />
          </svg>
          <span className="group-members__badge" aria-hidden="true">
            {memberCount}
          </span>
          <span className="group-members__tooltip" aria-hidden="true">
            그룹 멤버
          </span>
        </button>
      </div>
      <Dialog open={open} title={`그룹 멤버 ${count}명`} cancelLabel="닫기" onClose={() => setOpen(false)}>
        {failed && !members && <p className="group-members__status">멤버 목록을 불러오지 못했어요.</p>}
        {!failed && !members && <p className="group-members__status">불러오는 중…</p>}
        {members && (
          <ul className="group-members__list">
            {members.map((m) => (
              <li key={m.userId} className="group-members__item">
                <Avatar nickname={m.nickname} profileImageUrl={m.profileImageUrl} />
                <span className="group-members__name">{m.nickname}</span>
                {m.role === 'HOST' && <span className="group-members__role">호스트</span>}
                {m.online !== false && <span className="group-members__online">접속 중</span>}
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </>
  );
}
