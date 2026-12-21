# One.base 무료 배포 가이드 (결제 카드 없이 안전하게 올리기)

이 프로젝트는 **정적 빌드(`dist`)** 와 **Firebase(Auth · Firestore 실시간 채팅/파일/음성)** 로 동작하므로, 아래 무료 호스팅 서비스에서 결제 정보 없이 배포할 수 있습니다.

## 1. 공통 준비: GitHub에 코드 올리기
1. AI Studio의 **GitHub** 버튼으로 이 프로젝트를 본인 GitHub 저장소에 내보냅니다.
2. `.env` 파일이나 개인 비밀 키(`GEMINI_API_KEY`, `ONEBASE_ADMIN_CODE`)는 절대 GitHub 저장소에 직접 올리지 마세요.

## 2. 추천 무료 배포 사이트 (카드 등록 불필요)

### ① Cloudflare Pages (추천)
- 사이트: https://pages.cloudflare.com/
- 장점: 개인 프로젝트 기준 대역폭 제한이 매우 넉넉하고 무료 HTTPS 도메인(`*.pages.dev`) 제공
- 설정:
  - Build command: `npm run build`
  - Build output directory: `dist`
  - 포함 설정 파일: `public/_redirects`, `public/_headers` (자동 적용)

### ② Vercel (Hobby 무료 플랜)
- 사이트: https://vercel.com/
- 장점: GitHub 연결 즉시 자동 배포 및 무료 HTTPS 도메인(`*.vercel.app`) 제공
- 설정:
  - Framework Preset: `Vite`
  - Build Command: `npm run build`
  - Output Directory: `dist`
  - 포함 설정 파일: `vercel.json` (자동 적용)

### ③ Netlify (Free 플랜)
- 사이트: https://www.netlify.com/
- 장점: 간편한 GitHub 자동 배포 및 무료 HTTPS 도메인(`*.netlify.app`) 제공
- 설정:
  - Build command: `npm run build`
  - Publish directory: `dist`
  - 포함 설정 파일: `netlify.toml`, `public/_redirects`, `public/_headers`

### ④ GitHub Pages (참고)
- 사이트: https://pages.github.com/
- 참고: 하위 경로(`username.github.io/repo`)에서 열릴 수 있어 기본 도메인 루트로 서비스되는 **Cloudflare Pages** 또는 **Vercel**을 더 권장합니다.

### ⑤ Render (선택: 서버 기능 `/api/*`까지 외부에서 돌릴 때)
- 사이트: https://render.com/
- 무료 정적 호스팅만 써도 화면·로그인·커뮤니티·게임 점수·실시간 채팅(파일·이미지·동영상·음성 포함)은 정상 작동합니다.
- AI 도구·다운로드 코드 검증·관리자/보안 서버 API(`/api/*`)까지 외부에서 실행하려면 저장소의 `render.yaml`로 Render Web Service를 연결하고, Render 환경 변수에 `GEMINI_API_KEY`, `ONEBASE_ADMIN_CODE`를 직접 등록하세요. (무료 플랜은 일정 시간 미사용 시 절전될 수 있습니다.)

## 3. 배포 직후 꼭 해야 할 설정 (중요)

1. **Firebase Google 로그인 도메인 허용**
   - Firebase 콘솔 열기: https://console.firebase.google.com/project/braided-carport-510114-s7/authentication/settings
   - **승인된 도메인(Authorized domains)** 에 실제 배포 주소(예: `my-onebase.pages.dev` 또는 `my-onebase.vercel.app`)를 추가하세요. 추가하지 않으면 Google 로그인이 차단됩니다.
2. **Firestore 보안 규칙 점검**
   - 공개하기 전에 프로젝트의 `firestore.rules`를 검토해 필요한 범위로 유지하세요.
3. **검색 엔진 등록 (`one.base`)**
   - `public/sitemap.xml`의 `<loc>` 주소를 실제 배포 주소로 수정한 뒤 다시 배포합니다.
   - Google / Chrome 검색 등록: https://search.google.com/search-console
   - Microsoft Edge (Bing) 검색 등록: https://www.bing.com/webmasters
   - 두 곳 모두 사이트 주소와 `배포주소/sitemap.xml`을 제출하세요.
