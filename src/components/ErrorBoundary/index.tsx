import { Component, type ReactNode } from 'react';
import { isChunkLoadError, markChunkReload } from '../../lib/chunkError';
import './ErrorBoundary.css';

interface Props {
  // 바뀌면(주소 이동 등) 오류 화면을 지우고 다시 그려 본다
  resetKey?: string;
  children: ReactNode;
}

interface State {
  error: Error | null;
  reloading: boolean;
}

// 화면을 그리다 예외가 나도 화면 전체가 사라지지 않게 안내와 새로고침 버튼을 보여 준다.
// 새 버전이 배포돼 화면 조각을 못 받은 경우(lib/chunkError)면 한 번 자동으로 새로고침해 최신 화면을 받는다.
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    if (isChunkLoadError(error) && markChunkReload()) {
      this.setState({ reloading: true });
      window.location.reload();
    }
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null, reloading: false });
    }
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkLoadError(error);
    return (
      <div className="error-screen" role="alert">
        <div className="error-screen__card">
          <h1 className="error-screen__title">{chunk ? '새 버전이 배포됐어요' : '화면을 표시하지 못했어요'}</h1>
          <p className="error-screen__text">
            {reloading
              ? '최신 화면을 불러오는 중이에요…'
              : chunk
                ? '새로고침하면 최신 화면으로 이어서 쓸 수 있어요.'
                : '일시적인 문제일 수 있어요. 새로고침해도 계속되면 첫 화면에서 다시 들어가 주세요.'}
          </p>
          <div className="error-screen__actions">
            <button
              type="button"
              className="button button--primary"
              onClick={() => window.location.reload()}
              disabled={reloading}
            >
              새로고침
            </button>
            {/* 라우터 상태가 깨졌을 수 있어 링크 대신 주소로 이동한다(새로 불러온다) */}
            <a className="button button--outline" href="/">
              첫 화면으로
            </a>
          </div>
        </div>
      </div>
    );
  }
}
