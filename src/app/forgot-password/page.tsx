"use client";

import { useState } from "react";
import Link from "next/link";
import { RiMailSendLine } from "@remixicon/react";

function retryText(res: Response): string {
  const secs = Number(res.headers.get("Retry-After"));
  if (!Number.isFinite(secs) || secs <= 0) return "Too many attempts, try again in a few minutes.";
  const mins = Math.ceil(secs / 60);
  return `Too many attempts, try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        setError(retryText(res));
        return;
      }
      const data: { message?: string; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Something went wrong");
        return;
      }
      setSent(data.message || "If an account exists for that email, we've sent a link to reset your password.");
    } catch {
      setError("Couldn't reach the server. Try again later.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-brand-badge">
            <RiMailSendLine size={28} />
          </div>
          <h1>Forgot password?</h1>
          <p className="auth-subtitle">We&apos;ll email you a link to choose a new one</p>
        </div>

        {sent ? (
          <div className="auth-result">
            <div className="auth-success" role="status">
              {sent}
            </div>
            <p>The link expires in 30 minutes. Check your spam folder if it doesn&apos;t arrive.</p>
            <Link href="/login" className="btn-primary">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            {error && (
              <div className="auth-error" role="alert">
                {error}
              </div>
            )}

            <div className="form-group">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>

            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? (
                <span className="btn-loading">
                  <span className="spinner" />
                  Sending...
                </span>
              ) : (
                "Send reset link"
              )}
            </button>
          </form>
        )}

        <p className="auth-footer">
          Remembered it?{" "}
          <Link href="/login" className="auth-link">
            Sign in
          </Link>
        </p>
      </div>

      <div className="auth-glow" />
    </div>
  );
}
