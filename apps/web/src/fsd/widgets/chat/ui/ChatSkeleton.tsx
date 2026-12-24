"use client";
import { useLanguage } from "@/shared/i18n";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import styles from "./chat-state.module.css";

const ASKS = [230, 310, 180];
const ANSWERS = [["94%", "88%", "97%", "61%"], ["90%", "96%", "42%"], ["86%", "93%", "78%", "95%", "35%"]];

export function ChatSkeleton() {
  const { t } = useLanguage();
  return <div className={styles.transcript}><SkeletonShell label={t("chat.loading_earlier", "Loading messages…")}>{bones(3, (index) => <div className={styles.turn} key={index}><span className={styles.ask}><Bone width={ASKS[index]} height={46} radius="20px 20px 6px 20px" /></span><span className={styles.answer}>{ANSWERS[index].map((width, line) => <Bone key={line} width={width} height={13} />)}</span></div>)}</SkeletonShell></div>;
}
