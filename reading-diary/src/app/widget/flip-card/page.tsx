import type { Metadata } from "next";
import FlipCardWidget from "@/components/FlipCardWidget";

export const metadata: Metadata = {
  title: "오늘의 독서 질문 카드 — 문장의 여백",
  description: "서버에서 무작위로 질문 1장만 받아 3D로 펼쳐보는 노션 임베드용 독서 질문 카드 위젯",
};

export default function FlipCardPage() {
  return <FlipCardWidget />;
}
