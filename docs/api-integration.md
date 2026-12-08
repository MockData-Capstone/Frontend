# 통합 테스트

프론트의 API 함수를 실제 백엔드에 연결해 확인하는 테스트(`npm run test:integration`)다. 계정과 그룹을 만들고 지우므로 빈 H2 DB로 띄운 전용 백엔드에서만 돌린다. Node.js 22 이상과 JDK 21이 필요하다.

1. Backend 폴더에서 새 터미널을 열고 전용 백엔드를 켠다.

   ```powershell
   $env:SPRING_CONFIG_IMPORT='optional:file:build/integration-no-env.properties'
   $env:DB_URL='jdbc:h2:mem:zipfit_frontend_integration;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1'
   $env:DB_USERNAME='sa'
   $env:DB_PASSWORD=''
   $env:DB_MIGRATE='false'
   $env:DB_DDL_AUTO='create-drop'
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

2. Frontend 폴더에서 다른 터미널을 열고 테스트를 돌린다.

   ```powershell
   $env:ZIPFIT_TEST_ALLOW_WRITES='isolated-h2'
   npm run test:integration
   ```

3. 끝나면 첫 번째 터미널에서 `Ctrl+C`로 백엔드를 끈다. 테스트 데이터는 함께 사라진다.

## 확인하는 것과 하지 않는 것

- 확인: 가입·로그인, 그룹·초대·멤버, 채팅, 추천·후보지·투표·비교, 조건·매물 링크, 투어 시작·참여·종료, 알림의 API와 소켓
- 확인하지 않음: 녹화 API, 실제 영상 전송, 카카오 로그인, 웹 푸시 수신, 실제 AI 서버(가짜 응답을 쓴다)

## 지금 결과

2026-12-08에 돌린 결과, 확인 30개 중 8번째에서 멈춘다. 멈추지 않게 고친 사본으로 돌리면 26개가 맞고 아래 4개가 지금 동작과 맞지 않는다. 스크립트를 고쳐야 한다.

| 확인 | 스크립트가 기대하는 것 | 지금 동작 |
|---|---|---|
| 후보지 이름 변경과 제외 권한 | 추가한 사람만 제외할 수 있다 | 그룹 멤버 누구나 제외할 수 있다 |
| 조건 제안 수락 | 수락한 제안이 목록에 남는다 | 조건에 반영되고 목록에서 빠진다 |
| 투어 참여와 재입장 | 동의 없이 참여한다 | 녹화 중이면 동의해야 참여한다 |
| 투어 종료와 이력 | 위 확인이 끝난 상태에서 시작한다 | 위 확인이 실패해 함께 실패한다 |

## 별첨

- 배포 DB나 로컬 `zipfit` DB에 연결된 서버에서 돌리지 않는다.
- `integration-no-env.properties`는 만들지 않는다. 없는 파일을 가리켜 Backend의 `.env`를 읽지 않게 하는 값이다.
- 비밀번호 재설정 메일은 테스트가 여는 로컬 SMTP(`127.0.0.1:2525`)로 받는다.
