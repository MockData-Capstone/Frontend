# 기존 UI를 유지하는 API 연동 현황

## 2026-12-07 현황 (집보기, PR #68·#69·#73~#78)

미니게임 대신 집보기 준비 화면으로 투어를 시작하고, 호스트 넘기기·참여자 음성·집보기 대화를 붙였다. 백엔드 API 계약은 Backend README "API 개요"와 맞췄다. 집보기 대화는 Backend PR #52(merge 전)가 있어야 동작한다.

| 화면 | 변경 | 관련 API |
|---|---|---|
| 집보기 준비 (TOUR-10) | 볼 후보지 선택, 후보지 입지 값으로 만든 확인 목록 5개(경사·차량 진입·촬영 동의·일조·소음). 미니게임 진입점(`/workspaces/:id/minigame`)은 집보기 준비로 넘김 | `startTour(workspaceId, candidateId)` → `POST /api/workspaces/{id}/tours` `{ candidateId }` |
| 송출·시청 (TOUR-02, SIG-02·07) | 참여자 모두 목소리 연결, 시청자 마이크, 참가자 칸 캠·마이크 표시, 받는 기기별 화질(PC 1080p, 휴대폰 720p), 약한 연결은 소리만 | 시그널링 `MEDIA_STATE` |
| 호스트 넘기기 (TOUR-11) | 호스트가 연결된 참여자를 골라 요청, 받은 사람이 수락·거절. 수락하면 새 호스트 기기가 송출·녹화 | `requestHostHandoff`·`acceptHostHandoff`·`rejectHostHandoff` → `POST /api/tours/{id}/host-handoff`, `/accept`, `/reject`, 시그널링 `HOST_HANDOFF_REQUESTED`·`HOST_HANDOFF_REJECTED`·`HOST_CHANGED` |
| 녹화 (TOUR-07·08) | 투어 시작 때 자동 녹화, 1분 구간·4초 조각 업로드, 참여자 목소리 섞어 녹화, 구간 이어 재생. 목록에 본 후보지 | `openRecordingSegment`, `uploadSegmentChunk`, `issueRecordingTicket`, `getRecordings`(`candidate`) |
| 집보기 대화 (CHAT-01, TOUR-08) | 송출 화면 [대화]·최근 메시지 2개·대화 시트, 시청 화면 대화 칸(실시간 메모 칸 대신), 그룹 대화 묶음 접기, 다시보기 때 영상 옆 대화 | `CHAT_SEND`에 `tourId`, 메시지 `tour`, `getRecordingMessages` → `GET /api/recordings/{id}/messages` |

## 2026-11-30 현황 (`main`, PR #45까지)

