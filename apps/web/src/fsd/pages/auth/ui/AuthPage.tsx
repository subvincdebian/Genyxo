"use client";
import { Folds } from "@/shared/ui/Folds";
import { SafeImage } from "@/shared/ui/SafeImage";
import { Spinner, TopProgressBar } from "@/shared/ui/Spinner";
import { isDesktopSignInReturn, safeAuthNext } from "../lib/sign-in-return";

import { FormEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

const subscribeNever = () => () => {};
import { useSearchParams } from "next/navigation";

type Mode = "login" | "signup" | "forgot" | "reset" | "verify" | "check-email";
type Field = "name" | "email" | "password" | "confirmPassword";
type FieldErrors = Partial<Record<Field, string>>;

function validateEmail(value: string): string {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email address.";
  return "";
}

function validatePassword(value: string, mode: Mode): string {
  if (!value) return "Enter your password.";
  if (mode === "login" || mode === "verify") return "";
  if (value.length < 8) return "Use at least 8 characters.";
  if (new TextEncoder().encode(value).length > 72) return "Use 72 characters or fewer.";
  return "";
}

async function postAuth(path: string, body: Record<string, string>) {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : Array.isArray(data.message) ? data.message.filter((item: unknown) => typeof item === "string").join(" ") : "Request failed";
    throw new Error(response.status === 502 ? "service-unavailable" : message);
  }
  return data;
}

function EyeIcon({ visible }: { visible: boolean }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {visible ? <><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="3" /></> : <><path d="M3 3l18 18" /><path d="M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a14.4 14.4 0 0 1-3 3.5M6.6 6.6A14.7 14.7 0 0 0 2.5 12s3.5 6 9.5 6c1.1 0 2.1-.2 3-.5" /><path d="M10 10a3 3 0 0 0 4 4" /></>}
  </svg>;
}

