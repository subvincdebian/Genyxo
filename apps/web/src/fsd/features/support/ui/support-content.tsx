"use client";

import { usePlatformStore } from "@/shared/model/platform-store";
import { useHydrated } from "@/shared/lib/use-hydrated";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "@/shared/i18n";
import { useAccount, useSupportUpdates } from "../model/use-support";
import { ConversationView } from "./conversation-view";
import { NewTicketForm } from "./new-ticket";
import { TicketList } from "./ticket-list";
import styles from "./support-content.module.css";

function Guest() {
  const { t } = useLanguage();
  const search = useSearchParams().toString();
  const back = search ? `/support?${search}` : "/support";
  return (
    <section className={styles.card} aria-labelledby="supportGuestTitle">
      <h2 id="supportGuestTitle" className={styles.sectionTitle}>
        {t("support.guest_title", "Sign in to write to us")}
      </h2>
      <p className={styles.message}>
        {t(
          "support.guest_text",
          "Requests and answers are kept in your account. After signing in you return to this page.",
        )}
      </p>
      <Link
        className={`${styles.submit} ${styles.signIn}`}
        href={`/sign-in?next=${encodeURIComponent(back)}`}
      >
        {t("support.guest_sign_in", "Sign in")}
      </Link>
    </section>
  );
}

function Requests({ account }: { account: string }) {
  const router = useRouter();
  const refresh = useSupportUpdates();
  const value = useSearchParams().get("ticket") ?? "";
  const ticket = /^\d{1,9}$/.test(value) ? Number(value) : null;
  if (ticket !== null)
    return (
      <ConversationView
        key={ticket}
        account={account}
        id={ticket}
        onBack={() => router.push("/support")}
      />
    );
  return (
    <>
      <NewTicketForm onCreated={() => void refresh()} />
      <TicketList
        account={account}
        onOpen={(id) => router.push(`/support?ticket=${id}`)}
      />
    </>
  );
}

export function SupportContent() {
  const hydrated = useHydrated();
  const setFaqOpen = usePlatformStore((s) => s.setFaqOpen);
  const { t } = useLanguage();
  const account = useAccount();
  return (
    <main className={styles.content}>
      <header className={styles.intro}>
        <p className={styles.eyebrow}>{t("menu.help", "Help Center")}</p>
        <h1 className={styles.title}>
          {t("support.title", "Support Requests")}
        </h1>
        <p className={styles.lead}>
          {t(
            "support.subtitle",
            "Tell us what went wrong or what you need. Our team replies here, usually within a day.",
          )}
        </p>
        <button type="button" id="openFaqBtn" disabled={!hydrated} aria-haspopup="dialog" onClick={() => setFaqOpen(true)} className={styles.faqButton}>
          <i className="fas fa-circle-question" aria-hidden="true" />
          <span>{t("faq.title", "Help & FAQ")}</span>
        </button>
      </header>
      {account === "" && <Guest />}
      {account && <Requests key={account} account={account} />}
    </main>
  );
}
