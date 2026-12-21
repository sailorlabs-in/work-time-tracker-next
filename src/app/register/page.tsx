"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { RiRocketLine, RiEyeLine, RiEyeOffLine, RiMailCheckLine } from "@remixicon/react";
import { getAppName } from "@/lib/brand";

const MIN_PASSWORD = 8;

interface SignupPolicy {
  signupEnabled: boolean;
  signupMode: string;
  allowedDomains: string[];
  verificationRequired: boolean;
}

function retryText(res: Response): string {
  const secs = Number(res.headers.get("Retry-After"));
  if (!Number.isFinite(secs) || secs <= 0) return "Too many attempts, try again in a few minutes.";
  const mins = Math.ceil(secs / 60);
  return `Too many attempts, try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

function domainOf(email: string): string {
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(at + 1).trim().toLowerCase();
}

function domainHint(domains: string[]): string {
  const list = domains.map((d) => `@${d}`);
  if (list.length <= 1) return `Use your ${list[0] ?? "work"} email`;
  return `Use your ${list.slice(0, -1).join(", ")} or ${list[list.length - 1]} email`;
}

export default function RegisterPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [policy, setPolicy] = useState<SignupPolicy | null>(null);
  const [checkInbox, setCheckInbox] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/signup-policy")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SignupPolicy | null) => {
        if (!cancelled && data) setPolicy(data);
      })
      .catch(() => {
        // Offline / server error: show the form; the server still enforces the policy.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const domainsOnly = policy?.signupMode === "allowed_domains_only" && policy.allowedDomains.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      setLoading(false);
      return;
    }

    if (password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters`);
      setLoading(false);
      return;
    }

    if (domainsOnly && policy && !policy.allowedDomains.includes(domainOf(email))) {
      setError(`Sign-up is limited to: ${policy.allowedDomains.join(", ")}`);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });

      if (res.status === 429) {
        setError(retryText(res));
        return;
      }

      const data: { error?: string; code?: string; verificationRequired?: boolean } = await res
        .json()
        .catch(() => ({}));

      if (!res.ok) {
        if (data.code === "signup_closed") {
          setPolicy((p) => (p ? { ...p, signupEnabled: false } : p));
        }
        setError(data.error || "Registration failed");
        return;
      }

      if (data.verificationRequired) {
        setCheckInbox(email);
        return;
      }

      // Auto sign in after registration
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        setError("Account created but sign-in failed. Try logging in.");
      } else {
        router.push("/dashboard");
        router.refresh();
      }
    } catch {
      setError("Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  if (checkInbox) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <div className="auth-header">
            <div className="auth-brand-badge">
              <RiMailCheckLine size={28} />
            </div>
            <h1>Check your inbox</h1>
            <p className="auth-subtitle">One more step to finish signing up</p>
          </div>
          <div className="auth-result">
            <div className="auth-success" role="status">
              We sent a confirmation link to <strong>{checkInbox}</strong>.
            </div>
            <p>
              Open the link in that email to confirm your address, then sign in. The link expires in 24 hours. Didn&apos;t
              get it? Check your spam folder, or try signing in to send a new one.
            </p>
            <Link href="/login" className="btn-primary">
              Go to sign in
            </Link>
          </div>
        </div>
        <div className="auth-glow" />
      </div>
    );
  }

  if (policy && !policy.signupEnabled) {
    return (
      <div className="auth-container">
        <div className="auth-card">
          <div className="auth-header">
            <div className="auth-brand-badge">
              <RiRocketLine size={28} />
            </div>
            <h1>Sign-up is closed</h1>
            <p className="auth-subtitle">New {getAppName()} accounts can&apos;t be created right now</p>
          </div>
          <div className="auth-result">
            <p>Ask an administrator to create an account for you or to open sign-up.</p>
            <Link href="/login" className="btn-primary">
              Back to sign in
            </Link>
          </div>
        </div>
        <div className="auth-glow" />
      </div>
    );
  }

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-brand-badge">
            <RiRocketLine size={28} />
          </div>
          <h1>Get Started</h1>
          <p className="auth-subtitle">Create your {getAppName()} account</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}
          {domainsOnly && policy && !error && (
            <div className="auth-info">{domainHint(policy.allowedDomains)}</div>
          )}

          <div className="form-group">
            <label htmlFor="name">Name</label>
            <input
              id="name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </div>

          <div className="form-group">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={domainsOnly && policy ? `you@${policy.allowedDomains[0]}` : "you@example.com"}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="password">Password</label>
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
            <label htmlFor="confirmPassword">Confirm Password</label>
            <div className="password-field-wrapper">
              <input
                id="confirmPassword"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="password-eye-btn"
                onClick={() => setShowConfirmPassword((v) => !v)}
                aria-label={
                  showConfirmPassword ? "Hide password" : "Show password"
                }
                tabIndex={-1}
              >
                {showConfirmPassword ? <RiEyeOffLine size={18} /> : <RiEyeLine size={18} />}
              </button>
            </div>
          </div>

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? (
              <span className="btn-loading">
                <span className="spinner" />
                Creating account...
              </span>
            ) : (
              "Create Account"
            )}
          </button>
        </form>

        <p className="auth-footer">
          Already have an account?{" "}
          <Link href="/login" className="auth-link">
            Sign in
          </Link>
        </p>
      </div>

      <div className="auth-glow" />
    </div>
  );
}
