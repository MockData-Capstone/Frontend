# ZIPFIT Frontend

ZIPFIT은 같이 살 집을 구하는 그룹이 대화하고, AI 추천 위치를 비교·투표하고, 실시간 영상으로 집을 함께 보는 서비스다. 이 저장소는 웹 화면을 담는다.

- 서비스: <https://zipfitland.com>
- 다른 저장소: [Backend](https://github.com/MockData-Capstone/Backend), [AI](https://github.com/MockData-Capstone/AI)
- 2026 계명대학교 컴퓨터공학전공 캡스톤 디자인(1), 팀 목데이터

## 로컬에서 켜기

Node.js 22 이상이 필요하다.

1. 백엔드를 켠다. [백엔드 로컬에서 켜기](https://github.com/MockData-Capstone/Backend/blob/main/docs/개발/로컬에서_켜기.md)
2. `.env.local` 파일을 만들고 카카오맵 JavaScript 키를 적는다.

   ```
   VITE_KAKAO_JS_KEY=키
   ```

3. 실행한다.

   ```bash
   npm install
   npm run dev
   ```

`http://localhost:5173`에서 열린다. `127.0.0.1`로 열면 로그인 쿠키가 공유되지 않는다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run lint` | ESLint |
| `npm test` | 단위 테스트 (`tests/`) |
| `npm run build` | 타입 검사와 배포용 빌드 |
| `npm run dev:mobile` | 폰으로 집보기 시험 ([실시간 집보기](docs/실시간_집보기.md)) |
| `npm run test:integration` | 실제 백엔드 연결 테스트 ([통합 테스트](docs/api-integration.md)) |

## 환경 변수

| 변수 | 뜻 | 없을 때 |
|---|---|---|
| `VITE_KAKAO_JS_KEY` | 카카오맵 JavaScript 키 | 지도·로드뷰·장소 검색이 나오지 않는다 |
| `VITE_API_BASE_URL` | 백엔드 주소. 빈 값이면 지금 페이지와 같은 주소 | `http://localhost:8080` |
| `VITE_NOTIFICATIONS` | `off`면 알림을 끈다 | 켜짐 |
| `DEV_BACKEND_URL`, `DEV_BACKEND_ORIGIN` | `npm run dev:mobile`이 요청을 넘길 백엔드 주소와 Origin (`.env.mobile`) | `http://localhost:8080` |

카카오 REST API 키 같은 서버용 키는 프론트에 넣지 않는다.

## 문서

| 문서 | 내용 |
|---|---|
| [화면과 기능](docs/화면과_기능.md) | 화면 주소별 기능과 코드 |
| [코드 구조](docs/코드_구조.md) | 폴더별 역할, 사용 기술 |
| [백엔드와 나눈 역할](docs/백엔드와_나눈_역할.md) | 카카오맵 JS SDK, 로그인 유지 |
| [실시간 집보기](docs/실시간_집보기.md) | 영상, 녹화, 다시 보기, 폰 시험 |
| [통합 테스트](docs/api-integration.md) | 실제 백엔드 연결 테스트 |
| [API 연동 기록](docs/기록/API_연동_기록.md) | 지난 작업 기록 |
| [기능명세서](https://github.com/MockData-Capstone/Backend/blob/main/기능명세서.md), [API명세서](https://github.com/MockData-Capstone/Backend/blob/main/API명세서.md) | Backend 저장소에 있다 |

## 올리고 배포하기

브랜치, 커밋, PR 규칙은 [협업 규칙](https://github.com/MockData-Capstone/Backend/blob/main/docs/개발/협업_규칙.md)을 따른다. `main`에 합치고 CI가 통과하면 서버가 자동으로 배포한다([프론트 배포](https://github.com/MockData-Capstone/Backend/blob/main/deploy/docs/6_프론트_배포.md)).
