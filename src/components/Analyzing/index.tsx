import './Analyzing.css';

// 후보지를 막 추가해 입지(경사도·차량 진입·일조·소음)를 아직 분석하는 중일 때 그 항목 자리에 보여 준다 (CAND-01).
// 분석이 끝나면 그룹 연결 CANDIDATE_UPDATED로 값이 와서 이 표시가 바로 결과로 바뀐다.
export default function Analyzing({ label = '분석 중', compact = false }: { label?: string; compact?: boolean }) {
  return (
    <span className={`analyzing${compact ? ' analyzing--compact' : ''}`} role="status">
      <span className="analyzing__spinner" aria-hidden="true" />
      <span className="analyzing__text">{label}</span>
    </span>
  );
}
