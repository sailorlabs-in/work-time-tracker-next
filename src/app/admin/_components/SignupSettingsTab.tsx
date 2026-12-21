"use client";

import { useId, useRef, useState } from "react";
import {
  RiCheckLine,
  RiCloseLine,
  RiErrorWarningLine,
  RiMailCheckLine,
  RiUserAddLine,
} from "@remixicon/react";
import { useFetchJson } from "@/hooks/useFetchJson";
import { addDomains, sameList } from "./domainChips";
import type { AdminUsersState, InlineMessage } from "./types";

type SignupMode = "any" | "allowed_domains_only";

interface SignupSettings {
  signupEnabled: boolean;
  signupMode: SignupMode;
  allowedDomains: string[];
  requireEmailVerification: boolean;
  skipVerificationForAllowedDomains: boolean;
  updatedAt: string;
  updatedBy: string | null;
  emailConfigured: boolean;
}

type Draft = Pick<
  SignupSettings,
  "signupEnabled" | "signupMode" | "allowedDomains" | "requireEmailVerification" | "skipVerificationForAllowedDomains"
>;

const FIELDS = [
  "signupEnabled",
  "signupMode",
  "allowedDomains",
  "requireEmailVerification",
  "skipVerificationForAllowedDomains",
] as const;

function toDraft(s: SignupSettings): Draft {
  return {
    signupEnabled: s.signupEnabled,
    signupMode: s.signupMode,
    allowedDomains: s.allowedDomains,
    requireEmailVerification: s.requireEmailVerification,
    skipVerificationForAllowedDomains: s.skipVerificationForAllowedDomains,
  };
}

function changedFields(base: Draft, draft: Draft): Partial<Draft> {
  const out: Partial<Draft> = {};
  for (const f of FIELDS) {
    if (f === "allowedDomains") {
      if (!sameList(base.allowedDomains, draft.allowedDomains)) out.allowedDomains = draft.allowedDomains;
    } else if (base[f] !== draft[f]) {
      (out as Record<string, unknown>)[f] = draft[f];
    }
  }
  return out;
}

function Toggle({
  id,
  checked,
  disabled,
  onChange,
  describedBy,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
  describedBy?: string;
}) {
  return (
    <label className="toggle-wrapper">
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="toggle-checkbox"
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="toggle-slider" aria-hidden="true" />
    </label>
  );
}

