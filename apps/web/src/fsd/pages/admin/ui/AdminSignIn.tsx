"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Button, StaffError, staffApi, useWords } from "@/features/admin";
import { portalStyles as styles } from "@/widgets/admin";
import { Spinner } from "@/shared/ui/Spinner";

interface Entered {
  access_token?: string;
  user?: { name?: string; email?: string };
}

function remember({ access_token, user }: Entered) {
  if (!access_token) return;
  localStorage.setItem("authToken", access_token);
  localStorage.setItem("userName", user?.name ?? "");
  localStorage.setItem("userEmail", user?.email ?? "");
}

function forget() {
  for (const key of ["authToken", "userName", "userEmail"])
    localStorage.removeItem(key);
  return fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
}

async function enterPortal(entered: Entered) {
  try {
    await staffApi("session");
  } catch (error) {
    await forget();
    throw error;
  }
  remember(entered);
  window.location.replace("/overview");
}

async function logIn(body: Record<string, string>) {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer: unknown = await response.json().catch(() => null);
  if (response.ok) return answer as Entered;
  const message =
    answer && typeof answer === "object" && "message" in answer
      ? String(answer.message)
      : "";
  throw new StaffError(response.status, message);
}

export function AdminSignIn() {
  const w = useWords();
  const [arriving, setArriving] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [askCode, setAskCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const arrival = new URLSearchParams(window.location.hash.slice(1)).get(
      "code",
    );
    let current = true;
    void Promise.resolve().then(async () => {
      if (!current) return;
      if (!arrival) {
        setArriving(false);
        return;
      }
      window.history.replaceState(null, "", window.location.pathname);
      try {
        await enterPortal(
          await staffApi<Entered>("arrive", {
            method: "POST",
            body: { code: arrival },
          }),
        );
      } catch {
        setError("arrival_failed");
        setArriving(false);
      }
    });
    return () => {
      current = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await enterPortal(
        await logIn({
          email: email.trim().toLowerCase(),
          password,
          ...(askCode ? { code: code.trim() } : {}),
        }),
      );
      return;
    } catch (cause) {
      const status = cause instanceof StaffError ? cause.status : 0;
      const message = cause instanceof StaffError ? cause.message : "";
      if (status === 401 && /code/i.test(message)) {
        setError(askCode ? "error_email_code" : "");
        setAskCode(true);
      } else if (status === 429) setError("error_attempts");
      else if ([400, 401, 403, 404].includes(status))
        setError("error_sign_in");
      else setError("error_general");
    }
    setBusy(false);
  }

  return (
    <div className={styles.portal} data-single="">
      <main className={styles.content}>
        <section className={styles.gate}>
          <h1>{w("sign_in_title")}</h1>
          {arriving ? (
            <p role="status">
              <Spinner size="sm" /> {w("arriving")}
            </p>
          ) : (
            <form
              className={styles.form}
              method="post"
              onSubmit={(event) => void submit(event)}
            >
              <label>
                {w("email")}
                <input
                  className={styles.input}
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  autoFocus
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <label>
                {w("password")}
                <input
                  className={styles.input}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {askCode && (
                <label>
                  {w("email_code")}
                  <input
                    className={styles.input}
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    autoFocus
                    maxLength={12}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </label>
              )}
              {error && <p role="alert">{w(error)}</p>}
              <div className={styles.actions}>
                <Button type="submit" tone="main" busy={busy}>
                  {w("sign_in")}
                </Button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
