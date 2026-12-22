import "server-only";
import { randomInt } from "node:crypto";
import type { DrawnCard } from "@/types/card";

/**
 * Supabase 환경 변수가 설정되기 전 로컬 실행 확인용 샘플 카드 4장입니다.
 * 이 파일은 'server-only'로 보호되어 프론트엔드 번들에 절대 포함되지 않습니다.
 * 실제 서비스에서는 Supabase cards 테이블에 34장을 업로드해 사용하세요.
 */
const SAMPLE_CARDS: readonly DrawnCard[] = [
  {
    id: 1,
    cardNumber: 1,
    category: "문장의 결",
    prompt: "오늘 읽은 페이지에서 이유 없이 한 번 더 눈이 머문 문장은 무엇인가요?",
    subPrompt: "그 문장을 그대로 옮겨 적고, 지금의 나에게 왜 닿았는지 한 줄로 남겨보세요.",
  },
  {
    id: 2,
    cardNumber: 2,
    category: "시선의 이동",
    prompt: "책 속 인물이나 저자의 태도 가운데, 지금의 내가 닮고 싶거나 멀어지고 싶은 지점이 있나요?",
    subPrompt: "공감과 불편함 모두 지금의 나를 비추는 단서가 됩니다.",
  },
  {
    id: 3,
    cardNumber: 3,
    category: "기억의 겹",
    prompt: "오늘 마주한 장면이 불러온 나만의 오래된 기억이나 계절이 있다면 어떤 모습인가요?",
    subPrompt: "책의 문장 옆에 떠오른 장면의 온도와 공기를 천천히 적어보세요.",
  },
  {
    id: 4,
    cardNumber: 4,
    category: "여백의 질문",
    prompt: "책을 덮은 뒤에도 바로 답이 나지 않아 마음에 남겨두고 싶은 물음은 무엇인가요?",
    subPrompt: "결론을 내리지 않아도 괜찮습니다. 오늘의 질문을 그대로 기록해 두세요.",
  },
] as const;

export function drawSampleCard(excludeId?: number | null): DrawnCard {
  const pool =
    excludeId !== null && excludeId !== undefined && SAMPLE_CARDS.length > 1
      ? SAMPLE_CARDS.filter((card) => card.id !== excludeId)
      : SAMPLE_CARDS;

  const index = randomInt(0, pool.length);
  return pool[index];
}