export function AuthPage() {
  const search = useSearchParams();
  const initial = search.get("mode");
  const [mode, setMode] = useState<Mode>(initial === "signup" || initial === "forgot" || initial === "reset" || initial === "verify" ? initial : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const exchangeCode = search.get("code") || "";
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(Boolean(exchangeCode));
  const [error, setError] = useState(search.get("oauth_error") ? "Could not sign in with Google. Please try again." : "");
  const [notice, setNotice] = useState("");
  const [askCode, setAskCode] = useState(false);
  const [code, setCode] = useState("");
  const [checkKind, setCheckKind] = useState<"verify" | "reset">("verify");
  // Until React takes over, a native submit would put the password in the URL.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const next = useMemo(() => safeAuthNext(search.get("next")), [search]);
  const resetToken = search.get("token") || "";
  const exchangedCodeRef = useRef<string>("");

  useEffect(() => {
    if (!exchangeCode || exchangedCodeRef.current === exchangeCode) return;
    exchangedCodeRef.current = exchangeCode;
    let redirecting = false;
    const cleaned = new URL(window.location.href);
    cleaned.searchParams.delete("code");
    window.history.replaceState({}, "", cleaned.pathname + cleaned.search);
    void postAuth("exchange", { code: exchangeCode })
      .then((data) => {
        if (!data.access_token || !data.user) {
          throw new Error("Invalid exchange response");
        }
        localStorage.setItem("authToken", data.access_token);
        localStorage.setItem("userName", data.user.name || "");
        localStorage.setItem("userEmail", data.user.email || "");
        localStorage.setItem("userRole", data.user.role || "user");
        const returnTo = sessionStorage.getItem("authReturnTo");
        sessionStorage.removeItem("authReturnTo");
        redirecting = true;
        window.location.replace(returnTo ? safeAuthNext(returnTo) : next);
      })
      .catch(() => {
        setError("Could not complete sign-in. Please try again.");
      })
      .finally(() => {
        if (!redirecting) setOauthBusy(false);
      });
  }, [exchangeCode, next]);

  const validateField = (field: Field, value: string): string => {
    if (field === "name") {
      const trimmed = value.trim();
      if (!trimmed) return "Enter your name.";
      if (trimmed.length > 50) return "Use 50 characters or fewer.";
      return "";
    }
    if (field === "email") return validateEmail(value);
    if (field === "password") return validatePassword(value, mode);
    if (!value) return "Confirm your password.";
    return value === password ? "" : "Passwords do not match.";
  };

  const updateField = (field: Field, value: string, setter: (value: string) => void) => {
    setter(value);
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: validateField(field, value) }));
    if (field === "password" && confirmPassword && (mode === "signup" || mode === "reset")) {
      setFieldErrors((current) => ({ ...current, confirmPassword: confirmPassword === value ? "" : "Passwords do not match." }));
    }
    if (error) setError("");
  };

  const blurField = (field: Field, value: string) => {
    setFieldErrors((current) => ({ ...current, [field]: validateField(field, value) }));
  };

  const changeMode = (value: Mode) => {
    setMode(value);
    setError("");
    setNotice("");
    setFieldErrors({});
    setAskCode(false);
    setCode("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirm(false);
  };

  const startOAuth = async () => {
    if (busy || oauthBusy) return;
    setOauthBusy(true);
    setError("");
    let redirecting = false;
    try {
      const response = await fetch("/api/auth/providers", { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      const providers = await response.json();
      if (providers.google !== true) {
        setError("Google sign-in is not connected yet. Use email for now.");
        return;
      }
      sessionStorage.setItem("authReturnTo", next);
      redirecting = true;
      window.location.assign(new URL("/auth/google", window.location.origin).toString());
    } catch {
      setError("Sign-in is temporarily unavailable. Please try again shortly.");
    } finally {
      if (!redirecting) setOauthBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checks: FieldErrors = {};
    if (mode === "signup") checks.name = validateField("name", name);
    if (mode !== "reset" && mode !== "verify") checks.email = validateEmail(email);
    if (mode !== "forgot") checks.password = validatePassword(password, mode);
    if (mode === "signup" || mode === "reset") checks.confirmPassword = validateField("confirmPassword", confirmPassword);
    setFieldErrors(checks);
    if (Object.values(checks).some(Boolean)) return;

    setBusy(true);
    setError("");
    setNotice("");
    let redirecting = false;
    try {
      if (mode === "login" || mode === "verify") {
        const data = mode === "verify"
          ? await postAuth("verify", { token: resetToken, password })
          : await postAuth("login", { email: email.trim().toLowerCase(), password, ...(askCode ? { code: code.trim() } : {}) });
        if (!data.access_token || !data.user) throw new Error("Something went wrong. Try again.");
        localStorage.setItem("authToken", data.access_token);
        localStorage.setItem("userName", data.user.name || "");
        localStorage.setItem("userEmail", data.user.email || email);
        localStorage.setItem("userRole", data.user.role || "user");
        redirecting = true;
        if (isDesktopSignInReturn(next)) window.location.replace(next);
        else window.location.assign(next);
        return;
      }
      if (mode === "signup") {
        const referralCode = localStorage.getItem("pending_referral_code") || "";
        await postAuth("register", { name: name.trim(), email: email.trim().toLowerCase(), password, ...(referralCode ? { referralCode } : {}) });
        setCheckKind("verify");
        changeMode("check-email");
      } else if (mode === "forgot") {
        await postAuth("forgot-password", { email: email.trim().toLowerCase() });
        setCheckKind("reset");
        changeMode("check-email");
      } else if (mode === "reset") {
        await postAuth("reset-password", { token: resetToken, password });
        changeMode("login");
        setNotice("Password changed. Sign in with your new password.");
        window.history.replaceState({}, "", `/sign-in?next=${encodeURIComponent(next)}`);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (mode === "signup" && /verification email could not be sent/i.test(message)) {
        setCheckKind("verify");
        changeMode("check-email");
        setError("Your account was created, but we couldn't send the verification email. Try sending it again below.");
      } else if (message === "service-unavailable") setError("Sign-in is temporarily unavailable. Please try again shortly.");
      else if (mode === "login" && /verify your email/i.test(message)) {
        setCheckKind("verify");
        changeMode("check-email");
      } else if (mode === "login" && /code we sent/i.test(message)) {
        setAskCode(true);
        setNotice("We sent a 6-digit code to your email. Enter it to finish signing in.");
      } else if (mode === "login" && /code/i.test(message)) setError("This code is wrong or has expired. Check the latest email.");
      else if (/too many/i.test(message)) setError("Too many attempts. Wait 15 minutes, or reset your password.");
      else if (mode === "verify") setError(/token/i.test(message) ? "This link has expired. Sign in to get a new one." : "This is not the password of the new account. Try again, or reset it.");
      else if (mode === "reset" && /expired|invalid (or )?reset link|invalid token/i.test(message)) setError("This link has expired. Request a new one.");
      else if (mode === "login") setError("Email or password is incorrect.");
      else if (/email/i.test(message) && /invalid|format|too long|must be an email/i.test(message)) setFieldErrors({ email: "Enter a valid email address." });
      else if (/name/i.test(message) && /required|empty|characters|too long/i.test(message)) setFieldErrors({ name: "Enter a name with 50 characters or fewer." });
      else if (/password/i.test(message) && /characters|length|empty/i.test(message)) setFieldErrors({ password: "Use a password with 8–72 characters." });
      else setError("Something went wrong. Please try again.");
    } finally {
      if (!redirecting) setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError("");
    try {
      await postAuth(checkKind === "reset" ? "forgot-password" : "resend-verification", { email });
      setNotice("If this address needs an email, a new link is on its way.");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "signup" ? "Create your workspace" : mode === "forgot" ? "Reset your password" : mode === "reset" ? "Choose a new password" : mode === "verify" ? "Confirm your email" : mode === "check-email" ? "Check your inbox" : "Welcome back";
  const intro = mode === "signup" ? "Create an account to keep your work in one place." : mode === "forgot" ? "We'll email you a secure link to reset your password." : mode === "reset" ? "Enter and confirm your new password." : mode === "verify" ? "Enter the password you chose when you created the account." : mode === "check-email" ? "Check your email for a link to continue. If it hasn't arrived, you can resend it." : "Sign in to continue where you left off.";
  const fieldError = (field: Field) => fieldErrors[field] ? <p id={`gx-auth-${field}-error`} className="gx-auth-field-error">{fieldErrors[field]}</p> : null;
  const submitBusyLabel = mode === "signup" ? "Creating account…" : mode === "forgot" ? "Sending reset link…" : mode === "reset" ? "Saving password…" : "Signing in…";
  const submitIdleLabel = mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : mode === "reset" ? "Save password" : mode === "verify" ? "Confirm and continue" : "Sign in";
  const pending = busy || oauthBusy;

  return <main className={`gx-auth-page gx-auth-page--${mode}`}>
    <Folds className="gx-auth-folds" />
    <TopProgressBar active={pending} />
    <header className="gx-auth-top">
      <a href="/" className="gx-auth-brand"><SafeImage src="/images/logo.svg" width="34" height="34" alt="" /><span>Genyxo</span></a>
    </header>
    <div className="gx-auth-layout">
      <section className="gx-auth-panel" aria-labelledby="gx-auth-title">
        <div className="gx-auth-card">
          <h1 id="gx-auth-title">{title}</h1>
          <p className="gx-auth-intro">{intro}</p>
          {(mode === "login" || mode === "signup") && <><div className="gx-auth-providers">
            <button type="button" disabled={pending || !hydrated} aria-busy={oauthBusy} onClick={() => void startOAuth()}>{oauthBusy ? <><Spinner size="sm" />Connecting to Google…</> : <><svg className="gx-auth-google" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.22c0-.68-.06-1.36-.18-2.02H12v3.82h5.24a4.49 4.49 0 0 1-1.94 2.95v2.46h3.14c1.84-1.7 2.91-4.2 2.91-7.21Z"/><path fill="#34A853" d="M12 21.72c2.62 0 4.83-.87 6.44-2.29l-3.14-2.46c-.87.58-1.98.93-3.3.93a5.95 5.95 0 0 1-5.6-4.12H3.17v2.54A9.73 9.73 0 0 0 12 21.72Z"/><path fill="#FBBC05" d="M6.4 13.78a5.83 5.83 0 0 1 0-3.56V7.68H3.17a9.72 9.72 0 0 0 0 8.64l3.23-2.54Z"/><path fill="#EA4335" d="M12 6.1c1.39 0 2.63.48 3.61 1.41l2.71-2.71A9.22 9.22 0 0 0 12 2.28a9.73 9.73 0 0 0-8.83 5.4l3.23 2.54A5.95 5.95 0 0 1 12 6.1Z"/></svg>Continue with Google</>}</button>
          </div><div className="gx-auth-divider"><span>or use email</span></div></>}
          {error && <p className="gx-auth-error" role="alert">{error}</p>}
          {notice && <p className="gx-auth-notice" role="status">{notice}</p>}
          {mode !== "check-email" ? <form method="post" onSubmit={submit} aria-busy={busy} noValidate>
            {mode === "signup" && <div className="gx-auth-field"><label htmlFor="gx-auth-name">Your name <span className="gx-required" aria-hidden="true">*</span></label><input id="gx-auth-name" name="name" type="text" required aria-required="true" autoComplete="name" maxLength={51} disabled={pending} value={name} onChange={(event) => updateField("name", event.target.value, setName)} onBlur={() => blurField("name", name)} aria-invalid={!!fieldErrors.name} aria-describedby={fieldErrors.name ? "gx-auth-name-error" : undefined} placeholder="Your name" />{fieldError("name")}</div>}
            {mode !== "reset" && mode !== "verify" && <div className="gx-auth-field"><label htmlFor="gx-auth-email">Email address <span className="gx-required" aria-hidden="true">*</span></label><input id="gx-auth-email" name="email" type="email" required aria-required="true" autoComplete="email" inputMode="email" maxLength={255} disabled={pending} value={email} onChange={(event) => updateField("email", event.target.value, setEmail)} onBlur={() => blurField("email", email)} aria-invalid={!!fieldErrors.email} aria-describedby={fieldErrors.email ? "gx-auth-email-error" : undefined} placeholder="you@example.com" />{fieldError("email")}</div>}
            {mode !== "forgot" && <div className="gx-auth-field"><label htmlFor="gx-auth-password">{mode === "reset" ? "New password" : "Password"} <span className="gx-required" aria-hidden="true">*</span></label><div className="gx-auth-password"><input id="gx-auth-password" name="password" type={showPassword ? "text" : "password"} required aria-required="true" autoComplete={mode === "login" || mode === "verify" ? "current-password" : "new-password"} maxLength={mode === "login" || mode === "verify" ? 1024 : 129} disabled={pending} value={password} onChange={(event) => updateField("password", event.target.value, setPassword)} onBlur={() => blurField("password", password)} aria-invalid={!!fieldErrors.password} aria-describedby={fieldErrors.password ? "gx-auth-password-error" : undefined} placeholder={mode === "login" || mode === "verify" ? "Enter your password" : "At least 8 characters"} /><button type="button" disabled={pending} onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}><EyeIcon visible={showPassword} /></button></div>{fieldError("password")}{(mode === "login" || mode === "verify") && <button className="gx-auth-forgot" type="button" disabled={pending} onClick={() => changeMode("forgot")}>Forgot password?</button>}</div>}
            {(mode === "signup" || mode === "reset") && <div className="gx-auth-field"><label htmlFor="gx-auth-confirm">Confirm your password <span className="gx-required" aria-hidden="true">*</span></label><div className="gx-auth-password"><input id="gx-auth-confirm" name="confirmPassword" type={showConfirm ? "text" : "password"} required aria-required="true" autoComplete="new-password" disabled={pending} value={confirmPassword} onChange={(event) => updateField("confirmPassword", event.target.value, setConfirmPassword)} onBlur={() => blurField("confirmPassword", confirmPassword)} aria-invalid={!!fieldErrors.confirmPassword} aria-describedby={fieldErrors.confirmPassword ? "gx-auth-confirmPassword-error" : undefined} placeholder="Repeat your password" /><button type="button" disabled={pending} onClick={() => setShowConfirm(!showConfirm)} aria-label={showConfirm ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirm}><EyeIcon visible={showConfirm} /></button></div>{fieldError("confirmPassword")}</div>}
            {mode === "login" && askCode && <div className="gx-auth-field"><label htmlFor="gx-auth-code">Code from the email <span className="gx-required" aria-hidden="true">*</span></label><input id="gx-auth-code" name="code" type="text" required aria-required="true" autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} disabled={pending} value={code} onChange={(event) => setCode(event.target.value)} placeholder="6 digits" /></div>}
            <button className="gx-auth-submit" type="submit" disabled={pending || !hydrated} aria-busy={busy}>{busy ? <><Spinner size="md" />{submitBusyLabel}</> : <>{submitIdleLabel}<span className="gx-auth-submit-arrow" aria-hidden="true">→</span></>}</button>
          </form> : <div className="gx-auth-check">{email && <strong>{email}</strong>}{notice && <p role="status">{notice}</p>}<button type="button" className="gx-auth-resend" disabled={busy || !email} aria-busy={busy} onClick={resend}>{busy ? <><Spinner size="sm" />Sending…</> : checkKind === "reset" ? "Send another reset link" : "Resend verification email"}</button><button type="button" disabled={busy} onClick={() => changeMode(checkKind === "reset" ? "forgot" : "signup")}>Use a different email</button>{process.env.NODE_ENV !== "production" && <a className="gx-auth-dev-inbox" href="http://localhost:8025" target="_blank" rel="noreferrer">Development: open the local inbox (Mailpit) ↗</a>}</div>}
          <div className="gx-auth-switch">{mode === "login" ? <>New to Genyxo? <button type="button" disabled={pending} onClick={() => changeMode("signup")}>Create an account</button></> : <button type="button" disabled={pending} onClick={() => changeMode("login")}>← Back to sign in</button>}</div>
          {mode === "signup" && <p className="gx-auth-legal">By creating an account, you agree to our <a href="/policies/terms-of-service">Terms</a> and <a href="/policies/privacy-policy">Privacy Policy</a>.</p>}
        </div>
      </section>
    </div>
  </main>;
}
