"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RiShieldCheckLine, RiErrorWarningLine } from "@remixicon/react";

type VerifyState =
  | { kind: "verifying" }
  | { kind: "success"; alreadyVerified: boolean }
  | { kind: "failed"; message: string };

function retryText(res: Response): string {
  const secs = Number(res.headers.get("Retry-After"));
  if (!Number.isFinite(secs) || secs <= 0) return "Too many attempts, try again in a few minutes.";
  const mins = Math.ceil(secs / 60);
  return `Too many attempts, try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

function ResendForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/auth/verify-email/resend", {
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
        setError(data.error || "Couldn't send the email");
        return;
      }
      setMessage(data.message || "If your account still needs confirming, we've sent a new link.");
    } catch {
      setError("Couldn't reach the server. Try again later.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="auth-form">
      {error && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="auth-success" role="status">
          {message}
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
          "Send a new link"
        )}
      </button>
    </form>
  );
}

function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<VerifyState>(
    token ? { kind: "verifying" } : { kind: "failed", message: "This link is missing its token." },
  );
  const started = useRef(false);

  // POST after mount (never during server render / GET) so mail-client link
  // scanners that prefetch the URL don't use up the one-time token.
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        if (res.status === 429) {
          setState({ kind: "failed", message: retryText(res) });
          return;
        }
        const data: { verified?: boolean; alreadyVerified?: boolean; error?: string } = await res
          .json()
          .catch(() => ({}));
        if (res.ok && data.verified) {
          setState({ kind: "success", alreadyVerified: Boolean(data.alreadyVerified) });
        } else {
          setState({ kind: "failed", message: data.error || "This verification link is invalid or has expired." });
        }
      } catch {
        setState({ kind: "failed", message: "Couldn't reach the server. Reload the page to try again." });
      }
    })();
  }, [token]);

  if (state.kind === "verifying") {
    return (
      <div className="auth-header">
        <div className="auth-brand-badge">
          <RiShieldCheckLine size={28} />
        </div>
        <h1>Confirming your email</h1>
        <p className="auth-subtitle">
          <span className="btn-loading">
            <span className="spinner" />
            One moment…
          </span>
        </p>
      </div>
    );
  }

  if (state.kind === "success") {
    return (
      <>
        <div className="auth-header">
          <div className="auth-brand-badge">
            <RiShieldCheckLine size={28} />
          </div>
          <h1>Email confirmed</h1>
          <p className="auth-subtitle">
            {state.alreadyVerified ? "Your email was already confirmed" : "Thanks — your account is ready"}
          </p>
        </div>
        <div className="auth-result">
          <Link href="/login?verified=1" className="btn-primary">
            Sign in
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="auth-header">
        <div className="auth-brand-badge">
          <RiErrorWarningLine size={28} />
        </div>
        <h1>Link expired</h1>
        <p className="auth-subtitle">We couldn&apos;t confirm your email</p>
      </div>
      <div className="auth-result">
        <div className="auth-error" role="alert">
          {state.message}
        </div>
        <p>Enter your email and we&apos;ll send a new confirmation link.</p>
      </div>
      <ResendForm />
    </>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="auth-container">
      <div className="auth-card">
        <Suspense fallback={null}>
          <VerifyEmail />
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
