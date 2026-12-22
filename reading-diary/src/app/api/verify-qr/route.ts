import { NextResponse } from "next/server";
import {
  DIARY_ACCESS_COOKIE,
  extractTokenFromRequest,
  getNotionTemplateUrl,
  isQrAuthRequired,
  verifyAccessToken,
  verifyAndRedeemQrCode,
} from "@/lib/server/qrAuth";
import { getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import { checkRateLimit, getClientIp } from "@/lib/server/rateLimit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const required = isQrAuthRequired();
  const mode = getSupabaseAdmin() ? ("supabase" as const) : ("demo" as const);
  const token = extractTokenFromRequest(request);
  const verified = verifyAccessToken(token);

  return NextResponse.json(
    {
      required,
      authenticated: Boolean(verified),
      mode,
      buyerLabel: verified?.buyerLabel,
      notionTemplateUrl: verified || !required ? getNotionTemplateUrl() : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limit = checkRateLimit(`qr:${ip}`, 10, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "인증 시도가 너무 많습니다. 1분 뒤 다시 시도해 주세요." },
      {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSec),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  let code = "";
  try {
    const body = (await request.json()) as { code?: unknown };
    if (typeof body?.code === "string") {
      code = body.code;
    }
  } catch {
    return NextResponse.json(
      { error: "인증 코드를 입력해 주세요." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await verifyAndRedeemQrCode(code);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const response = NextResponse.json(
    {
      authenticated: true,
      token: result.token,
      buyerLabel: result.buyerLabel,
      mode: result.mode,
      notionTemplateUrl: result.notionTemplateUrl,
    },
    { headers: { "Cache-Control": "no-store" } }
  );

  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(DIARY_ACCESS_COOKIE, result.token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });

  return response;
}
