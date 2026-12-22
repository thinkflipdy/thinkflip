"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./ClockTimerWidget.module.css";

const STORAGE_KEY = "reading-diary:clock-timer:v1";
const GOAL_PRESETS = [15, 30, 45, 60] as const;

interface PersistedTimerState {
  kstDateKey: string;
  dailyGoalMinutes: number;
  dailyAccumulatedSeconds: number;
  sessionSeconds: number;
  isRunning: boolean;
  lastTickMs: number | null;
}

interface KstDisplay {
  dateKey: string;
  dateLabel: string;
  period: string;
  timeText: string;
}

function getKstDisplay(date: Date): KstDisplay {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).formatToParts(date);

  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  const year = pick("year");
  const month = pick("month");
  const day = pick("day");
  const weekday = pick("weekday");
  const period = pick("dayPeriod");
  const hour = pick("hour");
  const minute = pick("minute");
  const second = pick("second");

  return {
    dateKey: `${year}-${month}-${day}`,
    dateLabel: `${year}년 ${Number(month)}월 ${Number(day)}일 ${weekday}`,
    period,
    timeText: `${hour}:${minute}:${second}`,
  };
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((v) => String(v).padStart(2, "0")).join(":");
}

function clampGoalMinutes(value: number): number {
  if (!Number.isFinite(value)) return 30;
  return Math.min(360, Math.max(5, Math.round(value)));
}

