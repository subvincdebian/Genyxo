"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import { Spinner } from "@/shared/ui/Spinner";

/** The server checks the token and role; cached localStorage role is never authority. */
export function AdminBoundary({ children }: { children: ReactNode }) {
  const {lang} = useLanguage();
  const labels = {
    en:["Access denied", "Unable to verify access. Please try again.", "Return to Genyxo"],
    uk:["Доступ заборонено", "Не вдалося перевірити доступ. Спробуйте ще раз.", "Повернутися до Genyxo"],
    de:["Zugriff verweigert", "Zugriff konnte nicht geprüft werden. Versuche es erneut.", "Zurück zu Genyxo"],
    es:["Acceso denegado", "No se pudo verificar el acceso. Inténtalo de nuevo.", "Volver a Genyxo"],
    fr:["Accès refusé", "Impossible de vérifier l’accès. Réessayez.", "Retour à Genyxo"],
  };
  const copy = labels[lang as keyof typeof labels] ?? labels.en;
  const [status, setStatus] = useState<
    "loading" | "allowed" | "denied" | "error"
  >("loading");
  useEffect(() => {
    let active = true;
    const token = localStorage.getItem("authToken");
    if (!token) {
      // Browser storage is an external system read after hydration.
      queueMicrotask(() => {
        if (active) setStatus("denied");
      });
      return () => {
        active = false;
      };
    }
    const abort = new AbortController();
    fetch("/api/are-you-sure-you-want-to-admin/users?page=1&limit=1", {
      headers: { Authorization: `Bearer ${token}` },
      signal: abort.signal,
      cache: "no-store",
    })
      .then((response) => {
        if (response.ok) setStatus("allowed");
        else if (response.status === 401 || response.status === 403)
          setStatus("denied");
        else setStatus("error");
      })
      .catch(() => {
        if (!abort.signal.aborted) setStatus("error");
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, []);
  if (status === "allowed") return children;
  return (
    <main className="gx:flex gx:min-h-screen gx:items-center gx:justify-center gx:bg-(--gx-bg) gx:text-(--gx-text) gx:text-center gx:p-6">
      {status === "loading" ? (
        <p role="status" className="gx:inline-flex gx:items-center gx:gap-2.5">
          <Spinner size="md" />
          Loading…
        </p>
      ) : (
        <div role="alert">
          <h1 className="gx:text-2xl gx:font-semibold">{copy[status === "denied" ? 0 : 1]}</h1>
          <a className="gx:inline-flex gx:items-center gx:mt-4 gx:rounded-full gx:min-h-11 gx:px-5 gx:bg-(--gx-text) gx:text-(--gx-bg) gx:no-underline" href="/">{copy[2]}</a>
        </div>
      )}
    </main>
  );
}
