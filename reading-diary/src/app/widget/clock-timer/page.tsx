import type { Metadata } from "next";
import ClockTimerWidget from "@/components/ClockTimerWidget";

export const metadata: Metadata = {
  title: "독서 시계와 타이머 — 문장의 여백",
  description: "실시간 한국 표준시, 독서 타이머, 일일 목표 시간 대비 원형 진행률 위젯",
};

export default function ClockTimerPage() {
  return <ClockTimerWidget />;
}
