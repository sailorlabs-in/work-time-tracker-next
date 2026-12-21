"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { RiTimerLine, RiEyeLine, RiEyeOffLine } from "@remixicon/react";
import { vibeClient } from "@/lib/vibe-client";
import { getAppName } from "@/lib/brand";

/** "Try again in N minutes" from a 429 response's Retry-After header. */
function retryText(res: Response): string {
  const secs = Number(res.headers.get("Retry-After"));
  if (!Number.isFinite(secs) || secs <= 0) return "Too many attempts, try again in a few minutes.";
  const mins = Math.ceil(secs / 60);
  return `Too many attempts, try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

function LoginForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent">("idle");
  const [resendMessage, setResendMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const notice =
    searchParams.get("verified") === "1"
      ? "Your email is confirmed. You can sign in now."
      : searchParams.get("reset") === "1"
        ? "Your password was reset. Sign in with your new password."
        : "";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setUnverified(false);
    setResendState("idle");
    setResendMessage("");

    try {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        if (result.code === "rate_limited") {
          setError("Too many attempts, try again in a few minutes.");
        } else if (result.code === "email_not_verified") {
          setUnverified(true);
          setError("Please confirm your email address before signing in. Check your inbox for the link.");
        } else {
          setError("Invalid email or password");
        }
      } else {
        if (vibeClient) {
          vibeClient.registerDevice({ externalUserId: email }).catch((pushErr) => {
            console.error("Failed to register push notifications in background:", pushErr);
          });
        }
        router.push("/dashboard");
        router.refresh();
      }
    } catch {
      setError("Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResendState("sending");
    setResendMessage("");
    try {
      const res = await fetch("/api/auth/verify-email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (res.status === 429) {
        setResendState("idle");
        setResendMessage(retryText(res));
        return;
      }
      const data: { message?: string; error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResendState("idle");
        setResendMessage(data.error || "Couldn't send the email. Try again later.");
        return;
      }
      setResendState("sent");
      setResendMessage(data.message || "If your account still needs confirming, we've sent a new link.");
    } catch {
      setResendState("idle");
      setResendMessage("Couldn't reach the server. Try again later.");
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-brand-badge">
            <RiTimerLine size={28} />
          </div>
          <h1>Welcome Back</h1>
          <p className="auth-subtitle">Sign in to your {getAppName()} account</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {notice && !error && (
            <div className="auth-success" role="status">
              {notice}
            </div>
          )}
          {error && (
            <div className="auth-error" role="alert">
              {error}
              {unverified && (
                <div>
                  <button
                    type="button"
                    className="auth-inline-btn"
                    onClick={handleResend}
                    disabled={resendState !== "idle" || !email}
                  >
                    {resendState === "sending"
                      ? "Sending…"
                      : resendState === "sent"
                        ? "Email sent"
                        : "Resend verification email"}
                  </button>
                </div>
              )}
            </div>
          )}
          {resendMessage && (
            <div className="auth-info" role="status">
              {resendMessage}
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

          <div className="form-group">
            <div className="auth-label-row">
              <label htmlFor="password">Password</label>
              <Link href="/forgot-password" className="auth-link">
                Forgot password?
              </Link>
            </div>
            <div className="password-field-wrapper">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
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
          </div>

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? (
              <span className="btn-loading">
                <span className="spinner" />
                Signing in...
              </span>
            ) : (
              "Sign In"
            )}
          </button>
        </form>

        <p className="auth-footer">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="auth-link">
            Create one
          </Link>
        </p>
      </div>

      <div className="auth-glow" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
