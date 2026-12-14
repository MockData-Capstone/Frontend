import { useEffect, useState } from 'react';
import { getMembers } from '../../lib/workspaceApi';
import type { WorkspaceMember } from '../../types';
import Avatar from '../Avatar';
import './GroupMembers.css';

const SHOWN = 3;

// 그룹 홈(함께 찾기) 제목 아래에 멤버 프로필 최대 3명과 인원수를 보여 준다.
// 인원수는 그룹 정보(memberCount)를 쓰고, 프로필은 멤버 목록에서 앞 3명만 그린다. 목록을 못 불러와도 인원수는 보인다.
export default function GroupMembers({ workspaceId, memberCount }: { workspaceId: number; memberCount: number }) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);

  useEffect(() => {
    let cancelled = false;
    getMembers(workspaceId)
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {
        // 프로필 미리보기는 그룹 홈을 막지 않는다.
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, memberCount]);

  const count = Math.max(memberCount, members.length);
  const shown = members.slice(0, SHOWN);
  const names = members.map((m) => m.nickname).join(', ');

  return (
    <div className="group-members" title={names || undefined} aria-label={`그룹 멤버 ${count}명${names ? `: ${names}` : ''}`}>
      {shown.length > 0 && (
        <span className="group-members__avatars" aria-hidden="true">
          {shown.map((m) => (
            <Avatar key={m.userId} nickname={m.nickname} profileImageUrl={m.profileImageUrl} />
          ))}
        </span>
      )}
      <span className="group-members__count" aria-hidden="true">
        멤버 {count}명
      </span>
    </div>
  );
}
