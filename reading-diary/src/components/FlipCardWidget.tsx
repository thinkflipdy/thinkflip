"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { DrawCardResponse, DrawnCard, QrAuthStatusResponse } from "@/types/card";
import styles from "./FlipCardWidget.module.css";

const TOKEN_STORAGE_KEY = "reading-diary:qr-access-token";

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
    // 저장소 접근 제한 환경에서는 쿠키 기반 인증으로 동작
  }
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function FlipCardWidget() {
  const [card, setCard] = useState<DrawnCard | null>(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [authChecked, setAuthChecked] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [isVerifyingCode, setIsVerifyingCode] = useState(false);

  const busyRef = useRef(false);

  const verifyCode = useCallback(async (rawCode: string): Promise<boolean> => {
    const trimmed = rawCode.trim();
    if (!trimmed) {
      setErrorMsg("구매자 인증 코드를 입력해 주세요.");
      return false;
    }

    setIsVerifyingCode(true);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/verify-qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });

      const data = (await response.json()) as {
        authenticated?: boolean;
        token?: string;
        error?: string;
      };

      if (!response.ok || !data.authenticated) {
        setErrorMsg(data.error || "인증 코드를 확인할 수 없습니다.");
        return false;
      }

      if (data.token) {
        saveStoredToken(data.token);
      }
      setNeedsAuth(false);
      setCodeInput("");
      return true;
    } catch {
      setErrorMsg("네트워크 연결을 확인한 뒤 다시 시도해 주세요.");
      return false;
    } finally {
      setIsVerifyingCode(false);
    }
  }, []);

  // 마운트 시 URL의 ?code= 파라미터 자동 인증 및 현재 인증 필요 여부 확인
  useEffect(() => {
    let active = true;

    async function initAuth() {
      const params = new URLSearchParams(window.location.search);
      const urlCode = params.get("code")?.trim();

      if (urlCode) {
        const ok = await verifyCode(urlCode);
        if (ok && active) {
          // 주소창에서 일회용 코드 노출을 깔끔하게 정리
          params.delete("code");
          const nextSearch = params.toString();
          const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
          window.history.replaceState({}, "", nextUrl);
        }
      }

      try {
        const storedToken = readStoredToken();
        const headers: HeadersInit = {};
        if (storedToken) {
          headers["X-Diary-Token"] = storedToken;
        }

        const res = await fetch("/api/verify-qr", {
          method: "GET",
          headers,
          cache: "no-store",
        });

        if (res.ok && active) {
          const status = (await res.json()) as QrAuthStatusResponse;
          setNeedsAuth(status.required && !status.authenticated);
        }
      } catch {
        // 상태 조회 실패 시 카드 뽑기 시점에 다시 판별
      } finally {
        if (active) setAuthChecked(true);
      }
    }

    void initAuth();

    return () => {
      active = false;
    };
  }, [verifyCode]);

  const drawSingleCard = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsDrawing(true);
    setErrorMsg(null);
    setCopied(false);

    const wasAlreadyFlipped = isFlipped;
    const previousId = card?.id ?? null;

    if (wasAlreadyFlipped) {
      setIsFlipped(false);
    }

    try {
      const storedToken = readStoredToken();
      const headers: HeadersInit = {
        "Content-Type": "application/json",
      };
      if (storedToken) {
        headers["X-Diary-Token"] = storedToken;
      }

      const fetchPromise = fetch("/api/draw-card", {
        method: "POST",
        headers,
        cache: "no-store",
        body: JSON.stringify(previousId ? { excludeId: previousId } : {}),
      });

      const [response] = await Promise.all([
        fetchPromise,
        wasAlreadyFlipped ? wait(380) : wait(120),
      ]);

      const payload = (await response.json()) as Partial<DrawCardResponse> & {
        error?: string;
        code?: string;
      };

      if (response.status === 401 && payload.code === "AUTH_REQUIRED") {
        setNeedsAuth(true);
        setErrorMsg("구매자 QR 인증을 완료하면 질문 카드를 뽑을 수 있습니다.");
        return;
      }

      if (!response.ok || !payload.card) {
        setErrorMsg(payload.error || "질문 카드를 불러오지 못했습니다.");
        if (wasAlreadyFlipped && card) {
          setIsFlipped(true);
        }
        return;
      }

      setCard(payload.card);
      // 다음 페인트 프레임에 뒤집기 시작해 3D 전환이 부드럽게 이어지도록 처리
      window.requestAnimationFrame(() => {
        setIsFlipped(true);
      });
    } catch {
      setErrorMsg("잠시 연결이 원활하지 않습니다. 다시 시도해 주세요.");
      if (wasAlreadyFlipped && card) {
        setIsFlipped(true);
      }
    } finally {
      setIsDrawing(false);
      busyRef.current = false;
    }
  }, [card, isFlipped]);

  const handleCardClick = () => {
    if (!isFlipped) {
      void drawSingleCard();
    } else {
      void drawSingleCard();
    }
  };

  const handleCopyQuestion = async () => {
    if (!card) return;
    const formatted = `[카드 ${String(card.cardNumber).padStart(2, "0")} · ${card.category}] ${card.prompt}`;
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setErrorMsg("복사가 제한된 환경입니다. 문장을 직접 선택해 복사해 주세요.");
    }
  };

  const handleAuthSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await verifyCode(codeInput);
  };

  if (authChecked && needsAuth) {
    return (
      <main className="embed-shell">
        <section className={styles.container} aria-label="구매자 인증">
          <div className={styles.authSheet}>
            <h1 className={styles.authTitle}>구매자 전용 독서 질문 카드</h1>
            <p className={styles.authDesc}>
              동봉된 QR 카드에 적힌 인증 코드를 입력하면
              <br />
              이 기기에서 질문 카드를 자유롭게 뽑을 수 있습니다.
            </p>
            <form className={styles.authForm} onSubmit={handleAuthSubmit}>
              <label htmlFor="widget-qr-code" className="sr-only">
                구매자 인증 코드
              </label>
              <input
                id="widget-qr-code"
                type="text"
                className={styles.authInput}
                placeholder="인증 코드를 입력하세요"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                autoComplete="off"
                disabled={isVerifyingCode}
              />
              <button
                type="submit"
                id="widget-qr-submit"
                className="btn-sage"
                disabled={isVerifyingCode}
              >
                {isVerifyingCode ? "확인하는 중..." : "인증하고 질문 열기"}
              </button>
            </form>
            {errorMsg && <p className={`${styles.feedback} ${styles.errorText}`}>{errorMsg}</p>}
          </div>
        </section>
      </main>
    );
  }

  const cardNumberText = card ? String(card.cardNumber).padStart(2, "0") : "--";

  return (
    <main className="embed-shell">
      <section className={styles.container} aria-label="무작위 독서 질문 카드">
        <h1 className="sr-only">오늘의 독서 질문 카드 뽑기</h1>

        <div className={styles.scene}>
          <button
            type="button"
            id="flip-card-trigger"
            className={`${styles.cardStage} ${isFlipped ? styles.cardStageFlipped : ""} ${
              isDrawing ? styles.cardStageBusy : ""
            }`}
            onClick={handleCardClick}
            disabled={isDrawing}
            aria-label={
              isFlipped ? "새로운 질문 카드 다시 뽑기" : "카드를 뒤집어 오늘의 질문 1장 뽑기"
            }
          >
            {/* 카드 뒷면 */}
            <div className={`${styles.cardFace} ${styles.cardBack}`} aria-hidden={isFlipped}>
              <div className={styles.backFrame}>
                <span className={styles.backKicker}>오늘의 독서 질문</span>

                <svg
                  className={styles.ornament}
                  viewBox="0 0 48 48"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M24 5L43 24L24 43L5 24L24 5Z"
                    stroke="currentColor"
                    strokeWidth="1"
                  />
                  <path
                    d="M24 13L35 24L24 35L13 24L24 13Z"
                    stroke="currentColor"
                    strokeWidth="1"
                    opacity="0.55"
                  />
                  <circle cx="24" cy="24" r="2.2" fill="currentColor" />
                </svg>

                <div className={styles.backCopy}>
                  <p className={styles.backTitle}>
                    책장을 덮기 전,
                    <br />한 장의 질문을 펼쳐보세요
                  </p>
                  <p className={styles.backHint}>
                    {isDrawing
                      ? "새로운 질문을 고르는 중입니다..."
                      : "카드를 누르면 질문 1장이 무작위로 열립니다"}
                  </p>
                </div>

                <span className={styles.backFooterLine} aria-hidden="true" />
              </div>
            </div>

            {/* 카드 앞면 */}
            <div className={`${styles.cardFace} ${styles.cardFront}`} aria-hidden={!isFlipped}>
              <div className={styles.frontInner}>
                <header className={styles.frontHeader}>
                  <span className={styles.cardIndex}>카드 {cardNumberText}</span>
                  <span className={styles.categoryLabel}>
                    <span className="highlighter-mark">{card?.category ?? "오늘의 질문"}</span>
                  </span>
                </header>

                <div className={styles.promptBody}>
                  <p className={styles.promptText} id="drawn-card-prompt">
                    {card?.prompt ?? ""}
                  </p>
                  {card?.subPrompt && (
                    <>
                      <span className={styles.shortRule} aria-hidden="true" />
                      <p className={styles.subPromptText}>{card.subPrompt}</p>
                    </>
                  )}
                </div>

                <footer className={styles.frontFooter}>
                  <span>노션 기록란에 책의 문장과 생각을 남겨보세요</span>
                </footer>
              </div>
            </div>
          </button>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            id="draw-card-btn"
            className="btn-sage"
            onClick={() => void drawSingleCard()}
            disabled={isDrawing}
          >
            {isDrawing
              ? "질문을 꺼내는 중..."
              : isFlipped
                ? "다시 뽑기"
                : "질문 카드 뽑기"}
          </button>

          {isFlipped && card && (
            <button
              type="button"
              id="copy-card-btn"
              className="btn-paper"
              onClick={() => void handleCopyQuestion()}
              disabled={isDrawing}
            >
              {copied ? "질문이 복사되었습니다" : "질문 복사"}
            </button>
          )}
        </div>

        <p
          className={`${styles.feedback} ${errorMsg ? styles.errorText : ""}`}
          role="status"
          aria-live="polite"
        >
          {errorMsg
            ? errorMsg
            : isFlipped
              ? "마음에 닿는 질문이 나올 때까지 천천히 다시 뽑아도 괜찮습니다."
              : "카드를 한 번 누르면 오늘의 질문 1장을 받아옵니다."}
        </p>
      </section>
    </main>
  );
}
