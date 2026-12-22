# 문장의 여백 — 노션 연결형 독서 다이어리 위젯

노션 독서 다이어리에 깔끔하게 임베드할 수 있는 **실시간 KST 독서 타이머 위젯**과 **서버 기반 무작위 3D 질문 카드 위젯**, 그리고 **선택형 구매자 QR 인증**을 포함한 Next.js 프로젝트입니다.

## 주요 페이지

- `/` : 구매자 QR 코드 인증 및 노션 템플릿·임베드 주소 안내
- `/widget/clock-timer` : 실시간 한국 표준시, 독서 타이머(시작/일시정지/초기화), 일일 목표 원형 게이지(브라우저 저장)
- `/widget/flip-card` : 3D 플립 질문 카드 위젯 (`POST /api/draw-card`에서 무작위 1장만 수신)

## 핵심 보안 구조 (질문 카드 전체 유출 방지)

- 전체 질문 카드 목록은 프론트엔드 코드 및 번들에 절대 포함되지 않습니다 (`import "server-only"` 강제).
- Supabase `cards` 및 `qr_codes` 테이블은 `RLS` 강제 활성화 및 `anon`/`authenticated` 직접 조회 권한 회수(`REVOKE ALL`)가 적용됩니다.
- 오직 서버 API(`POST /api/draw-card`)에서 `service_role` 권한으로 DB RPC(`draw_random_card`)를 호출해 **무작위 1장만** 반환합니다.

## 로컬 실행

```bash
npm install
cp .env.example .env.local
npm run dev
```

환경 변수를 아직 채우지 않아도 서버 전용 샘플 카드 4장(`src/lib/server/sampleCards.ts`)으로 바로 실행해 확인할 수 있습니다.

## 배포 및 노션 연결 안내

- Supabase SQL 스키마: `supabase/schema.sql`
- 34장 CSV 업로드 예시: `supabase/cards_sample.csv`
- 노션 다이어리 설계(1~4번 요구사항) 및 Vercel 배포 순서: `docs/NOTION_AND_VERCEL_GUIDE.md`
