# ZIPFIT — Frontend (`zipfit`)

> **같이 집 찾고, 비교하고, 투표하고, 실시간으로 둘러보기.** 친구·룸메이트 그룹이 하나의 Workspace에서 대화 → AI 분석 → 입지 검증(경사도·진입성) → 비교 → 투표 → 매물 검색 → 실시간 룸투어까지 이어서 처리하는 서비스의 프론트엔드 저장소.

2026 계명대학교 컴퓨터공학전공 **캡스톤 디자인(1)** 프로젝트 · 팀 **목데이터**

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)

> 📄 이 README는 Notion [ZIPFIT PRD](https://app.notion.com/p/3ffb90513fa081478a30fd5e21aa6743) v0.8 · [ZIPFIT 기능명세서](https://app.notion.com/p/3ffb90513fa08135b7d9e3e1e0cbe012) v0.9 기준으로 작성되었습니다. 두 문서의 전문은 [Backend 저장소](https://github.com/MockData-Capstone/Backend)에 `PRD.md` / `기능명세서.md`로 미러링되어 있습니다(Notion 게스트 권한만 있어 Claude 연동이 안 되는 팀원을 위함). 원본은 Notion이며, 더 최신일 수 있습니다.

---

## 목차

1. [Overview](#overview)
2. [Core Features](#core-features)
3. [Tech Stack](#tech-stack)
4. [Getting Started](#getting-started)
5. [환경 변수](#환경-변수)
6. [Folder Structure](#folder-structure)
7. [화면 ↔ 기능 매핑](#화면--기능-매핑)
8. [경계 원칙 — 백엔드와의 책임 분리](#경계-원칙--백엔드와의-책임-분리)
9. [Collaboration Rules](#collaboration-rules)
10. [관련 문서](#관련-문서)

---

## Overview

여럿이 함께 집을 구할 때 필요한 흐름(로그인·초대 → 채팅 → AI 분석 → 입지 확인 → 비교 → 투표 → 조건 확정·매물 검색 → 집보기 준비·실시간 투어)을 하나의 Workspace 화면 안에서 처리한다. 백엔드가 대화 분석(로컬 LLM)·입지 분석(공공데이터+VLM)·외부 API 조회·딥링크 조합을 전담하고, 프론트는 그 결과를 흐름에 맞춰 보여주는 데 집중한다.

**1차 개발 범위(캡스톤(1) MVP)는 PRD 7장의 P0 요구사항 전체**다. 상세 기능 ID·CRUD·예외 규칙은 [Backend의 `기능명세서.md`](https://github.com/MockData-Capstone/Backend/blob/main/기능명세서.md) 참고.

---

## Core Features

> 기능 ID는 Backend [`기능명세서.md`](https://github.com/MockData-Capstone/Backend/blob/main/기능명세서.md) 기준. 기존 F-01~F-09 체계는 폐기되었다.

| 단계 | 기능 ID | 설명 |
|---|---|---|
| 0. 회원·Workspace | `AUTH`, `WS`, `MEM` | 카카오 로그인(P0)·자체 가입(P1), Workspace 생성, 초대 링크(7일 만료)로 참여, 멤버·호스트 관리 |
| 1. 채팅 | `CHAT` | 실시간 텍스트 채팅으로 지역·예산·평수 등 조건 논의. 집보기 화면에서 보낸 대화도 같은 대화방에 남고 그룹 대화에서 집보기별 묶음으로 접힘 |
| 2. AI 위치 추천 | `REC` | 대화 로그 기반 추천 위치를 카카오맵에 마커로 표시 (비동기, 로딩 UI 필수). 대화에 없던 **조건 제안**도 근거와 함께 수락/거절 UI로 노출 |
| 3. 입지 분석 | `LOC` | 후보지의 경사도(평균·최대·등급), 차량 진입 판정(승용차 가능/불가: 팀 촬영 지점은 사진 VLM, 그 밖은 지도로 계산한 골목 폭. 촬영 지점 VLM 판정 파일이 아직 없어 2026-12-04 기준 모든 후보지를 골목 폭으로 판정. API의 제한적 값도 표시는 지원)과 골목 폭(m), 일조(동지 기준)·소음 위험 표시. 추정값은 "추정치 — 현장 확인 필요". 로드뷰 PiP 창으로 직접 확인 |
| 4. 후보지·비교 | `CAND`, `CMP` | 후보지 추가/제외/이름 수정, 경사도·진입성 비교표 |
| 5. 투표 | `VOTE` | 후보지별 👍/👎, 멤버당 1표(변경 가능), "의견 갈림" 하이라이트 |
| 6. 조건 확정·매물 검색 | `COND`, `LINK` | LLM 추출 조건을 초기값으로 검토·확정, 백엔드가 생성한 네이버부동산/다방 검색결과 딥링크로 이동 |
| 7. 실시간 투어 | `TOUR`, `SIG` | 볼 후보지를 골라 그룹 멤버 누구나 시작(집보기 준비·확인 목록), 호스트 넘기기, WebRTC(P2P 우선, TURN 전환)로 집 영상과 참여자 모두의 목소리, 집보기 대화. 최대 6인, 끊김 시 자동 재연결. 투어 시작부터 끝까지 자동 녹화(녹화 중 참여는 동의 필요, 참여자 목소리 포함)·구간 이어 다시 보기와 그때 나눈 대화(30일 보관). 미니게임(`GAME`)은 2026-12-07부터 쓰지 않음 |
| 공통. 알림 | `NOTI` | 새 멤버 입장·새 메시지·AI 분석 완료·투표·투어 시작 앱 내 알림 + 알림함(P1). 웹 푸시(P2)는 구독 UI 미구현 |

---

## Tech Stack

`package.json` 기준 (2026-11-30).

| 계층 | 기술 |
|---|---|
| **Framework** | React 19 + TypeScript 6 (Vite 8) |
| **라우팅** | react-router-dom 7 (페이지는 `React.lazy`로 나눠 불러온다) |
| **HTTP** | axios (`withCredentials`, 접근 토큰 자동 첨부·401 시 재발급) |
| **실시간** | 브라우저 기본 `WebSocket` (Workspace·알림·시그널링 소켓 3종, STOMP 미사용) |
| **영상** | 브라우저 내장 WebRTC (P2P 우선, TURN 중계) |
| **지도** | 카카오맵 JavaScript SDK를 스크립트로 직접 로드 (`lib/kakaoMap.ts`, `services` 라이브러리), 로드뷰 PiP 창 |
| **상태관리** | React Context (Auth, Workspace, WorkspaceSocket, Notification, Toast) |
| **스타일** | 컴포넌트별 일반 CSS 파일, Pretendard 글꼴 (Tailwind 미사용) |
| **이미지** | react-easy-crop (프로필 사진 영역 자르기) |
| **테스트** | `node --test` 단위 테스트, `scripts/test-integration.mjs` 실제 백엔드 연동 테스트 |
| **Lint / CI** | ESLint 10 (flat config) + typescript-eslint, GitHub Actions (lint → 단위 테스트 → 빌드) |

카카오 로그인은 JS SDK 없이 백엔드가 준 인가 URL로 이동하고 콜백 코드를 백엔드에 넘긴다(`lib/oauth.ts`).

---

## Getting Started

```bash
npm install
npm run dev
```

기본 포트: `http://localhost:5173`

```bash
npm run build      # 타입체크 + 프로덕션 빌드
npm run lint       # ESLint
npm test           # 단위 테스트 (tests/*.test.mjs, 63개)
npm run test:integration # 별도 H2 백엔드에 실제 API 연결 검증 (34개, docs/api-integration.md 참고)
npm run preview    # 빌드 결과 로컬 미리보기
```

로컬 개발은 백엔드(`http://localhost:8080`, 기본값)를 함께 띄운다.

### 배포

`main`에 CI(lint·단위 테스트·빌드)를 통과한 커밋이 올라오면 서버가 2분 안에 빌드해 `https://zipfitland.com`에 올린다. 기능은 `develop`에 모으고 배포할 때 `develop` → `main` PR을 머지한다. 같은 주소에서 API를 부르므로 배포 빌드는 `VITE_API_BASE_URL`을 비운다. 자세한 내용은 [Backend `deploy/README.md`](https://github.com/MockData-Capstone/Backend/blob/main/deploy/README.md) 6장.

### 로그인 유지

화면별 API 연결 현황과 격리 테스트 실행 방법은 [API 연동 현황](docs/api-integration.md)에 정리했다. Figma에서 승인되지 않은 화면·버튼·스타일을 추가하지 않는다.

접근 토큰은 메모리에만 보관하고, 재발급 토큰은 백엔드의 httpOnly 쿠키로 주고받는다.
axios 요청은 `withCredentials: true`를 사용하며, 새로고침하면 본문 없는
`POST /api/auth/token/refresh`로 세션을 복원한 뒤 화면을 연다. 쿠키가 없거나 만료되면 비로그인으로 시작한다.
로그아웃은 진행 중인 재발급을 기다린 뒤 `POST /api/auth/logout`으로 쿠키를 폐기한다.
로컬에서는 프론트와 백엔드 모두 `localhost`를 사용한다. `localhost`와 `127.0.0.1`을 섞으면 쿠키가 공유되지 않는다.

### 폰으로 실시간 집보기 시험 (`npm run dev:mobile`)

호스트 카메라(24)는 HTTPS에서만 켜진다. `npm run dev:mobile`은 개발용 인증서로 HTTPS를 켜고, API·소켓 요청을 Vite가 백엔드(`http://localhost:8080`)로 넘겨준다(`.env.mobile`, `vite.config.ts`).

1. PC에서 백엔드를 띄우고 `npm run dev:mobile` 실행 (백엔드 주소가 다르면 `.env.mobile`의 `DEV_BACKEND_URL`)
2. 같은 와이파이의 폰에서 터미널에 찍힌 `Network: https://<PC IP>:5173` 주소로 접속 → 인증서 경고에서 "계속" 선택
3. 시청은 PC의 `npm run dev`(http://localhost:5173)나 같은 https 주소로 접속

**측정용 설정** — 새로고침하면 로그아웃되므로 로그인 화면 주소에 붙여 연다(이 브라우저에 기억, `=0`이면 끔).

- `?debug=1`: 23·24 구석에 연결 방식(P2P/TURN)·연결 시간·끊김 횟수·재연결 시간 표시
- `?relay=1`: TURN 중계만 사용 (TURN 서버가 설정된 백엔드에서 TURN 강제 시험)

---

## 환경 변수

Vite는 `VITE_` 접두사가 붙은 변수만 클라이언트에 노출한다. `.env.local`에 정의하고 커밋하지 않는다.

| 변수 | 설명 | 필수 |
|---|---|---|
| `VITE_API_BASE_URL` | 백엔드 주소. 정의하지 않으면 `http://localhost:8080`, 빈 값(`VITE_API_BASE_URL=`)이면 지금 페이지와 같은 주소로 요청한다 (배포·`dev:mobile`) | ⬜ |
| `VITE_KAKAO_JS_KEY` | 카카오맵 JavaScript 키 (도메인 제한 설정). 지도·로드뷰·장소 검색·로드뷰 유무 확인에 쓴다 | ✅ (REC, LOC) |
| `VITE_NOTIFICATIONS` | 기본 활성화. `off`이면 알림 배지와 알림 소켓을 끈다 (격리 시험용) | ⬜ (NOTI) |
| `DEV_BACKEND_URL` / `DEV_BACKEND_ORIGIN` | `npm run dev:mobile` 전용. Vite 프록시가 넘겨줄 백엔드 주소 / 보낼 Origin (`.env.mobile`) | ⬜ |

카카오 로그인 키와 웹 푸시 VAPID 공개키는 프론트 환경 변수로 두지 않는다. 로그인은 백엔드가 인가 URL을 만들고, VAPID 공개키는 `GET /api/push-subscriptions/vapid-public-key`로 받는다.

> ⚠️ 카카오 REST API 키, OpenAI 등 외부 LLM 키는 **서버 전용**이라 프론트엔드 환경 변수로 두지 않는다.

---

## Folder Structure

```
src/
  App.tsx                 # 라우트 정의
  app/providers/          # Auth, Workspace, WorkspaceSocket, HeaderSearchSlot Context
  components/             # 화면 공통 부품
    Chat/                 # 채팅 목록·입력 (CHAT)
    Comparison/           # 후보지 비교표 모달 (CMP)
    ConditionChips/       # 조건 칩·최소~최대 범위 슬라이더 (COND)
    Map/                  # 카카오맵, 후보지 마커, 로드뷰 PiP 창 (REC, LOC)
    Vote/                 # 후보지 투표 팝업·상태 동기화 (VOTE)
    Tour/, PlayerList/    # 투어·미니게임 참가자 표시 (TOUR, GAME)
    Notification/         # 알림 배지·알림함 (NOTI)
    Header/, HeaderSearch/, PlaceSearch/, WorkspaceHeader/, WorkspaceLayout/
    ProfileMenu/, ProfileCropDialog/, Avatar/, Dialog/, Toast/, LoadState/, ConnectionBanner/, PolicyFooter/
  hooks/                  # useChat, useGroupConditions, useRoadviewAccess, useTourStatus 등
  lib/
    api.ts                # axios 인스턴스 (토큰 첨부·재발급)
    *Api.ts               # 도메인별 API 함수 (auth, user, workspace, workspaceSettings, chat, recommendation,
                          #   candidate, comparison, vote, condition, listing, minigame, tour, recording, notification)
    websocket.ts          # Workspace 소켓
    notificationSocket.ts # 알림 소켓
    webrtc.ts             # RTCPeerConnection·시그널링 소켓
    tourRecorder.ts       # 투어 녹화 (1분 구간, MediaRecorder 4초 조각 업로드)
    kakaoMap.ts, roadview.ts  # 카카오맵 SDK 로드, 로드뷰 유무로 차량 진입 1차 판단
    push.ts               # 웹 푸시 구독 (UI 미연결)
  pages/                  # 라우트 단위 페이지 (search/, candidates/, minigame/, tour/, policy/ 하위 폴더)
  types/                  # 백엔드 API 응답/DTO 타입
public/push-sw.js         # 웹 푸시 수신 서비스 워커
tests/                    # 단위 테스트 (npm test)
scripts/test-integration.mjs  # 실제 백엔드 연동 테스트
```

`components/Workspace`, `components/Listing`은 초기 스캐폴드로 비어 있다(`return null`). 해당 기능은 `pages/`에 있다.

---

## 화면 ↔ 기능 매핑

| 기능 ID | 주소 | 페이지/컴포넌트 |
|---|---|---|
| 첫 화면 | `/` | `pages/Home` (조건 칩, 지도·경사도·로드뷰) |
| `AUTH` 회원·로그인 | `/login`, `/signup`, `/signup/complete`, `/signup/kakao`, `/oauth/kakao/callback`, `/login/link-account`, `/password-reset` | `pages/Login`, `Signup`, `KakaoCallback`, `KakaoSignup`, `LinkAccount`, `PasswordReset` |
| `AUTH-04~06·08` 내 정보 | `/account` | `pages/Account` (사진 자르기, 닉네임, 비밀번호, 카카오 연결, 탈퇴) |
| 약관 | `/policy`, `/policy/:doc` | `pages/policy` (이용약관, 개인정보 처리방침) |
| `WS`, `MEM` 그룹·초대 | `/workspaces`, `/workspaces/new`, `/workspaces/:id/invite`, `/invite/:token`, `/workspaces/:id/settings` | `pages/WorkspaceList`, `WorkspaceCreate`, `WorkspaceInvite`, `Invite`, `WorkspaceSettings` |
| `CHAT`, `REC`, `CAND` 그룹 홈 | `/workspaces/:id/search`, `/workspaces/:id/candidates`, `?tab=ai` | `pages/search/WorkspaceSearch` [대화 / 후보지 / ZIPFIT AI], `AiFeed`, `components/Chat`, `components/Map` |
| `CAND`, `LOC` 후보지 상세 | `/workspaces/:id/candidates/:cid` | `pages/candidates/CandidateDetail` (경사도, 차량 진입 판정·골목 폭, 일조·소음, 로드뷰) |
| `CMP` 비교 · `VOTE` 투표 | 그룹 홈 [후보지 비교], [투표하기] | `components/Comparison`, `components/Vote` |
| `COND`, `REC-03`, `LINK` 조건 확정·매물 검색 | `/workspaces/:id/conditions` | `pages/Conditions` |
| `GAME` 미니게임 (쓰지 않음) | `/workspaces/:id/minigame`은 집보기 준비로 넘김, `/minigame/:gameId`(이전 결과)만 남음 | `pages/minigame/GameResult` |
| `TOUR`, `SIG` 실시간 투어 | `/workspaces/:id/tour/ready` (집보기 준비), `/workspaces/:id/tour/broadcast` (호스트), `/workspaces/:id/tour` (시청자), `/workspaces/:id/tour/recordings` (녹화 목록) | `pages/tour/TourReady`, `TourChecklist`, `TourVisitor`, `BroadcastChat`, `TourViewer`, `TourChatCard`, `TourRecordings`, `RecordingReplay`, `RecordingPlayer`, `RecordingChat`, `lib/webrtc.ts`, `lib/tourRecorder.ts` |
| `NOTI` 알림 | 상단바 | `components/Notification` |

---

## 경계 원칙 — 백엔드와의 책임 분리

- **카카오맵 JS SDK만 클라이언트에서 직접 호출**한다 (도메인 제한된 JS 키 사용, 로드뷰 이미지 캡처/저장 금지). 차량 진입 1차 판단은 로드뷰 이미지가 아니라 후보지 50m 안에 로드뷰가 **있는지만**(`RoadviewClient.getNearestPanoId`) 본다. 백엔드 AI 판정(골목 폭·VLM)이 있으면 그 결과를 따른다.
- **OpenAI 등 외부 LLM API, 카카오 로컬/모빌리티/도보경로 API는 프론트에서 직접 호출하지 않는다.** REC·LOC·LINK의 실제 조회/조합(로컬 LLM 분석, 경사도·진입성 산출, 딥링크 생성)은 백엔드가 서버 키·자체 GPU 서버로 담당하고, 프론트는 결과 표시와 링크 이동만 수행한다.
- 매물 검색 링크는 백엔드가 만들어준 딥링크로 단순 이동만 하며, 프론트에서 URL 파라미터를 직접 조합하지 않는다(크롤링 금지 정책은 Backend README 참고).
- 실시간 투어 영상 스트림은 서버를 거치지 않는다. 시그널링(SDP/ICE)만 서버를 거치고 영상은 P2P(또는 TURN 중계)로 흐른다. 호스트는 1920×1080으로 찍고, 실시간 송출은 받는 기기에 맞춰 PC 1080p·2.5Mbps, 휴대폰 720p·1Mbps로 보낸다. 연결이 오래 약하면 그 연결은 영상을 끄고 소리만 보낸다(`lib/webrtc.ts`, `lib/weakLink.ts`). 목소리는 참여자 모두가 서로 P2P로 주고받는다.
- 투어 녹화(TOUR-07~09)는 투어를 시작하면 서버가 만든다. 호스트 기기가 `MediaRecorder`(4Mbps)로 녹화해 1분 구간, 4초 조각으로 올린다(`lib/tourRecorder.ts`). 카메라를 바꾸거나 화면을 새로 열거나 호스트를 넘기면(새 호스트가) 새 구간을 연다. 녹화에는 호스트 마이크와 받은 참여자 목소리를 섞어 담는다. 섞지 못하는 기기(브라우저가 소리 재생을 막는 경우 등)는 호스트 마이크만 담는다(`lib/voiceMix.ts`). 녹화 중인 투어는 녹화에 동의해야 참여한다. 서버가 암호화해 DB에 저장하고 30일 뒤 지운다. 저장 공간(녹화 합계 상한)이 모자라면 녹화 없이 시작하고 화면에 알린다.
- 다시 보기는 재생 티켓을 붙인 구간 영상 주소(Range)로 구간을 이어 재생한다(`pages/tour/RecordingPlayer.tsx`). 브라우저 녹화(webm)에는 탐색 색인이 없어, 아직 받지 않은 위치로 가면 그 구간 처음부터 받는다. 구간을 1분으로 둔 이유다. 영상 옆(휴대폰은 아래)에 그 집보기 대화를 띄우고, 줄을 누르면 그 시각으로 가서 재생한다(`pages/tour/RecordingChat.tsx`).

---

## Collaboration Rules

- 브랜치 전략: `main` / `develop` / `feature/{기능ID}-{요약}` (예: `feature/REC-01-map-marker`)
- 기능 단위 브랜치 생성 → PR 리뷰(1명 이상 승인) 후 merge, `main`/`develop` 직접 push 금지
- 커밋 컨벤션: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`
- 이슈·PR은 GitHub Issues / Projects로 관리

Team·Schedule은 [Backend README](https://github.com/MockData-Capstone/Backend#team--목데이터) 참고 (팀 구성/일정은 두 저장소 공통).

---

## 관련 문서

| 문서 | 내용 | 링크 |
|---|---|---|
| PRD | 문제 정의, 목표, 요구사항(FR/NFR), 릴리스 범위 | [Backend `PRD.md`](https://github.com/MockData-Capstone/Backend/blob/main/PRD.md) · [Notion](https://app.notion.com/p/3ffb90513fa081478a30fd5e21aa6743) (원본) |
| 기능명세서 | 기능 ID별 CRUD·액터·입력·처리·예외 상세 | [Backend `기능명세서.md`](https://github.com/MockData-Capstone/Backend/blob/main/기능명세서.md) · [Notion](https://app.notion.com/p/3ffb90513fa08135b7d9e3e1e0cbe012) (원본) |
| API 연동 현황 | 화면별 API 연결, 검증 기록, 격리 통합 테스트 실행법 | [`docs/api-integration.md`](docs/api-integration.md) |
| 백엔드 API · 배포 | 엔드포인트·소켓 메시지, 서버·자동 배포 | [Backend README](https://github.com/MockData-Capstone/Backend#api-개요) · [`deploy/README.md`](https://github.com/MockData-Capstone/Backend/blob/main/deploy/README.md) |

> ⚠️ `PRD.md` / `기능명세서.md`는 Backend 저장소에만 있다(Notion 게스트 권한만 있어 Claude 연동이 안 되는 팀원을 위한 로컬 사본). 최신성이 의심되면 Notion 원본을 확인할 것.

---

<sub>© 2026 팀 목데이터 · 계명대학교 컴퓨터공학전공 캡스톤 디자인(1)</sub>
