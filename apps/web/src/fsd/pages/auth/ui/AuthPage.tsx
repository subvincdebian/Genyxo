"use client";
import { Folds } from "@/shared/ui/Folds";
import { SafeImage } from "@/shared/ui/SafeImage";
import { Spinner, TopProgressBar } from "@/shared/ui/Spinner";
import { useLanguage } from "@/shared/i18n";
import { isDesktopSignInReturn, safeAuthNext } from "../lib/sign-in-return";

import { FormEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

const subscribeNever = () => () => {};
import { useSearchParams } from "next/navigation";

type Mode = "login" | "signup" | "forgot" | "reset" | "verify" | "check-email";
type Field = "name" | "email" | "password" | "confirmPassword";
type FieldErrors = Partial<Record<Field, string>>;

type Translate = (key: string, fallback?: string) => string;

function validateEmail(value: string, t: Translate): string {
  const email = value.trim();
  if (!email) return t("authPage.emailEmpty");
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return t("authPage.emailBad");
  return "";
}

function validatePassword(value: string, mode: Mode, t: Translate): string {
  if (!value) return t("authPage.passwordEmpty");
  if (mode === "login" || mode === "verify") return "";
  if (value.length < 8) return t("authPage.passwordShort");
  if (new TextEncoder().encode(value).length > 72) return t("authPage.passwordLong");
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
  const { t } = useLanguage();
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
  const [error, setError] = useState("");
  const [oauthFailed, setOauthFailed] = useState(Boolean(search.get("oauth_error")));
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
        setError(t("authPage.exchangeError"));
      })
      .finally(() => {
        if (!redirecting) setOauthBusy(false);
      });
  }, [exchangeCode, next, t]);

  const validateField = (field: Field, value: string): string => {
    if (field === "name") {
      const trimmed = value.trim();
      if (!trimmed) return t("authPage.nameEmpty");
      if (trimmed.length > 50) return t("authPage.nameLong");
      return "";
    }
    if (field === "email") return validateEmail(value, t);
    if (field === "password") return validatePassword(value, mode, t);
    if (!value) return t("authPage.confirmEmpty");
    return value === password ? "" : t("authPage.mismatch");
  };

  const updateField = (field: Field, value: string, setter: (value: string) => void) => {
    setter(value);
    if (fieldErrors[field]) setFieldErrors((current) => ({ ...current, [field]: validateField(field, value) }));
    if (field === "password" && confirmPassword && (mode === "signup" || mode === "reset")) {
      setFieldErrors((current) => ({ ...current, confirmPassword: confirmPassword === value ? "" : t("authPage.mismatch") }));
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
    setOauthFailed(false);
    setError("");
    let redirecting = false;
    try {
      const response = await fetch("/api/auth/providers", { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      const providers = await response.json();
      if (providers.google !== true) {
        setError(t("authPage.providerUnavailable"));
        return;
      }
      sessionStorage.setItem("authReturnTo", next);
      redirecting = true;
      window.location.assign(new URL("/auth/google", window.location.origin).toString());
    } catch {
      setError(t("authPage.serviceUnavailable"));
    } finally {
      if (!redirecting) setOauthBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checks: FieldErrors = {};
    if (mode === "signup") checks.name = validateField("name", name);
    if (mode !== "reset" && mode !== "verify") checks.email = validateEmail(email, t);
    if (mode !== "forgot") checks.password = validatePassword(password, mode, t);
    if (mode === "signup" || mode === "reset") checks.confirmPassword = validateField("confirmPassword", confirmPassword);
    setFieldErrors(checks);
    if (Object.values(checks).some(Boolean)) return;

    setBusy(true);
    setOauthFailed(false);
    setError("");
    setNotice("");
    let redirecting = false;
    try {
      if (mode === "login" || mode === "verify") {
        const data = mode === "verify"
          ? await postAuth("verify", { token: resetToken, password })
          : await postAuth("login", { email: email.trim().toLowerCase(), password, ...(askCode ? { code: code.trim() } : {}) });
        if (!data.access_token || !data.user) throw new Error("");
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
        setNotice(t("authPage.resetDone"));
        window.history.replaceState({}, "", `/sign-in?next=${encodeURIComponent(next)}`);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      if (mode === "signup" && /verification email could not be sent/i.test(message)) {
        setCheckKind("verify");
        changeMode("check-email");
        setError(t("authPage.mailFailed"));
      } else if (message === "service-unavailable") setError(t("authPage.serviceUnavailable"));
      else if (mode === "login" && /verify your email/i.test(message)) {
        setCheckKind("verify");
        changeMode("check-email");
      } else if (mode === "login" && /code we sent/i.test(message)) {
        setAskCode(true);
        setNotice(t("authPage.codeSent"));
      } else if (mode === "login" && /code/i.test(message)) setError(t("authPage.codeBad"));
      else if (/too many/i.test(message)) setError(t("authPage.tooMany"));
      else if (mode === "verify") setError(/token/i.test(message) ? t("authPage.verifyExpired") : t("authPage.verifyBad"));
      else if (mode === "reset" && /expired|invalid (or )?reset link|invalid token/i.test(message)) setError(t("authPage.expired"));
      else if (mode === "login") setError(t("authPage.badLogin"));
      else if (/email/i.test(message) && /invalid|format|too long|must be an email/i.test(message)) setFieldErrors({ email: t("authPage.emailBad") });
      else if (/name/i.test(message) && /required|empty|characters|too long/i.test(message)) setFieldErrors({ name: t("authPage.nameLong") });
      else if (/password/i.test(message) && /characters|length|empty/i.test(message)) setFieldErrors({ password: t("authPage.passwordShort") });
      else setError(t("authPage.error"));
    } finally {
      if (!redirecting) setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError("");
    try {
      await postAuth(checkKind === "reset" ? "forgot-password" : "resend-verification", { email });
      setNotice(t("authPage.sentAgain"));
    } catch {
      setError(t("authPage.error"));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "signup" ? t("authPage.signupTitle") : mode === "forgot" ? t("authPage.forgotTitle") : mode === "reset" ? t("authPage.resetTitle") : mode === "verify" ? t("authPage.verifyTitle") : mode === "check-email" ? t("authPage.checkTitle") : t("authPage.loginTitle");
  const intro = mode === "signup" ? t("authPage.signupIntro") : mode === "forgot" ? t("authPage.forgotIntro") : mode === "reset" ? t("authPage.resetIntro") : mode === "verify" ? t("authPage.verifyIntro") : mode === "check-email" ? t("authPage.checkIntro") : t("authPage.loginIntro");
  const fieldError = (field: Field) => fieldErrors[field] ? <p id={`gx-auth-${field}-error`} className="gx-auth-field-error">{fieldErrors[field]}</p> : null;
  const submitBusyLabel = mode === "signup" ? t("authPage.creating") : mode === "forgot" ? t("authPage.sendingReset") : mode === "reset" ? t("authPage.savingPassword") : t("authPage.signingIn");
  const submitIdleLabel = mode === "signup" ? t("authPage.create") : mode === "forgot" ? t("authPage.sendReset") : mode === "reset" ? t("authPage.savePassword") : mode === "verify" ? t("authPage.confirmContinue") : t("authPage.signIn");
  const pending = busy || oauthBusy;
  const shownError = error || (oauthFailed ? t("authPage.oauthError") : "");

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
            <button type="button" disabled={pending || !hydrated} aria-busy={oauthBusy} onClick={() => void startOAuth()}>{oauthBusy ? <><Spinner size="sm" />{t("authPage.googleBusy")}</> : <><svg className="gx-auth-google" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.22c0-.68-.06-1.36-.18-2.02H12v3.82h5.24a4.49 4.49 0 0 1-1.94 2.95v2.46h3.14c1.84-1.7 2.91-4.2 2.91-7.21Z"/><path fill="#34A853" d="M12 21.72c2.62 0 4.83-.87 6.44-2.29l-3.14-2.46c-.87.58-1.98.93-3.3.93a5.95 5.95 0 0 1-5.6-4.12H3.17v2.54A9.73 9.73 0 0 0 12 21.72Z"/><path fill="#FBBC05" d="M6.4 13.78a5.83 5.83 0 0 1 0-3.56V7.68H3.17a9.72 9.72 0 0 0 0 8.64l3.23-2.54Z"/><path fill="#EA4335" d="M12 6.1c1.39 0 2.63.48 3.61 1.41l2.71-2.71A9.22 9.22 0 0 0 12 2.28a9.73 9.73 0 0 0-8.83 5.4l3.23 2.54A5.95 5.95 0 0 1 12 6.1Z"/></svg>{t("authPage.google")}</>}</button>
          </div><div className="gx-auth-divider"><span>{t("authPage.orEmail")}</span></div></>}
          {shownError && <p className="gx-auth-error" role="alert">{shownError}</p>}
          {notice && <p className="gx-auth-notice" role="status">{notice}</p>}
          {mode !== "check-email" ? <form method="post" onSubmit={submit} aria-busy={busy} noValidate>
            {mode === "signup" && <div className="gx-auth-field"><label htmlFor="gx-auth-name">{t("authPage.name")} <span className="gx-required" aria-hidden="true">*</span></label><input id="gx-auth-name" name="name" type="text" required aria-required="true" autoComplete="name" maxLength={51} disabled={pending} value={name} onChange={(event) => updateField("name", event.target.value, setName)} onBlur={() => blurField("name", name)} aria-invalid={!!fieldErrors.name} aria-describedby={fieldErrors.name ? "gx-auth-name-error" : undefined} placeholder={t("authPage.name")} />{fieldError("name")}</div>}
            {mode !== "reset" && mode !== "verify" && <div className="gx-auth-field"><label htmlFor="gx-auth-email">{t("authPage.email")} <span className="gx-required" aria-hidden="true">*</span></label><input id="gx-auth-email" name="email" type="email" required aria-required="true" autoComplete="email" inputMode="email" maxLength={255} disabled={pending} value={email} onChange={(event) => updateField("email", event.target.value, setEmail)} onBlur={() => blurField("email", email)} aria-invalid={!!fieldErrors.email} aria-describedby={fieldErrors.email ? "gx-auth-email-error" : undefined} placeholder="you@example.com" />{fieldError("email")}</div>}
            {mode !== "forgot" && <div className="gx-auth-field"><label htmlFor="gx-auth-password">{mode === "reset" ? t("authPage.newPassword") : t("authPage.password")} <span className="gx-required" aria-hidden="true">*</span></label><div className="gx-auth-password"><input id="gx-auth-password" name="password" type={showPassword ? "text" : "password"} required aria-required="true" autoComplete={mode === "login" || mode === "verify" ? "current-password" : "new-password"} maxLength={mode === "login" || mode === "verify" ? 1024 : 129} disabled={pending} value={password} onChange={(event) => updateField("password", event.target.value, setPassword)} onBlur={() => blurField("password", password)} aria-invalid={!!fieldErrors.password} aria-describedby={fieldErrors.password ? "gx-auth-password-error" : undefined} placeholder={mode === "login" || mode === "verify" ? t("authPage.passwordEnter") : t("authPage.passwordHint")} /><button type="button" disabled={pending} onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? t("authPage.hide") : t("authPage.show")} aria-pressed={showPassword}><EyeIcon visible={showPassword} /></button></div>{fieldError("password")}{(mode === "login" || mode === "verify") && <button className="gx-auth-forgot" type="button" disabled={pending} onClick={() => changeMode("forgot")}>{t("authPage.forgot")}</button>}</div>}
            {(mode === "signup" || mode === "reset") && <div className="gx-auth-field"><label htmlFor="gx-auth-confirm">{t("authPage.confirm")} <span className="gx-required" aria-hidden="true">*</span></label><div className="gx-auth-password"><input id="gx-auth-confirm" name="confirmPassword" type={showConfirm ? "text" : "password"} required aria-required="true" autoComplete="new-password" disabled={pending} value={confirmPassword} onChange={(event) => updateField("confirmPassword", event.target.value, setConfirmPassword)} onBlur={() => blurField("confirmPassword", confirmPassword)} aria-invalid={!!fieldErrors.confirmPassword} aria-describedby={fieldErrors.confirmPassword ? "gx-auth-confirmPassword-error" : undefined} placeholder={t("authPage.confirmHint")} /><button type="button" disabled={pending} onClick={() => setShowConfirm(!showConfirm)} aria-label={showConfirm ? t("authPage.hideConfirm") : t("authPage.showConfirm")} aria-pressed={showConfirm}><EyeIcon visible={showConfirm} /></button></div>{fieldError("confirmPassword")}</div>}
            {mode === "login" && askCode && <div className="gx-auth-field"><label htmlFor="gx-auth-code">{t("authPage.code")} <span className="gx-required" aria-hidden="true">*</span></label><input id="gx-auth-code" name="code" type="text" required aria-required="true" autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} disabled={pending} value={code} onChange={(event) => setCode(event.target.value)} placeholder={t("authPage.codeHint")} /></div>}
            <button className="gx-auth-submit" type="submit" disabled={pending || !hydrated} aria-busy={busy}>{busy ? <><Spinner size="md" />{submitBusyLabel}</> : <>{submitIdleLabel}<span className="gx-auth-submit-arrow" aria-hidden="true">→</span></>}</button>
          </form> : <div className="gx-auth-check">{email && <strong>{email}</strong>}{notice && <p role="status">{notice}</p>}<button type="button" className="gx-auth-resend" disabled={busy || !email} aria-busy={busy} onClick={resend}>{busy ? <><Spinner size="sm" />{t("authPage.sending")}</> : checkKind === "reset" ? t("authPage.resendReset") : t("authPage.resend")}</button><button type="button" disabled={busy} onClick={() => changeMode(checkKind === "reset" ? "forgot" : "signup")}>{t("authPage.changeEmail")}</button>{process.env.NODE_ENV !== "production" && <a className="gx-auth-dev-inbox" href="http://localhost:8025" target="_blank" rel="noreferrer">Development: open the local inbox (Mailpit) ↗</a>}</div>}
          <div className="gx-auth-switch">{mode === "login" ? <>{t("authPage.noAccount")} <button type="button" disabled={pending} onClick={() => changeMode("signup")}>{t("authPage.signUp")}</button></> : <button type="button" disabled={pending} onClick={() => changeMode("login")}>← {t("authPage.backLogin")}</button>}</div>
          {mode === "signup" && <p className="gx-auth-legal">{t("authPage.legal").split(/(\{terms\}|\{privacy\})/).map((part) => part === "{terms}" ? <a key={part} href="/policies/terms-of-service">{t("authPage.terms")}</a> : part === "{privacy}" ? <a key={part} href="/policies/privacy-policy">{t("authPage.privacy")}</a> : part)}</p>}
        </div>
      </section>
    </div>
  </main>;
}
