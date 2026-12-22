import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { drawSampleCard } from "@/lib/server/sampleCards";
import {
  extractTokenFromRequest,
  isQrAuthRequired,
  verifyAccessToken,
} from "@/lib/server/qrAuth";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";
import type { DrawnCard } from "@/types/card";

export const dynamic = "force-dynamic";

interface SupabaseCardRow {
  id: number;
  card_number: number;
  category: string;
  prompt: string;
  sub_prompt: string;
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(`draw:${ip}`, 25, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "요청이 너무 많습니다. 잠시 숨을 고른 뒤 다시 뽑아 주세요." },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSec),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  // 선택형 QR 구매자 인증이 활성화된 경우 세션 검증
  if (isQrAuthRequired()) {
    const token = extractTokenFromRequest(request);
    const verified = verifyAccessToken(token);
    if (!verified) {
      return NextResponse.json(
        {
          error: "구매자 QR 인증이 필요합니다.",
          code: "AUTH_REQUIRED",
        },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }
  }

  // 직전 카드 1장만 제외할 수 있도록 단일 정수 ID만 허용 (전체 열거 방지)
  let excludeId: number | null = null;
  try {
    const body = (await request.json()) as { excludeId?: unknown };
    if (
      typeof body?.excludeId === "number" &&
      Number.isInteger(body.excludeId) &&
      body.excludeId > 0
    ) {
      excludeId = body.excludeId;
    }
  } catch {
    // 본문이 비어 있는 요청도 허용
  }

  const supabase = getSupabaseAdmin();

  if (!supabase) {
    const card = drawSampleCard(excludeId);
    return NextResponse.json(
      { card, source: "demo" as const },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" } }
    );
  }

  const { data, error } = await supabase.rpc("draw_random_card", {
    p_exclude_id: excludeId,
  });

  if (error) {
    console.error("[draw-card] Supabase RPC 오류:", error.message);
    return NextResponse.json(
      { error: "질문 카드를 불러오는 중 오류가 발생했습니다." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rows = (Array.isArray(data) ? data : []) as SupabaseCardRow[];
  const selected = rows[0];

  if (!selected) {
    return NextResponse.json(
      { error: "등록된 활성 질문 카드가 없습니다. Supabase cards 테이블을 확인해 주세요." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const card: DrawnCard = {
    id: Number(selected.id),
    cardNumber: Number(selected.card_number),
    category: selected.category,
    prompt: selected.prompt,
    subPrompt: selected.sub_prompt || "",
  };

  return NextResponse.json(
    { card, source: "supabase" as const },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" } }
  );
}

export async function GET() {
  return NextResponse.json(
    { error: "POST 방식으로만 질문 카드를 뽑을 수 있습니다." },
    { status: 405, headers: { Allow: "POST", "Cache-Control": "no-store" } }
  );
}