11-17 이후 화면에 추가·변경한 것. 백엔드 API 계약은 Backend `main`(PR #18)과 맞췄다.

| 화면 | 변경 | 관련 API |
|---|---|---|
| 07 후보지 상세 · 차량 진입 (LOC-02) | 판정(가능·불가, API의 제한적도 표시 지원)과 근거 한 마디, 골목 폭(m)을 나란히 표시. 근거는 "골목 폭 기준"(`widthMeters` 있음) / "VLM 확인" / "로드뷰 기준" | `location.vehicleAccess` (`widthMeters` 11-30 추가) |
| 차량 진입 1차 판단 (LOC-02) | 백엔드 판정이 `UNKNOWN`이면 카카오 JS SDK로 후보지 50m 안에 로드뷰가 있는지만 확인해 가능/불가로 본다 (`lib/roadview.ts`, `hooks/useRoadviewAccess.ts`). 후보지 카드·비교표에도 같은 판정 | 카카오맵 JS SDK `RoadviewClient` (로드뷰 이미지는 분석하지 않음) |
| 07 후보지 상세 · 일조·소음 (LOC-04) | 일조(동지 기준 충분·보통·부족), 소음 위험(낮음·보통·높음)과 주의 항목 목록. 값이 없으면 "정보 없음", 있으면 추정치 안내 | `location.sunlight`, `location.noise` |
| 로드뷰 (LOC-05) | 로드뷰를 PiP 창으로 열고, 위치를 집 모양 캐릭터와 바라보는 방향 부채꼴로 표시. 로드뷰를 여는 동안 저장한 후보지 카드 숨김 | 카카오맵 JS SDK |
| 06 그룹 홈 | 장소 검색을 상단바 돋보기 단추로 이동(후보지 상세에도), 저장한 후보지 카드 접기·펼치기, 함께 정한 조건 접기, 지도 안내 5초 뒤 숨김·닫기 단추, 후보지 카드 삭제 단추(모든 멤버) | `DELETE /api/candidates/{id}` (CAND-03) |
| 조건 칩 · 10 조건 확정 (COND-01) | 월세·보증금·면적을 최소~최대 두 손잡이 슬라이더로, 면적 단위(㎡·평) 전환 | 조건 API 그대로 |
| 12 내 정보 (AUTH-05·06) | 사진을 고른 영역만 정사각형으로 잘라 업로드, 약관 메뉴, 탈퇴 팝업에 지워지는·남는 정보 안내 | `PATCH /api/users/me/profile-image` |
| 가입 동의 · 약관 (AUTH-01·02) | 전체 동의·만 14세 확인·약관 보기, `/policy` 이용약관·개인정보 처리방침, 화면 하단 약관 링크 | `privacyAgreed` |
| AI 분석·투어 안내 | [대화 분석하기] 아래에 "닉네임 없이 AI 분석 서버로 보냄" 안내, 투어 방문자·시청자 화면에 영상 저장 안내와 녹화·캡처 공유 금지 안내 (11-30 녹화 기능 추가 뒤 방문자 문구는 "녹화하지 않으면 영상은 저장되지 않음") | - |
| 미니게임 (GAME-01·02) | 룰렛은 미접속 멤버도 참가자로 고를 수 있음(서버가 추첨). 가위바위보는 접속 중인 멤버만. 가위바위보 카드 아이콘 교체 | `POST /api/workspaces/{id}/minigames` |
| 그룹 진입 (WS-02) | 그룹 회원이 첫 화면에 오면 함께 찾기(그룹 홈)로 이동, 그룹 안 로고도 그룹 홈으로 | - |
| 11 그룹 설정 | 호스트 위임을 멤버 목록에서만 하도록 통일 | `PATCH /api/workspaces/{id}/host` |

남은 것: 구글 로그인 버튼(팀 결정 필요, 키 없음), 웹 푸시 구독 UI(VAPID 키 없음, `lib/push.ts`·`public/push-sw.js`만 있음).

CI(GitHub Actions)는 PR과 `main`·`develop` 푸시마다 `npm run lint` → `npm test` → `npm run build`를 돌린다. `main`에서 통과하면 서버가 2분 안에 배포한다.

검증(2026-11-30): `npm test` 63개 통과. `npm run test:integration` 34개는 11-17 이후 다시 돌리지 않았다.

---

## 2026-11-17 UI v0.4.3 (Figma "ZIPFIT design.svg") 적용

디자인 시안 v0.4.3의 화면 번호(01~18)와 상태 화면대로 바꾸고, 아래 "화면이 없던 기능"을 모두 화면에 연결했다.

| 화면 | 주소 | 연결한 기능 |
|---|---|---|
| 01 첫 화면 · 01-A~C 로그인·가입·완료 | `/`, `/login`, `/signup`, `/signup/complete` | 조건 칩(둘러보기 기준), 지도 [지도·경사도(지형)·로드뷰], 이름 마커, Pretendard, 비밀번호 재설정 링크 |
| 비밀번호 재설정 (AUTH-07) | `/password-reset`, `/password-reset?token=` | 재설정 메일 요청, 새 비밀번호 설정 |
| 04 내 그룹 · 05 만들기 · 05-A 초대 | `/workspaces`, `/workspaces/new`, `/workspaces/:id/invite` | 기존 기능, 시안 버튼 계층 |
| 02 초대 · 07-07~09 초대 상태 | `/invite/:token` | 만료·사용 불가·이미 참여한 그룹 상태 |
| 06 그룹 홈 [대화 / 후보지 / ZIPFIT AI] | `/workspaces/:id/search`, `/candidates`, `/search?tab=ai` | 상단 조건 칩 → 그룹 조건 저장(COND-01), 저장한 후보지 카드, 지도 안내 상자, 06-A AI 피드(추출 조건·추천 이유·추가 제안 수락/나중에), 06-B 분석 완료 팝업, AI 상태 카드(분석 중·실패·대화 없음·조건 없음·추천 없음) |
| 07 후보지 상세 | `/workspaces/:id/candidates/:cid` | 로드뷰 보기, 경사 구간 표시, 후보지에서 보기, 후보에서 제외 확인창 |
| 09 후보지 비교 (CMP-01) | 그룹 홈 [후보지 비교] | 비교표 모달, 열 선택, 실시간 갱신 |
| 10 조건 확정 · 매물 검색 (COND-01~03, REC-03, LINK) | `/workspaces/:id/conditions` | 초안 검토·확정·변경 저장, 추가 제안 수락, 후보지별 외부 매물 링크(확정 전 비활성), 집 보러 갈 사람 정하기 |
| 11 그룹 설정 (WS-03·04, MEM) | `/workspaces/:id/settings` | 그룹 정보 수정, 초대 링크 관리(복사·새 발급), 호스트 위임·내보내기·나가기·삭제 확인창 |
| 12 내 정보 · 탈퇴 (AUTH-04~06·08) | `/account` | 사진 변경·기본 이미지, 닉네임, 비밀번호 변경, 카카오 계정 연결, 로그아웃, 탈퇴(호스트 위임 필요 안내) |
| 프로필 메뉴 · 알림함 (NOTI-01~03) | 상단바 | 내 정보/로그아웃, 알림 목록·읽음·모두 읽음·더 보기·해당 화면 이동 |

남은 것(11-17 당시): 구글 로그인 버튼, 웹 푸시 구독 UI, 일조·소음. 일조·소음은 11-22 백엔드에 추가되고 프론트도 반영했다(위 11-30 현황).
AI는 별도 AI 서버(학습한 Kanana LLM + 카카오 로컬 + 고도 + VLM 촬영 지점 조회)와 연결한다. AI 서버 코드는 이 저장소에 없고, 백엔드가 `AI_BASE_URL`로 호출한다.

검증(2026-11-17): `npm test` 42개, `npm run lint`, `npm run build`, `npm run test:integration` 34개(격리 H2 백엔드), Backend `gradlew test` 106개(요청 오류 5개 추가), AI 서버 18개, 실제 LLM으로 브라우저 시나리오(가입 → 그룹 → 대화 → 분석 → 후보지 → 투표·비교 → 조건 확정 → 매물 링크 → 설정 → 내 정보 → 알림 → 초대 상태 → 모바일 375px).

---

## 이전 기록 (2026-11-11~16)

2026-11-11 기준. Backend `72450c2`의 API 계약을 확인했다. **프론트 화면이 구현된 기능과 API 클라이언트만 준비된 기능은 구분한다.** Figma를 확인하지 않고 화면·버튼·스타일·이동 흐름을 새로 만들지 않는다.

2026-11-16 투표 추가: Figma v0.4.2의 `08-A / 후보지 투표 · 모달`(사용자 흐름 17)을 구현하고 Backend develop `bc55f85`와 실제 HTTP/WebSocket 연동을 검증했다. 아래 투표 현황과 별도 검증 절에 반영했다.

기존 화면의 기준은 이번 API 연결 작업 전 커밋 `3f246cc`이다. 이 기준은 기존 프론트 코드이며, Figma 원본과의 일치 여부를 새로 검증했다는 뜻은 아니다. 이 작업 중 임의로 추가했던 화면·CSS·버튼·라우트는 제거하고 기존 구성을 복구했다.

## 기존 UI에서 연결된 기능

| 기존 화면/요소 | 연결 내용 |
|---|---|
| 자체 가입·로그인·로그아웃 | 가입·이메일/닉네임 중복 확인·로그인·내 정보 조회·세션 복원·로그아웃 |
| 카카오 로그인·가입·계정 연동 | 기존 버튼과 콜백/가입/연동 화면을 유지하며 OAuth 요청의 state 검증을 적용 |
| 그룹 목록·생성 | 그룹 조회·생성·상세·실시간 갱신 |
| 친구 초대·초대 수락 | 현재 링크 조회·링크 발급·공개 미리보기·수락 |
| 후보지 목록·상세 | 후보지 조회·이름 수정·삭제, 서버가 반환한 입지 정보 표시 |
| 후보지 투표 팝업(17) | 후보지 목록의 투표하기 → 즉시 저장·변경·멤버별 선택·실시간 갱신·재연결 복구. 완료와 ×는 팝업만 닫음 |
| 미니게임 | 시작·진행 상태·결과·룰렛·가위바위보·중단 |
| 실시간 투어 | 시작·참여·재참여·퇴장·종료·ICE 설정·시그널링 |
| 투어 녹화 (TOUR-07~09) | 방문자 녹화 요청·동의 팝업(요청 시·녹화 중 참여 시)·"녹화 중" 표시·멈춤·조각 업로드(`lib/tourRecorder.ts`), 녹화 목록(`/workspaces/:id/tour/recordings`)에서 재생·삭제. 시그널링 `RECORDING_UPDATED`로 상태를 맞춘다 |
| 기존 알림 배지 | 안 읽은 개수 조회·알림 소켓 갱신. 알림함 버튼의 미구현 상태는 유지 |

그룹 기본 진입은 기존과 동일하게 후보지 목록이다. 헤더·로그인·후보지 화면의 추가 버튼과 링크는 제거했다. 카카오 로그인 화면의 JSX는 작업 전과 같고, 요청/콜백 처리에만 state 검증이 추가됐다.

### 기존 화면 연결 재점검 결과

- 로그인 외에 회원가입과 초대 화면에서도 같은 카카오 인가 URL 함수를 사용한다. 모든 경로에서 콜백 state를 저장하도록 공통 함수를 수정했다. 초대 토큰은 인증을 거쳐도 유지한다.
- 투어 시작/종료와 방문자 선정 이벤트를 연결 중단으로 놓쳤을 때 현재 투어·이력·최근 완료 게임을 재조회하여 기존 시작/참여 버튼을 갱신한다.
- 미니게임 최초 조회가 실패한 경우에도 소켓 재접속 시 다시 조회하고 성공하면 기존 오류 상태를 해제한다.
- 기존 가입·그룹/초대·후보지·미니게임·투어의 API 호출과 백엔드 응답/소켓 계약을 대조했다. 미니게임·투어의 실제 서버 통합 검사도 추가했다.
- 지도 검색·확대/축소는 기존 카카오맵 SDK 직접 호출이다. 대응 ZIPFIT 검색 API가 없는 기능을 임의의 서버 API로 바꾸지 않았다.

기존에 표시되던 준비 중 버튼 중 비교·조건 확정·알림함은 목적 화면이 미구현이다. 투표하기는 17 팝업에 연결했다. 로드뷰·지도 분석 레이어·투어 메모는 대응 API가 없다. 이런 버튼은 UI를 새로 만들거나 임의 동작에 연결하지 않는다.

## API는 있으나 화면에서 이용할 수 없는 기능

| 기능 | 남아 있는 코드 | 화면 상태 |
|---|---|---|
| 채팅 | 기록 조회, 메시지 병합, Workspace 소켓 전송 함수 | 기존 `Chat` 컴포넌트는 TODO와 `return null` |
| 추천·후보지 추가 | 분석 요청/조회, 후보지 생성 API | 대화·추천 화면 미구현 |
| 비교 | 비교 조회/갱신 API | 기존 `Comparison` 컴포넌트는 TODO와 `return null` |
| 조건 확정·제안 | 조건 조회/생성/수정, 범위 검사, 제안 조회/수락 API | 화면 미구현 |
| 매물 검색 | 서버 링크 조회와 URL 검사 | 기존 `Listing` 컴포넌트는 TODO와 `return null` |
| 계정 관리·재설정 | 프로필·비밀번호·소셜 연결·탈퇴·재설정 API 함수 | 별도 계정/재설정 화면 미구현 |
| 구글 로그인 | 공급자 공통 OAuth/API 함수 | 구글 버튼·콜백 라우트 미추가 |
| 그룹 설정·멤버 관리 | 수정·삭제·위임·나가기·내보내기 API | 설정 화면 미구현 |
| 알림함·푸시 구독 | 알림 목록/읽음 API, 구독 함수·수신 워커 | 알림함·구독 UI 미구현; 워커 자동 등록 없음 |

위 기능은 **API 클라이언트와 테스트가 준비된 상태**이며 UI 연동 완료라고 표현하지 않는다. Figma에 디자인이 있더라도 현재 저장소에 화면 코드가 없는 경우 임의의 대체 UI를 만들지 않는다.

## 검증

- `npm test`: 인증 14개 + API 클라이언트 13개 + 투어 재접속 3개 + 투표 상태 동기화 3개, 총 33개. 투표 테스트는 공유 통지의 내 표 복원, 집계·멤버별 선택 갱신, 후보지 이름 변경·제외와 뒤늦은 투표 통지 처리를 포함한다. 미구현 화면의 브라우저 테스트를 의미하지 않는다.
- `npm run lint`, `npm run build`: 정적 검사 및 프로덕션 빌드.
- `npm run test:integration`: 실제 프론트 API 함수를 H2 백엔드 HTTP/WebSocket에 연결하는 34개 검사. 기존 26개에 가입 중복 확인/초대 조회, 미니게임 시작·조회·룰렛·가위바위보·중복 제출·중단 권한, 투어 시작 권한·참여·퇴장·재참여·ICE·종료·이력·소켓 이벤트 검증을 추가했다. **화면이 없는 API도 테스트 대상**이며 실제 영상 전송 검사는 아니다.
- Backend `gradlew.bat test --rerun-tasks`: 22개 스위트, 111개 통과 (백엔드 코드는 이번 범위 조정에서 변경하지 않음).

임시로 추가한 화면에서 수행한 과거 브라우저 검증은 현재 UI의 검증 근거로 사용하지 않는다. 범위 조정 뒤에는 기존 화면 복구와 인증/UI 구성 유지 여부를 확인한다. 외부 OAuth 공급자 로그인, 실제 푸시 수신, 다기기 카메라·TURN 통화는 별도 검증 대상이다.

### 17 투표 팝업 실제 연동 검증 (2026-11-16)

- Backend develop `bc55f85`에서 `gradlew.bat bootJar test --tests '*VoteIntegrationTest' --no-daemon` 성공. 투표 통합 테스트 3개, 실패·오류 0개.
- 입력된 로컬 `.env`로 개발 서버 `http://localhost:8080`의 DB 연결·기동과 미인증 API의 401 응답을 확인했다. 이 서버에는 자동 테스트 계정·그룹·투표를 생성하지 않았다.
- 쓰기 검증은 `.env`를 가져오지 않는 별도 H2 메모리 DB의 실제 백엔드 `http://localhost:8081`과 프론트 `http://localhost:5174`에서 수행했다. 두 주소 모두 localhost를 사용했다. OAuth·메일·외부 AI 호출은 테스트하지 않았다. 후보지 준비에는 백엔드의 `FakeAiClient`를 사용했다.
- 계정 2개·그룹 1개·후보지 2개를 실제 API로 준비한 뒤, 별도 Chrome 세션 두 개에서 로그인 화면으로 로그인했다. 실제 HttpOnly 재발급 쿠키로 새로고침 후 세션이 유지되는 것을 확인했다.
- 첫 투표 POST, 변경 PATCH, 서버 저장 결과, 집계·미투표 수, 의견 갈림, 멤버별 선택을 확인했다. 실제 `VOTE_UPDATED`의 `myChoice`가 null이어도 다른 멤버의 통지 후 내 선택이 유지됐다.
- 한 세션을 오프라인으로 전환하고 소켓을 끊은 동안 다른 멤버가 투표했다. 다시 연결한 뒤 GET 재조회로 놓친 표가 복구됐다.
- 선택 버튼 재클릭과 완료에서 추가 저장·표 철회가 없고 URL이 유지됐다. 실제 데이터로 데스크톱(1440×960)·모바일(390×650)을 확인했으며 브라우저 실행 오류는 없었다.
- 별도 모의 응답 브라우저 검증에서는 중복 클릭, POST 충돌 후 수정 모드 복구, 조회 도중 통지, 저장 실패, 조회 실패·재시도, 빈 목록, 닫기·Esc·포커스 복원도 확인했다. 이 브라우저 검증은 `npm test`의 33개와 별개로 수행한 검사다.

## 격리 통합 검증 재현 (PowerShell)

Node.js 22 이상, JDK 21, 설치된 프론트 의존성이 필요하다. 계정·그룹 생성/삭제를 포함하므로 **배포 DB(RDS)나 데이터가 있는 로컬 개발 DB(`zipfit`)에 연결된 서버에서는 실행하지 않는다.** 전용 터미널의 환경 변수로만 설정하고 `.env`는 수정하지 않는다.

Backend 디렉터리의 첫 번째 터미널:

```powershell
# java -version이 21인지 확인. 필요 시 JAVA_HOME을 설치한 JDK 경로로 지정한다.
$env:SPRING_CONFIG_IMPORT='optional:file:build/integration-no-env.properties'
$env:DB_URL='jdbc:h2:mem:zipfit_frontend_integration;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1'
$env:DB_USERNAME='sa'
$env:DB_PASSWORD=''
$env:JWT_SECRET='isolated-integration-test-key-not-for-production-20261111'
$env:JWT_ACCESS_EXPIRE='30m'
$env:MAIL_USERNAME='test@example.invalid'
$env:MAIL_PASSWORD='test-only'
$env:SPRING_MAIL_HOST='127.0.0.1'
$env:SPRING_MAIL_PORT='2525'
$env:SPRING_MAIL_PROPERTIES_MAIL_SMTP_AUTH='false'
$env:SPRING_MAIL_PROPERTIES_MAIL_SMTP_STARTTLS_ENABLE='false'
$env:CORS_ALLOWED_ORIGINS='http://127.0.0.1:5175'
$env:FRONTEND_URL='http://127.0.0.1:5175'
$env:PUBLIC_BASE_URL='http://127.0.0.1:8081'
$env:STORAGE_LOCAL_DIR='build/frontend-integration-uploads'
.\gradlew.bat bootRun --args='--server.address=127.0.0.1 --server.port=8081'
```

`integration-no-env.properties`는 만들 필요 없다. 존재하지 않는 선택 파일로 기본 `.env` import를 대체한다. 별도 DB/메일/AI/OAuth 설정이 없는 전용 셸을 사용한다. 서버 시작 후 Frontend 디렉터리의 두 번째 터미널:

```powershell
$env:ZIPFIT_TEST_ALLOW_WRITES='isolated-h2'
npm run test:integration
```

스크립트는 `127.0.0.1:8081`만 사용하며 비밀번호 재설정 메일은 로컬 SMTP `127.0.0.1:2525`에서 받는다. 결과/테스트 계정은 Git에서 제외된 `node_modules/.cache`에 저장한다. 테스트 데이터는 H2 종료 시 폐기되고 이미지 파일은 Backend의 `build` 아래에 저장된다. `5173`/`8080` 개발 서버와 분리된다.

## 서버 측 제한

- 현재 `FakeAiClient` 추천·입지 결과는 예시 값이다.
- `LoggingWebPushSender`는 기록용 구현이므로 실제 웹 푸시 발송은 별도 구현이 필요하다.
- OAuth/메일/지도/TURN은 각 서비스의 환경 설정과 실기기 검증이 필요하다.
- 투어 메모 칸은 집보기 대화(CHAT-01)로 바꿨다(12-07 현황). (로드뷰 직접 보기·차량 진입·일조·소음은 11-30 현황 참고)
