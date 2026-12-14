import { useState } from 'react';
import Dialog from '../../components/Dialog';
import PlayerList, { type PlayerRow } from '../../components/PlayerList';

// 시청 화면 오른쪽 "참여자 N명 · 그룹 멤버 N명" 요약 (2026-12-14). 명단은 [명단 보기]를 눌러 팝업으로 본다.
// 오른쪽 칸을 짧게 두어 아래 대화 칸이 영상 높이 안에 들어오게 한다.
export default function TourMembersCard({
  participantCount,
  memberCount,
  rows,
}: {
  participantCount: number;
  memberCount: number;
  rows: PlayerRow[];
}) {
  const [open, setOpen] = useState(false);
  const title = `참여자 ${participantCount}명 · 그룹 멤버 ${memberCount}명`;
  return (
    <section className="tour-card tour-card--summary">
      <h2 className="tour-card__title">{title}</h2>
      <button type="button" className="tour-card__more" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        명단 보기
      </button>
      <Dialog open={open} title={title} cancelLabel="닫기" onClose={() => setOpen(false)}>
        <PlayerList rows={rows} />
      </Dialog>
    </section>
  );
}