export default function SignupSettingsTab({ usersState }: { usersState: AdminUsersState }) {
  const ids = useId();
  const remote = useFetchJson<SignupSettings>("/api/admin/app-settings", "Failed to load sign-up settings.");
  // The PUT response is newer than the last GET until the next reload.
  const [saved, setSaved] = useState<SignupSettings | null>(null);
  const base: SignupSettings | null =
    saved && (!remote.data || saved.updatedAt >= remote.data.updatedAt) ? saved : remote.data;

  const [draft, setDraft] = useState<Draft | null>(null);
  const [domainText, setDomainText] = useState("");
  const [inputNote, setInputNote] = useState("");
  const [serverInvalid, setServerInvalid] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<InlineMessage>(null);
  const domainInputRef = useRef<HTMLInputElement>(null);

  if (!base) {
    if (remote.error) {
      return (
        <div className="glass-card animate-in">
          <h2>Sign-up</h2>
          <div className="dm-message dm-message-error" role="alert" style={{ margin: "16px 0" }}>
            <RiErrorWarningLine size={18} aria-hidden="true" /> {remote.error}
          </div>
          <button type="button" className="btn-secondary" onClick={remote.reload}>
            Try again
          </button>
        </div>
      );
    }
    return (
      <div className="page-loader admin-tab-loader" role="status" aria-label="Loading sign-up settings">
        <div className="loader-spinner" />
      </div>
    );
  }

  const current: Draft = draft ?? toDraft(base);
  const changes = changedFields(toDraft(base), current);
  const isDirty = Object.keys(changes).length > 0;
  const domainOnlyWithoutDomains =
    current.signupEnabled && current.signupMode === "allowed_domains_only" && current.allowedDomains.length === 0;

  const update = (patch: Partial<Draft>) => {
    setStatus(null);
    setDraft({ ...current, ...patch });
  };

  const commitDomainText = (text: string): boolean => {
    if (!text.trim()) return true;
    const result = addDomains(current.allowedDomains, text);
    const notes: string[] = [];
    if (result.invalid.length) notes.push(`Not a valid domain: ${result.invalid.join(", ")}`);
    if (result.duplicates.length) notes.push(`Already added: ${result.duplicates.join(", ")}`);
    if (result.overflow.length) notes.push(`List is full — not added: ${result.overflow.join(", ")}`);
    setInputNote(notes.join(". "));
    if (result.domains.length !== current.allowedDomains.length) update({ allowedDomains: result.domains });
    // Keep the invalid text in the box so it can be fixed.
    setDomainText(result.invalid.join(", "));
    return result.invalid.length === 0;
  };

  const removeDomain = (domain: string) => {
    update({ allowedDomains: current.allowedDomains.filter((d) => d !== domain) });
    setServerInvalid((prev) => prev.filter((d) => d !== domain));
    domainInputRef.current?.focus();
  };

  const discard = () => {
    setDraft(null);
    setDomainText("");
    setInputNote("");
    setServerInvalid([]);
    setStatus(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (domainText.trim() && !commitDomainText(domainText)) return;
    // Re-read: commitDomainText may have just changed the draft.
    const latest = domainText.trim() ? addDomains(current.allowedDomains, domainText).domains : current.allowedDomains;
    const payload = changedFields(toDraft(base), { ...current, allowedDomains: latest });
    if (Object.keys(payload).length === 0) return;
    setIsSaving(true);
    setStatus(null);
    setServerInvalid([]);
    try {
      const res = await fetch("/api/admin/app-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setSaved(data as SignupSettings);
        setDraft(null);
        setDomainText("");
        setInputNote("");
        setStatus({ type: "success", text: "Sign-up settings saved." });
      } else {
        if (data && Array.isArray(data.invalid)) setServerInvalid(data.invalid.map(String));
        setStatus({
          type: "error",
          text: (data && typeof data.error === "string" && data.error) || "Failed to save sign-up settings.",
        });
      }
    } catch {
      setStatus({ type: "error", text: "Couldn't reach the server. Your changes weren't saved." });
    } finally {
      setIsSaving(false);
    }
  };

  const changer = base.updatedBy ? usersState.users.find((u) => u.id === base.updatedBy) : null;
  const changerName = base.updatedBy ? changer?.name || changer?.email || "an admin" : null;
  const changedAt = new Date(base.updatedAt);

  const signupHelpId = `${ids}-signup-help`;
  const domainsHelpId = `${ids}-domains-help`;
  const domainsNoteId = `${ids}-domains-note`;
  const verifyHelpId = `${ids}-verify-help`;
  const skipHelpId = `${ids}-skip-help`;
  const modeName = `${ids}-mode`;

  return (
    <form className="glass-card settings-section admin-settings-card animate-in" onSubmit={save} noValidate>
      <div className="settings-section-header">
        <div className="title">
          <RiUserAddLine size={20} aria-hidden="true" />
          <h2>Sign-up policy</h2>
        </div>
        <p>Control who can create an account and whether they must verify their email first.</p>
      </div>

      <div className="settings-section-body">
        {status && (
          <div
            className={`dm-message dm-message-${status.type}`}
            role={status.type === "error" ? "alert" : "status"}
            style={{ marginTop: "20px" }}
          >
            {status.type === "error" ? (
              <RiErrorWarningLine size={18} aria-hidden="true" />
            ) : (
              <RiCheckLine size={18} aria-hidden="true" />
            )}
            {status.text}
          </div>
        )}
        {remote.error && (
          <div className="dm-message dm-message-error" role="alert" style={{ marginTop: "20px" }}>
            <RiErrorWarningLine size={18} aria-hidden="true" /> {remote.error}
          </div>
        )}

        {current.requireEmailVerification && !base.emailConfigured && (
          <div className="admin-warning-banner" role="alert">
            <RiErrorWarningLine size={20} aria-hidden="true" />
            <div>
              <strong>SMTP isn&apos;t configured — verification emails won&apos;t be delivered.</strong>
              <p>
                Set <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> and{" "}
                <code>SMTP_FROM</code> on the server, or new users who must verify won&apos;t be able to sign in.
              </p>
            </div>
          </div>
        )}

        <div className="settings-row">
          <div className="settings-row-info">
            <label htmlFor={`${ids}-enabled`}>Allow new users to sign up</label>
            <p id={signupHelpId}>When off, the register page is closed. Existing users can still sign in.</p>
          </div>
          <div className="settings-row-control settings-control-end">
            <Toggle
              id={`${ids}-enabled`}
              checked={current.signupEnabled}
              describedBy={signupHelpId}
              onChange={(v) => update({ signupEnabled: v })}
            />
          </div>
        </div>

        <fieldset className={`settings-row signup-fieldset ${current.signupEnabled ? "" : "disabled-row"}`}>
          <div className="settings-row-info">
            <legend className="signup-legend">Who can sign up</legend>
            <p>Restrict registration to the email domains listed below.</p>
          </div>
          <div className="settings-row-control">
            <div className="radio-group signup-mode-group">
              <label className="radio-label">
                <input
                  type="radio"
                  name={modeName}
                  value="any"
                  checked={current.signupMode === "any"}
                  disabled={!current.signupEnabled}
                  onChange={() => update({ signupMode: "any" })}
                />
                Anyone can sign up
              </label>
              <label className="radio-label">
                <input
                  type="radio"
                  name={modeName}
                  value="allowed_domains_only"
                  checked={current.signupMode === "allowed_domains_only"}
                  disabled={!current.signupEnabled}
                  onChange={() => update({ signupMode: "allowed_domains_only" })}
                />
                Only allowed domains
              </label>
            </div>
          </div>
        </fieldset>

        <div className="settings-row signup-domains-row">
          <div className="settings-row-info">
            <label htmlFor={`${ids}-domains`}>Allowed domains</label>
            <p id={domainsHelpId}>
              {current.signupMode === "allowed_domains_only"
                ? "Only emails at these domains can register. Subdomains aren't included."
                : "Optional. Users at these domains can skip email verification (see below)."}{" "}
              Press Enter or comma to add.
            </p>
          </div>
          <div className="settings-row-control">
            <div
              className={`domain-chip-input ${serverInvalid.length || domainOnlyWithoutDomains ? "has-error" : ""}`}
              onClick={() => domainInputRef.current?.focus()}
            >
              <ul className="domain-chip-list" aria-label="Allowed domains">
                {current.allowedDomains.map((d) => (
                  <li key={d} className={`domain-chip ${serverInvalid.includes(d) ? "invalid" : ""}`}>
                    <span>{d}</span>
                    <button
                      type="button"
                      className="domain-chip-remove"
                      aria-label={`Remove ${d}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeDomain(d);
                      }}
                    >
                      <RiCloseLine size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <input
                ref={domainInputRef}
                id={`${ids}-domains`}
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={current.allowedDomains.length ? "Add another…" : "example.com"}
                value={domainText}
                aria-describedby={`${domainsHelpId} ${domainsNoteId}`}
                aria-invalid={Boolean(inputNote && inputNote.startsWith("Not a valid")) || undefined}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/[,;]/.test(v)) commitDomainText(v);
                  else {
                    setDomainText(v);
                    if (inputNote) setInputNote("");
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitDomainText(domainText);
                  } else if (e.key === "Backspace" && !domainText && current.allowedDomains.length) {
                    e.preventDefault();
                    removeDomain(current.allowedDomains[current.allowedDomains.length - 1]);
                  }
                }}
                onBlur={() => {
                  if (domainText.trim()) commitDomainText(domainText);
                }}
              />
            </div>
            <div id={domainsNoteId} className="domain-chip-note" aria-live="polite">
              {inputNote && <span className="text-danger">{inputNote}</span>}
              {serverInvalid.length > 0 && (
                <span className="text-danger">Rejected by the server: {serverInvalid.join(", ")}</span>
              )}
              {domainOnlyWithoutDomains && (
                <span className="text-danger">Add at least one domain, or let anyone sign up.</span>
              )}
            </div>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-row-info">
            <label htmlFor={`${ids}-verify`}>Require email verification</label>
            <p id={verifyHelpId}>New users must click a link sent to their email before they can sign in.</p>
          </div>
          <div className="settings-row-control settings-control-end">
            <Toggle
              id={`${ids}-verify`}
              checked={current.requireEmailVerification}
              describedBy={verifyHelpId}
              onChange={(v) => update({ requireEmailVerification: v })}
            />
          </div>
        </div>

        <div className={`settings-row ${current.requireEmailVerification ? "" : "disabled-row"}`}>
          <div className="settings-row-info">
            <label htmlFor={`${ids}-skip`}>Skip verification for allowed domains</label>
            <p id={skipHelpId}>
              {current.requireEmailVerification
                ? "Users whose email is at an allowed domain are verified automatically."
                : "Only applies when email verification is required."}
            </p>
          </div>
          <div className="settings-row-control settings-control-end">
            <Toggle
              id={`${ids}-skip`}
              checked={current.skipVerificationForAllowedDomains}
              disabled={!current.requireEmailVerification}
              describedBy={skipHelpId}
              onChange={(v) => update({ skipVerificationForAllowedDomains: v })}
            />
          </div>
        </div>
      </div>

      <div className="settings-card-footer admin-settings-footer">
        <p className="text-muted admin-settings-meta">
          <RiMailCheckLine size={15} aria-hidden="true" />
          {changerName ? (
            <span>
              Last changed by <strong>{changerName}</strong> on{" "}
              <time dateTime={base.updatedAt}>
                {changedAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </time>
            </span>
          ) : (
            <span>Using the default settings — not changed yet.</span>
          )}
        </p>
        <div className="admin-settings-actions">
          {isDirty && (
            <span className="admin-unsaved" role="status">
              Unsaved changes
            </span>
          )}
          <button type="button" className="btn-secondary" onClick={discard} disabled={!isDirty || isSaving}>
            Discard
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={(!isDirty && !domainText.trim()) || isSaving || domainOnlyWithoutDomains}
          >
            {isSaving ? (
              <span className="btn-loading">
                <span className="spinner" /> Saving…
              </span>
            ) : (
              "Save changes"
            )}
          </button>
        </div>
      </div>
    </form>
  );
}
