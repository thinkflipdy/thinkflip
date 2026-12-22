"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { QrAuthStatusResponse } from "@/types/card";
import styles from "@/app/page.module.css";

const TOKEN_STORAGE_KEY = "reading-diary:qr-access-token";

const WIDGETS = [
  {
    id: "flip-card",
    label: "임베드 위젯 01",
    name: "오늘의 질문 카드",
    path: "/widget/flip-card",
    description:
      "카드를 뒤집으면 서버에서 무작위 질문 1장만 받아 보여줍니다. 전체 질문 목록은 외부에 노출되지 않습니다.",
  },
  {
    id: "clock-timer",
    label: "임베드 위젯 02",
    name: "독서 시계와 타이머",
    path: "/widget/clock-timer",
    description:
      "실시간 한국 표준시, 독서 타이머, 하루 목표 시간 대비 원형 진행률을 브라우저에 안전하게 기록합니다.",
  },
] as const;

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string) {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // 저장소 제한 환경 무시
  }
}

export default function QrLandingClient() {
  const [status, setStatus] = useState<QrAuthStatusResponse | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const token = readStoredToken();
      const headers: HeadersInit = {};
      if (token) headers["X-Diary-Token"] = token;

      const res = await fetch("/api/verify-qr", {
        method: "GET",
        headers,
        cache: "no-store",
      });

      if (res.ok) {
        const data = (await res.json()) as QrAuthStatusResponse;
        setStatus(data);
      }
    } catch {
      // 초기 상태 확인 실패 시 조용히 대기
    }
  }, []);

  const verifyCode = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) {
        setIsError(true);
        setMessage("QR 카드에 적힌 인증 코드를 입력해 주세요.");
        return;
      }

      setIsSubmitting(true);
      setIsError(false);
      setMessage(null);

      try {
        const res = await fetch("/api/verify-qr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: trimmed }),
        });

        const data = (await res.json()) as {
          authenticated?: boolean;
          token?: string;
          buyerLabel?: string;
          mode?: "supabase" | "demo";
          notionTemplateUrl?: string | null;
          error?: string;
        };

        if (!res.ok || !data.authenticated) {
          setIsError(true);
          setMessage(data.error || "인증 코드를 확인할 수 없습니다.");
          return;
        }

        if (data.token) {
          saveStoredToken(data.token);
        }

        setCodeInput("");
        setIsError(false);
        setMessage("구매자 인증이 완료되었습니다. 아래 위젯과 노션 링크를 이용하실 수 있습니다.");
        await fetchStatus();
      } catch {
        setIsError(true);
        setMessage("연결이 잠시 원활하지 않습니다. 다시 시도해 주세요.");
      } finally {
        setIsSubmitting(false);
      }
    },
    [fetchStatus]
  );

  useEffect(() => {
    let active = true;

    async function initialize() {
      const params = new URLSearchParams(window.location.search);
      const urlCode = params.get("code")?.trim();

      if (urlCode) {
        try {
          const res = await fetch("/api/verify-qr", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: urlCode }),
          });
          const data = (await res.json()) as {
            authenticated?: boolean;
            token?: string;
            error?: string;
          };

          if (active) {
            if (res.ok && data.authenticated) {
              if (data.token) saveStoredToken(data.token);
              setIsError(false);
              setMessage(
                "구매자 인증이 완료되었습니다. 아래 위젯과 노션 링크를 이용하실 수 있습니다."
              );
              params.delete("code");
              const nextSearch = params.toString();
              const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
              window.history.replaceState({}, "", nextUrl);
            } else {
              setIsError(true);
              setMessage(data.error || "인증 코드를 확인할 수 없습니다.");
            }
          }
        } catch {
          if (active) {
            setIsError(true);
            setMessage("연결이 잠시 원활하지 않습니다. 다시 시도해 주세요.");
          }
        }
      }

      if (active) {
        await fetchStatus();
      }
    }

    void initialize();

    return () => {
      active = false;
    };
  }, [fetchStatus]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await verifyCode(codeInput);
  };

  const handleCopyEmbedUrl = async (id: string, path: string) => {
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setIsError(true);
      setMessage("클립보드 복사가 제한되어 있습니다. 주소를 직접 복사해 주세요.");
    }
  };

  const isUnlocked = Boolean(status?.authenticated) || status?.required === false;

  return (
    <main className={styles.page}>
      <div className={styles.wrapper}>
        <section className={styles.hero}>
          <span className={styles.kicker}>노션 연결형 독서 다이어리</span>
          <h1 className={styles.title}>
            문장을 옮겨 적고,
            <br />
            <span className="highlighter-mark">나만의 속도로 쌓아가는</span> 독서 기록
          </h1>
          <p className={styles.subtitle}>
            동봉된 QR 코드로 접속한 구매자 전용 공간입니다. 아래 두 가지 위젯 주소를 노션 페이지에
            임베드하여 바로 사용하실 수 있습니다.
          </p>

          <div className={styles.statusRow}>
            <span className={styles.statusBadge}>
              <span
                className={`${styles.statusDot} ${
                  !isUnlocked ? styles.statusDotPending : ""
                }`}
                aria-hidden="true"
              />
              {status === null
                ? "연결 상태를 확인하는 중"
                : status.authenticated
                  ? `인증 완료 · ${status.buyerLabel || "구매자 전용"}`
                  : status.required
                    ? "구매자 QR 코드 인증 필요"
                    : "바로 체험 가능 · 선택형 인증 모드"}
            </span>
          </div>
        </section>

        <section className={styles.sectionCard} aria-label="구매자 인증 코드">
          <h2 className={styles.sectionTitle}>구매자 QR 인증</h2>
          <p className={styles.sectionDesc}>
            QR 코드로 접속하면 자동으로 인증되며, 직접 코드를 입력해 등록할 수도 있습니다. 한 번
            인증된 기기에서는 다시 입력하지 않고 계속 이용할 수 있습니다.
          </p>

          {!status?.authenticated && (
            <form className={styles.qrForm} onSubmit={handleSubmit}>
              <label htmlFor="landing-qr-input" className="sr-only">
                구매자 인증 코드
              </label>
              <input
                id="landing-qr-input"
                type="text"
                className={styles.qrInput}
                placeholder="인증 코드 입력 (예: DIARY-SAMPLE-001)"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                autoComplete="off"
                disabled={isSubmitting}
              />
              <button
                type="submit"
                id="landing-qr-submit"
                className="btn-sage"
                disabled={isSubmitting}
              >
                {isSubmitting ? "확인 중..." : "코드 인증"}
              </button>
            </form>
          )}

          {message && (
            <p className={`${styles.notice} ${isError ? styles.noticeError : ""}`} role="status">
              {message}
            </p>
          )}

          {status?.notionTemplateUrl && isUnlocked && (
            <div className={styles.notionLinkBox}>
              <div className={styles.notionLinkText}>
                <strong>노션 독서 다이어리 템플릿</strong>
                <span>인증된 구매자 전용 복제 페이지로 이동합니다.</span>
              </div>
              <a
                href={status.notionTemplateUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-sage"
                style={{ textDecoration: "none" }}
              >
                노션으로 복제하기
              </a>
            </div>
          )}
        </section>

        <section className={styles.sectionCard} aria-label="노션 임베드 위젯 목록">
          <h2 className={styles.sectionTitle}>노션 임베드 전용 위젯</h2>
          <p className={styles.sectionDesc}>
            노션 페이지에서 <strong>/임베드</strong> 를 입력한 뒤 아래 주소를 붙여 넣으면 상단 메뉴
            없이 깔끔한 종이 여백 그대로 들어갑니다.
          </p>

          <div className={styles.widgetList}>
            {WIDGETS.map((widget) => (
              <article key={widget.id} className={styles.widgetItem}>
                <div className={styles.widgetInfo}>
                  <span className={styles.widgetLabel}>{widget.label}</span>
                  <h3 className={styles.widgetName}>{widget.name}</h3>
                  <p className={styles.widgetDesc}>{widget.description}</p>
                  <code className={styles.widgetPath}>{widget.path}</code>
                </div>

                <div className={styles.widgetActions}>
                  <Link href={widget.path} className="btn-sage">
                    위젯 열기
                  </Link>
                  <button
                    type="button"
                    className="btn-paper"
                    onClick={() => void handleCopyEmbedUrl(widget.id, widget.path)}
                  >
                    {copiedId === widget.id ? "주소 복사됨" : "임베드 주소 복사"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <p className={styles.footerNote}>
          완성의 압박 없이, 읽은 문장과 생각을 하루 한 겹씩 남겨보세요.
        </p>
      </div>
    </main>
  );
}
