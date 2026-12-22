-- ============================================================================
-- 독서 다이어리 위젯 & QR 구매자 인증 Supabase 스키마
-- 핵심 보안 원칙:
--   1. cards, qr_codes 테이블은 RLS(Row Level Security)를 강제 적용합니다.
--   2. anon / authenticated 역할의 모든 직접 조회·수정 권한을 회수(REVOKE)합니다.
--   3. 오직 Next.js 서버 API(SUPABASE_SERVICE_ROLE_KEY)에서만 접근합니다.
-- ============================================================================

-- 1) 질문 카드 테이블 (실제 34장 문구를 업로드하는 테이블)
CREATE TABLE IF NOT EXISTS public.cards (
  id BIGSERIAL PRIMARY KEY,
  card_number SMALLINT UNIQUE NOT NULL,
  category TEXT NOT NULL DEFAULT '오늘의 질문',
  prompt TEXT NOT NULL,
  sub_prompt TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2) 구매자 QR 인증 코드 테이블 (선택형 일회용 / 제한 횟수 인증)
CREATE TABLE IF NOT EXISTS public.qr_codes (
  id BIGSERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  buyer_label TEXT DEFAULT '',
  is_one_time BOOLEAN NOT NULL DEFAULT TRUE,
  max_uses INTEGER NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  first_used_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_cards_active ON public.cards (is_active) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_qr_codes_code ON public.qr_codes (code);

-- updated_at 자동 갱신 트리거
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cards_updated_at ON public.cards;
CREATE TRIGGER trg_cards_updated_at
  BEFORE UPDATE ON public.cards
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3) RLS(행 수준 보안) 및 외부 직접 조회 원천 차단
-- ============================================================================
ALTER TABLE public.cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cards FORCE ROW LEVEL SECURITY;

ALTER TABLE public.qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_codes FORCE ROW LEVEL SECURITY;

-- 외부 클라이언트(anon, authenticated)의 테이블 직접 접근 완전 차단
REVOKE ALL ON TABLE public.cards FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.qr_codes FROM PUBLIC, anon, authenticated;

-- 참고: anon / authenticated용 SELECT 정책을 의도적으로 생성하지 않습니다.
-- 따라서 프론트엔드나 REST API(/rest/v1/cards)로 전체 목록을 조회해도
-- 권한 오류 또는 빈 결과가 반환되어 질문 카드 34장 전체 유출을 방지합니다.
-- 오직 service_role 키를 가진 서버 API(POST /api/draw-card)만 조회할 수 있습니다.

-- ============================================================================
-- 4) 서버 전용 무작위 1장 추출 RPC 함수
--    DB 레벨에서도 단 1행(LIMIT 1)만 반환하도록 제한합니다.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.draw_random_card(p_exclude_id BIGINT DEFAULT NULL)
RETURNS TABLE (
  id BIGINT,
  card_number SMALLINT,
  category TEXT,
  prompt TEXT,
  sub_prompt TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_active_count
  FROM public.cards
  WHERE is_active = TRUE;

  IF v_active_count = 0 THEN
    RETURN;
  END IF;

  -- 활성 카드가 2장 이상이면 직전에 뽑은 카드(p_exclude_id) 1장만 제외
  IF v_active_count > 1 AND p_exclude_id IS NOT NULL THEN
    RETURN QUERY
    SELECT c.id, c.card_number, c.category, c.prompt, c.sub_prompt
    FROM public.cards AS c
    WHERE c.is_active = TRUE
      AND c.id <> p_exclude_id
    ORDER BY RANDOM()
    LIMIT 1;
  ELSE
    RETURN QUERY
    SELECT c.id, c.card_number, c.category, c.prompt, c.sub_prompt
    FROM public.cards AS c
    WHERE c.is_active = TRUE
    ORDER BY RANDOM()
    LIMIT 1;
  END IF;
END;
$$;

-- RPC 함수 역시 외부(PUBLIC, anon, authenticated) 호출 차단, service_role만 허용
REVOKE ALL ON FUNCTION public.draw_random_card(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.draw_random_card(BIGINT) TO service_role;

-- ============================================================================
-- 5) 샘플 더미 카드 4장 초기 데이터 (실제 34장은 CSV 업로드 후 아래 샘플을 교체하세요)
-- ============================================================================
INSERT INTO public.cards (card_number, category, prompt, sub_prompt, is_active)
VALUES
  (1, '문장의 결', '오늘 읽은 페이지에서 이유 없이 한 번 더 눈이 머문 문장은 무엇인가요?', '그 문장을 그대로 옮겨 적고, 지금의 나에게 왜 닿았는지 한 줄로 남겨보세요.', TRUE),
  (2, '시선의 이동', '책 속 인물이나 저자의 태도 가운데, 지금의 내가 닮고 싶거나 멀어지고 싶은 지점이 있나요?', '공감과 불편함 모두 지금의 나를 비추는 단서가 됩니다.', TRUE),
  (3, '기억의 겹', '오늘 마주한 장면이 불러온 나만의 오래된 기억이나 계절이 있다면 어떤 모습인가요?', '책의 문장 옆에 떠오른 장면의 온도와 공기를 천천히 적어보세요.', TRUE),
  (4, '여백의 질문', '책을 덮은 뒤에도 바로 답이 나지 않아 마음에 남겨두고 싶은 물음은 무엇인가요?', '결론을 내리지 않아도 괜찮습니다. 오늘의 질문을 그대로 기록해 두세요.', TRUE)
ON CONFLICT (card_number) DO NOTHING;

-- ============================================================================
-- 6) 테스트용 구매자 QR 인증 코드 예시 (실제 판매 시 주문별 고유 코드로 발급)
-- ============================================================================
INSERT INTO public.qr_codes (code, buyer_label, is_one_time, max_uses, is_active)
VALUES
  ('DIARY-SAMPLE-001', '테스트 구매자 (1회 인증)', TRUE, 1, TRUE),
  ('DIARY-MULTI-002', '다중 기기 구매자 (최대 3회 인증)', FALSE, 3, TRUE)
ON CONFLICT (code) DO NOTHING;
