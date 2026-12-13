import Avatar from '../../components/Avatar';

export interface VoiceTile {
  userId: number;
  nickname: string;
  // 칸에 쓰는 이름. 내 칸은 "나"
  label: string;
  profileImageUrl?: string | null;
}

// 칩은 이만큼만 보이고 나머지는 "+N"으로 묶는다. 영상을 가리지 않게 한 줄로 둔다.
const MAX_CHIPS = 4;

// 참가자 칸 (집보기 설계 C7·C8): 마이크를 켠 참여자를 영상 오른쪽 위에 작은 칩으로 보인다.
// 처음에는 128×96 칸이었는데 휴대폰에서 여러 명이 켜면 집 영상을 다 가려서(12-13 6명 시험) 칩으로 줄였다.
// PC 폭은 프로필·이름·마이크 표시, 휴대폰 폭과 송출 화면(compact, 세로 한 줄)은 프로필 동그라미에 마이크 표시만 둔다.
// 호스트 영상만 보내므로 참여자 칸에는 영상이 없다. 마이크를 끄면 칩이 사라진다.
export default function VoiceTiles({ tiles, compact = false }: { tiles: VoiceTile[]; compact?: boolean }) {
  if (tiles.length === 0) return null;
  const shown = tiles.length > MAX_CHIPS ? tiles.slice(0, MAX_CHIPS - 1) : tiles;
  const hidden = tiles.slice(shown.length);
  return (
    <ul
      className={`voice-strip${compact ? ' voice-strip--column' : ''}`}
      aria-label={`마이크를 켠 참여자 ${tiles.length}명`}
    >
      {shown.map((tile) => (
        <li key={tile.userId} className="voice-chip" title={tile.label}>
          <Avatar nickname={tile.nickname} profileImageUrl={tile.profileImageUrl ?? null} />
          <span className="voice-chip__name">{tile.label}</span>
          <span className="voice-chip__mic" aria-hidden>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </span>
        </li>
      ))}
      {hidden.length > 0 && (
        <li className="voice-chip voice-chip--more" title={hidden.map((tile) => tile.label).join(', ')}>
          <span aria-hidden>+{hidden.length}</span>
          <span className="voice-chip__hidden">{hidden.map((tile) => tile.label).join(', ')}</span>
        </li>
      )}
    </ul>
  );
}
