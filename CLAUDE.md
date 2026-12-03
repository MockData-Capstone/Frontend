# Frontend 저장소 작업 규칙

## 1. 적용 범위
- 공통 규칙(`zipfit/CLAUDE.md`)에 더해 Frontend 저장소 작업에 적용한다.
- 기술 스택: React 19, Vite 8, TypeScript

## 2. 커밋·PR 표기
- 커밋 메시지에 `Co-Authored-By: Claude …`, `Claude-Session: …`을 넣지 않는다.
- PR 본문에 `Generated with Claude Code`, claude.ai 세션·프로젝트 링크, `Requested by …` 등 생성 도구 표기를 넣지 않는다.
- 커밋 작성자는 작업한 팀원 본인으로 한다.
- 위 표기는 `.claude/settings.json`의 `attribution` 설정으로 차단되어 있으므로 해당 설정을 삭제하거나 변경하지 않는다.

## 3. 코드 작성
- 폴더 구조: 기존 구조(`src/pages`, `components`, `hooks`, `lib`, `types`)를 따른다.
- 컴포넌트: 컴포넌트 하나는 하나의 기능만 담당한다.
- 상태 관리: 상태는 사용하는 컴포넌트에 두고, 전역 상태는 여러 화면에서 공유가 필요한 경우에만 사용한다. 서버 응답 데이터와 UI 상태는 분리한다.
- API 호출: 기존 `src/lib/api.ts`를 통해서만 호출한다.
- 보안: 사용자 입력을 HTML로 삽입하지 않으며(`dangerouslySetInnerHTML` 사용 금지), 토큰과 키를 코드에 포함하지 않는다.
- 라이브러리 추가: 승인 후 진행한다.

## 4. 완료 기준
- `npm run lint`, `npm test`, `npm run build`가 모두 통과해야 완료로 본다.
- 화면을 변경한 경우 실제 실행 화면을 PC 폭과 모바일 폭에서 확인하고, 확인한 화면을 보고한다.
