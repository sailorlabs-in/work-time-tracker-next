"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RiLockPasswordLine, RiEyeLine, RiEyeOffLine } from "@remixicon/react";

const MIN_PASSWORD = 8;

function retryText(res: Response): string {
  const secs = Number(res.headers.get("Retry-After"));
  if (!Number.isFinite(secs) || secs <= 0) return "Too many attempts, try again in a few minutes.";
  const mins = Math.ceil(secs / 60);
  return `Too many attempts, try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters`);
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (res.status === 429) {
        setError(retryText(res));
        return;
      }
      const data: { error?: string; code?: string } = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "invalid_or_expired") setExpired(true);
        setError(data.error || "Couldn't reset your password");
        return;
      }
      setDone(true);
    } catch {
      setError("Couldn't reach the server. Try again later.");
    } finally {
      setLoading(false);
    }
  };

  const header = (
    <div className="auth-header">
      <div className="auth-brand-badge">
        <RiLockPasswordLine size={28} />
      </div>
      <h1>{done ? "Password updated" : "Choose a new password"}</h1>
      <p className="auth-subtitle">
        {done ? "You've been signed out everywhere else" : "Pick something you haven't used here before"}
      </p>
    </div>
  );

  if (!token || expired) {
    return (
      <>
        {header}
        <div className="auth-result">
          <div className="auth-error" role="alert">
            {error || "This reset link is missing its token."}
          </div>
          <p>Reset links expire after 30 minutes and work once. Request a new one below.</p>
          <Link href="/forgot-password" className="btn-primary">
            Send a new link
          </Link>
        </div>
      </>
    );
  }

  if (done) {
    return (
      <>
        {header}
        <div className="auth-result">
          <div className="auth-success" role="status">
            Your password has been reset.
          </div>
          <Link href="/login?reset=1" className="btn-primary">
            Sign in
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <form onSubmit={handleSubmit} className="auth-form">
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-group">
          <label htmlFor="password">New password</label>
          <div className="password-field-wrapper">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              minLength={MIN_PASSWORD}
              required
            />
            <button
              type="button"
              className="password-eye-btn"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              tabIndex={-1}
            >
              {showPassword ? <RiEyeOffLine size={18} /> : <RiEyeLine size={18} />}
            </button>
          </div>
          <p className="auth-hint">At least {MIN_PASSWORD} characters</p>
        </div>

        <div className="form-group">
          <label htmlFor="confirmPassword">Confirm new password</label>
          <input
            id="confirmPassword"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="••••••••"
            required
          />
        </div>

        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? (
            <span className="btn-loading">
              <span className="spinner" />
              Saving...
            </span>
          ) : (
            "Reset password"
          )}
        </button>
      </form>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="auth-container">
      <div className="auth-card">
        <Suspense fallback={null}>
          <ResetPasswordForm />
        </Suspense>
        <p className="auth-footer">
          <Link href="/login" className="auth-link">
            Back to sign in
          </Link>
        </p>
      </div>
      <div className="auth-glow" />
    </div>
  );
}