export default function ClockTimerWidget() {
  const [mounted, setMounted] = useState(false);
  const [kst, setKst] = useState<KstDisplay | null>(null);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(30);
  const [customGoalText, setCustomGoalText] = useState<string>("30");
  const [dailyAccumulatedSeconds, setDailyAccumulatedSeconds] = useState<number>(0);
  const [sessionSeconds, setSessionSeconds] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);

  const kstDateKeyRef = useRef<string>("");
  const lastTickMsRef = useRef<number | null>(null);

  const persistState = useCallback(
    (next: {
      kstDateKey: string;
      dailyGoalMinutes: number;
      dailyAccumulatedSeconds: number;
      sessionSeconds: number;
      isRunning: boolean;
      lastTickMs: number | null;
    }) => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // 일부 제한된 임베드 환경에서 localStorage 쓰기 실패 시 조용히 무시
      }
    },
    []
  );

  // 초기 마운트 시 KST 시계 및 브라우저 저장 상태 복원
  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      const now = new Date();
      const initialKst = getKstDisplay(now);
      kstDateKeyRef.current = initialKst.dateKey;
      setKst(initialKst);

      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<PersistedTimerState>;
          const restoredGoal = clampGoalMinutes(Number(saved.dailyGoalMinutes ?? 30));
          setDailyGoalMinutes(restoredGoal);
          setCustomGoalText(String(restoredGoal));

          const isSameDay = saved.kstDateKey === initialKst.dateKey;
          let restoredDaily = isSameDay
            ? Math.max(0, Number(saved.dailyAccumulatedSeconds ?? 0))
            : 0;
          let restoredSession = isSameDay ? Math.max(0, Number(saved.sessionSeconds ?? 0)) : 0;
          const wasRunning = Boolean(saved.isRunning) && isSameDay;

          if (wasRunning && typeof saved.lastTickMs === "number") {
            const deltaSeconds = Math.max(0, Math.floor((Date.now() - saved.lastTickMs) / 1000));
            // 비정상적인 장시간 방치(12시간 초과)는 자동 보정에서 제외
            const safeDelta = Math.min(deltaSeconds, 60 * 60 * 12);
            restoredDaily += safeDelta;
            restoredSession += safeDelta;
            lastTickMsRef.current = Date.now();
            setIsRunning(true);
          }

          setDailyAccumulatedSeconds(restoredDaily);
          setSessionSeconds(restoredSession);
        }
      } catch {
        // 저장된 값이 손상된 경우 기본값으로 시작
      }

      setMounted(true);
    });

    return () => window.cancelAnimationFrame(frameId);
  }, []);

  // 실시간 KST 시계 + 타이머 1초 간격 갱신
  useEffect(() => {
    if (!mounted) return;

    const intervalId = window.setInterval(() => {
      const now = new Date();
      const nextKst = getKstDisplay(now);
      setKst(nextKst);

      // KST 자정이 지나면 일일 누적 시간 자동 초기화
      if (kstDateKeyRef.current && kstDateKeyRef.current !== nextKst.dateKey) {
        kstDateKeyRef.current = nextKst.dateKey;
        setDailyAccumulatedSeconds(0);
        setSessionSeconds(0);
        setIsRunning(false);
        lastTickMsRef.current = null;
        return;
      }

      if (isRunning) {
        const nowMs = Date.now();
        const prevMs = lastTickMsRef.current ?? nowMs;
        const elapsedSec = Math.floor((nowMs - prevMs) / 1000);
        if (elapsedSec >= 1) {
          lastTickMsRef.current = prevMs + elapsedSec * 1000;
          setSessionSeconds((prev) => prev + elapsedSec);
          setDailyAccumulatedSeconds((prev) => prev + elapsedSec);
        }
      }
    }, 250);

    return () => window.clearInterval(intervalId);
  }, [mounted, isRunning]);

  // 상태 변경 시 브라우저 저장소 동기화
  useEffect(() => {
    if (!mounted || !kstDateKeyRef.current) return;
    persistState({
      kstDateKey: kstDateKeyRef.current,
      dailyGoalMinutes,
      dailyAccumulatedSeconds,
      sessionSeconds,
      isRunning,
      lastTickMs: isRunning ? (lastTickMsRef.current ?? Date.now()) : null,
    });
  }, [
    mounted,
    dailyGoalMinutes,
    dailyAccumulatedSeconds,
    sessionSeconds,
    isRunning,
    persistState,
  ]);

  const handleToggleRun = () => {
    if (isRunning) {
      setIsRunning(false);
      lastTickMsRef.current = null;
    } else {
      lastTickMsRef.current = Date.now();
      setIsRunning(true);
    }
  };

  const handleResetSession = () => {
    setIsRunning(false);
    lastTickMsRef.current = null;
    setSessionSeconds(0);
  };

  const handleResetDaily = () => {
    setIsRunning(false);
    lastTickMsRef.current = null;
    setSessionSeconds(0);
    setDailyAccumulatedSeconds(0);
  };

  const handleSelectPreset = (minutes: number) => {
    const safe = clampGoalMinutes(minutes);
    setDailyGoalMinutes(safe);
    setCustomGoalText(String(safe));
  };

  const handleCustomGoalChange = (rawValue: string) => {
    const digitsOnly = rawValue.replace(/[^0-9]/g, "").slice(0, 3);
    setCustomGoalText(digitsOnly);
    const parsed = Number(digitsOnly);
    if (digitsOnly && Number.isFinite(parsed) && parsed >= 5 && parsed <= 360) {
      setDailyGoalMinutes(parsed);
    }
  };

  const handleCustomGoalBlur = () => {
    const safe = clampGoalMinutes(Number(customGoalText || dailyGoalMinutes));
    setDailyGoalMinutes(safe);
    setCustomGoalText(String(safe));
  };

  const goalSeconds = dailyGoalMinutes * 60;
  const rawProgress = goalSeconds > 0 ? dailyAccumulatedSeconds / goalSeconds : 0;
  const clampedProgress = Math.min(1, Math.max(0, rawProgress));
  const percent = Math.round(clampedProgress * 100);
  const completedMinutes = Math.floor(dailyAccumulatedSeconds / 60);
  const goalReached = dailyAccumulatedSeconds >= goalSeconds;

  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedProgress);

  return (
    <main className="embed-shell">
      <section className={styles.sheet} aria-label="실시간 시계와 독서 타이머">
        <header className={styles.clockHeader}>
          <div className={styles.clockMeta}>
            <span className={styles.dateText}>
              {kst ? kst.dateLabel : "오늘의 날짜를 불러오는 중"}
            </span>
            <span className={styles.zoneBadge}>한국 표준시</span>
          </div>

          <div className={styles.clockRow} aria-live="off">
            <span className={styles.periodLabel}>{kst ? kst.period : "--"}</span>
            <h1 className={styles.clockDigits}>{kst ? kst.timeText : "--:--:--"}</h1>
          </div>
        </header>

        <div className={styles.divider} role="separator" />

        <div className={styles.timerGrid}>
          <div
            className={styles.gaugeWrap}
            role="progressbar"
            aria-label="오늘의 독서 목표 진행률"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <svg className={styles.gaugeSvg} viewBox="0 0 164 164" aria-hidden="true">
              <circle className={styles.gaugeGuide} cx="82" cy="82" r="76" />
              <circle className={styles.gaugeTrack} cx="82" cy="82" r={radius} />
              <circle
                className={styles.gaugeProgress}
                cx="82"
                cy="82"
                r={radius}
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>

            <div className={styles.gaugeCenter}>
              <span className={styles.gaugePercent}>{percent}%</span>
              <span className={styles.gaugeSub}>
                {completedMinutes}분 / {dailyGoalMinutes}분
              </span>
            </div>
          </div>

          <div className={styles.timerPanel}>
            <div className={styles.timerHeading}>
              <span
                className={`${styles.statusDot} ${isRunning ? styles.statusDotRunning : ""}`}
                aria-hidden="true"
              />
              <span>{isRunning ? "독서 시간 기록 중" : "독서 타이머"}</span>
            </div>

            <div className={styles.timerDigits} id="reading-timer-display">
              {formatDuration(sessionSeconds)}
            </div>

            <p className={styles.goalNote}>
              {goalReached ? (
                <span className="highlighter-mark">오늘의 목표 시간을 편안히 채웠습니다.</span>
              ) : dailyAccumulatedSeconds > 0 ? (
                `오늘 ${completedMinutes}분째 책과 머무르고 있습니다.`
              ) : (
                "속도에 쫓기지 말고, 오늘의 페이지를 펼쳐보세요."
              )}
            </p>

            <div className={styles.controls}>
              <button
                type="button"
                id="timer-toggle-btn"
                className="btn-sage"
                onClick={handleToggleRun}
              >
                {isRunning ? "일시정지" : sessionSeconds > 0 ? "이어서 읽기" : "시작"}
              </button>
              <button
                type="button"
                id="timer-reset-btn"
                className="btn-paper"
                onClick={handleResetSession}
                disabled={sessionSeconds === 0 && !isRunning}
              >
                초기화
              </button>
            </div>
          </div>
        </div>

        <div className={styles.divider} role="separator" />

        <footer className={styles.goalSection}>
          <div className={styles.goalTopRow}>
            <span className={styles.goalLabel}>하루 독서 목표</span>
            <button
              type="button"
              id="daily-reset-btn"
              className="btn-text-quiet"
              onClick={handleResetDaily}
              disabled={dailyAccumulatedSeconds === 0 && sessionSeconds === 0}
            >
              오늘 누적 비우기
            </button>
          </div>

          <div className={styles.goalControlsRow}>
            <div className={styles.presetGroup} role="group" aria-label="하루 목표 시간 선택">
              {GOAL_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className={`${styles.presetButton} ${
                    dailyGoalMinutes === minutes ? styles.presetButtonActive : ""
                  }`}
                  onClick={() => handleSelectPreset(minutes)}
                >
                  {minutes}분
                </button>
              ))}
            </div>

            <label className={styles.customGoalWrap} htmlFor="custom-goal-minutes">
              <span>직접 입력</span>
              <input
                id="custom-goal-minutes"
                type="text"
                inputMode="numeric"
                className={styles.customGoalInput}
                value={customGoalText}
                onChange={(event) => handleCustomGoalChange(event.target.value)}
                onBlur={handleCustomGoalBlur}
                aria-label="일일 독서 목표 분 단위 입력"
              />
              <span>분</span>
            </label>
          </div>
        </footer>
      </section>
    </main>
  );
}
