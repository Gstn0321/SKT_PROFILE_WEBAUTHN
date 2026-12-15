# SKT 과제 8 — WebAuthn
기존 공개 소개 페이지를 빌드 시 가져오고, 가상 계정별 비공개 자료는 PostgreSQL에서 인증된 세션으로만 조회합니다.
## 실행
Node.js 22 이상, PostgreSQL 필요.
환경변수 DATABASE_URL, SESSION_SECRET(32자 이상 무작위 값), APP_ORIGIN(실제 HTTPS origin 또는 http://localhost:3000)을 설정합니다. 비밀값은 저장소에 올리지 않습니다.
```sh
npm install
node prepare.mjs
npm start
```
Render 빌드 명령: npm install && node prepare.mjs
시작 명령: npm start
## 소스
server.mjs: register/options, register/verify, login/options, login/verify, logout, private, passkeys.
public/passkey.js: 브라우저 등록/인증 및 비공개 화면.
## 검증 상태
실제 브라우저 인증 및 배포 검증 전. 성공/실패 기록은 실제 실행 후 확보해야 합니다.
## 제한
마지막 패스키 삭제 후 복구 수단 없음. 공개 가입은 가상 계정 전용이며 실제 신원 확인을 하지 않습니다. 운영 환경의 요청 제한 및 보안 감사가 추가로 필요합니다.
