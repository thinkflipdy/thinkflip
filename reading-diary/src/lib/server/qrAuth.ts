import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "./supabaseAdmin";

export const DIARY_ACCESS_COOKIE = "diary_access_token";
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 180; // 180일 유지

const DEMO_CODES: Record<string, { buyerLabel: string; maxUses: number; isOneTime: boolean }> = {
  "DIARY-SAMPLE-001": {
    buyerLabel: "테스트 구매자 (1회 인증)",
    maxUses: 1,
    isOneTime: true,
  },
  "DIARY-MULTI-002": {
    buyerLabel: "다중 기기 구매자 (최대 3회 인증)",
    maxUses: 3,
    isOneTime: false,
  },
};

const demoUsageMap = new Map<string, number>();

export interface VerifiedTokenPayload {
  code: string;
  buyerLabel: string;
  exp: number;
}

export function isQrAuthRequired(): boolean {
  return process.env.REQUIRE_QR_AUTH?.trim().toLowerCase() === "true";
}

export function getNotionTemplateUrl(): string | null {
  const url = process.env.NOTION_TEMPLATE_URL?.trim();
  return url ? url : null;
}

function getTokenSecret(): string {
  return (
    process.env.QR_TOKEN_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "local-dev-reading-diary-secret-key"
  );
}

function signPayload(encodedPayload: string): string {
  return createHmac("sha256", getTokenSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createAccessToken(code: string, buyerLabel: string): string {
  const payload: VerifiedTokenPayload = {
    code,
    buyerLabel,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifyAccessToken(token: string | null | undefined): VerifiedTokenPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSignature = signPayload(encodedPayload);
  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSignature, "utf8");

  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as VerifiedTokenPayload;

    if (!parsed.code || typeof parsed.exp !== "number" || parsed.exp < Date.now()) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(request: Request): string | null {
  const headerToken = request.headers.get("x-diary-token")?.trim();
  if (headerToken) return headerToken;

  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return null;

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const [rawName, ...rest] = pair.trim().split("=");
    if (rawName === DIARY_ACCESS_COOKIE) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export type RedeemQrResult =
  | {
      ok: true;
      token: string;
      buyerLabel: string;
      mode: "supabase" | "demo";
      notionTemplateUrl: string | null;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export async function verifyAndRedeemQrCode(rawCode: string): Promise<RedeemQrResult> {
  const normalizedCode = rawCode.trim().toUpperCase();
  if (!normalizedCode || normalizedCode.length < 4 || normalizedCode.length > 64) {
    return {
      ok: false,
      status: 400,
      error: "인증 코드 형식이 올바르지 않습니다.",
    };
  }

  const supabase = getSupabaseAdmin();

  // Supabase 미설정 시 로컬 데모 코드로 동작 확인 지원
  if (!supabase) {
    const demo = DEMO_CODES[normalizedCode];
    if (!demo) {
      return {
        ok: false,
        status: 401,
        error: "유효하지 않은 구매자 인증 코드입니다. (테스트 코드: DIARY-SAMPLE-001)",
      };
    }

    const used = demoUsageMap.get(normalizedCode) ?? 0;
    const limit = demo.isOneTime ? 1 : demo.maxUses;
    if (used >= limit) {
      return {
        ok: false,
        status: 403,
        error: "이미 인증 횟수를 모두 사용한 코드입니다.",
      };
    }

    demoUsageMap.set(normalizedCode, used + 1);
    const token = createAccessToken(normalizedCode, demo.buyerLabel);

    return {
      ok: true,
      token,
      buyerLabel: demo.buyerLabel,
      mode: "demo",
      notionTemplateUrl: getNotionTemplateUrl(),
    };
  }

  const { data: row, error: fetchError } = await supabase
    .from("qr_codes")
    .select("id, code, buyer_label, is_one_time, max_uses, used_count, is_active, first_used_at, expires_at")
    .eq("code", normalizedCode)
    .maybeSingle();

  if (fetchError) {
    console.error("[verify-qr] Supabase 조회 오류:", fetchError.message);
    return {
      ok: false,
      status: 500,
      error: "인증 확인 중 일시적인 오류가 발생했습니다.",
    };
  }

  if (!row || !row.is_active) {
    return {
      ok: false,
      status: 401,
      error: "유효하지 않거나 비활성화된 인증 코드입니다.",
    };
  }

  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    return {
      ok: false,
      status: 403,
      error: "사용 기한이 만료된 인증 코드입니다.",
    };
  }

  const effectiveLimit = row.is_one_time ? 1 : Math.max(1, Number(row.max_uses) || 1);
  const currentUsed = Number(row.used_count) || 0;

  if (currentUsed >= effectiveLimit) {
    return {
      ok: false,
      status: 403,
      error: "이미 인증이 완료된 일회용 코드입니다.",
    };
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("qr_codes")
    .update({
      used_count: currentUsed + 1,
      first_used_at: row.first_used_at ?? nowIso,
      last_used_at: nowIso,
    })
    .eq("id", row.id)
    .eq("used_count", currentUsed)
    .select("id")
    .maybeSingle();

  if (updateError || !updated) {
    return {
      ok: false,
      status: 409,
      error: "동시에 인증 요청이 처리되었습니다. 잠시 후 다시 확인해 주세요.",
    };
  }

  const buyerLabel = row.buyer_label || "구매자 인증 완료";
  const token = createAccessToken(row.code, buyerLabel);

  return {
    ok: true,
    token,
    buyerLabel,
    mode: "supabase",
    notionTemplateUrl: getNotionTemplateUrl(),
  };
}
