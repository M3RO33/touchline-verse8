# TOUCHLINE · Verse8

TOUCHLINE v30 (1.28.0)의 Verse8 이식용 Vite·React 소스입니다. 3D 경기, VAR, 전후반 추가시간, 커리어, 첫 휘슬 튜토리얼과 상점이 들어 있습니다. 상점에서 산 복장은 시작 화면과 실제 경기의 심판에 적용됩니다.

v30에서는 기본 주심복을 무료로 유지하고, 유료 주심복을 6만~32만 원, 컨셉 복장을 65만~320만 원으로 조정했습니다. 기존 보유 복장은 브라우저의 `touchline.career.v1`에 저장됩니다.

## 실행

Node.js 20.19+ 또는 22.12+와 pnpm이 필요합니다.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm build
pnpm test
```

## Verse8에서 이어서 작업하기

1. 이 저장소의 `main`에서 `src`, `public/assets`, `licenses`, `index.html`, `package.json`, `pnpm-lock.yaml`, `vite.config.ts`를 가져옵니다. 이전 ZIP은 각 버전의 보관본입니다.
2. 기존 Verse8 프로젝트에 반영할 때는 [이식 요청문](IMPORT-PROMPT.ko.txt)을 사용합니다. 프로젝트 식별자와 SDK 설정을 유지하면서 필요한 의존성과 진입점을 병합합니다.
3. Preview에서 첫 휘슬, 일반 경기·VAR, 상점의 3D 착용과 경기 내 적용을 확인합니다.

## 파일 구조

- `src/main.tsx`에서 React로 화면을 마운트한 뒤 `src/game/app.js`를 한 번 실행합니다. 경기·모델·애니메이션·판정 로직은 `src/game`에 있습니다.
- `public/assets`에는 선수 메시·텍스처와 복장 GLB 모델 5개가 있습니다. 모델 파일과 `licenses`의 출처·라이선스를 함께 옮깁니다.
- `SOURCE-PROVENANCE.json`에는 이식한 모듈과 바이너리 에셋의 SHA-256 해시가 있습니다.
- `scripts/prepare-source.mjs`는 개발 작업 공간의 원본 게임에서 소스를 갱신하는 스크립트입니다. 체크아웃한 저장소에서 게임을 실행할 때는 생성된 `src/game`을 그대로 사용합니다.

로컬 프로덕션 빌드와 Chrome WebGL에서 모델 미리보기, 복장 구매, 기존 복장 장착, 새로고침 후 자금 유지를 확인했습니다. Verse8 환경에서의 검증은 Preview에서 진행합니다.
