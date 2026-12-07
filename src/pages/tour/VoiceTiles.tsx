export interface VoiceTile {
  userId: number;
  nickname: string;
  // 칸에 쓰는 이름. 내 칸은 "나"
  label: string;
}

// 참가자 칸 (집보기 설계 C7·C8, 프로토타입 v0.3): 마이크를 켠 참여자를 영상 오른쪽 위에 이름 첫 글자 칸으로 보인다.
// 호스트 영상만 보내므로 참여자 칸에는 영상이 없다. 마이크를 끄면 칸이 사라진다.
export default function VoiceTiles({ tiles, compact = false }: { tiles: VoiceTile[]; compact?: boolean }) {
  if (tiles.length === 0) return null;
  return (
    <ul className={`voice-strip${compact ? ' voice-strip--column' : ''}`} aria-label="마이크를 켠 참여자">
      {tiles.map((tile) => (
        <li key={tile.userId} className={`voice-tile${compact ? ' voice-tile--sm' : ''}`}>
          <span className="voice-tile__avatar" aria-hidden>
            {tile.nickname.slice(0, 1)}
          </span>
          <span className="voice-tile__name">
            {tile.label}
            <span className="voice-tile__mic" aria-label="마이크 켬">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              </svg>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
