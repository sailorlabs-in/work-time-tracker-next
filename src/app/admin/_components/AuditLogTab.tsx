"use client";

import { Fragment, useId, useState } from "react";
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiErrorWarningLine,
  RiFileList3Line,
  RiRefreshLine,
  RiRobot2Line,
} from "@remixicon/react";
import { useFetchJson } from "@/hooks/useFetchJson";
import { formatRelative, useMinuteNow } from "@/hooks/useMinuteNow";
import {
  AUDIT_ACTION_GROUPS,
  actionArea,
  actionLabel,
  describeDetails,
  personLabel,
  type AuditItem,
  type AuditPage,
} from "./auditFormat";
import { readError, type AdminUsersState } from "./types";

const PAGE_SIZE = 50;

interface Filters {
  targetUserId: string;
  actorId: string;
  action: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = { targetUserId: "", actorId: "", action: "", from: "", to: "" };

function buildUrl(f: Filters, cursor?: string): string {
  const p = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (f.targetUserId) p.set("targetUserId", f.targetUserId);
  if (f.actorId) p.set("actorId", f.actorId);
  if (f.action) p.set("action", f.action);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  if (cursor) p.set("cursor", cursor);
  return `/api/admin/audit?${p.toString()}`;
}

interface ExtraPages {
  key: string;
  items: AuditItem[];
  nextCursor: string | null;
}

function AuditDetails({ item, timeFormat }: { item: AuditItem; timeFormat?: string }) {
  const entries = describeDetails(item.details, { timeFormat });
  return (
    <div className="audit-details">
      {entries.length === 0 ? (
        <p className="text-muted">No extra details were recorded.</p>
      ) : (
        <dl className="audit-detail-list">
          {entries.map((e, i) => (
            <div key={`${e.label}-${i}`} className="audit-detail-row">
              <dt>{e.label}</dt>
              <dd>
                {e.kind === "diff" ? (
                  <span className="audit-diff">
                    <del className="audit-from">{e.from}</del>
                    <RiArrowRightLine size={14} aria-label="changed to" />
                    <ins className="audit-to">{e.to}</ins>
                  </span>
                ) : e.kind === "list" ? (
                  <ul className="audit-detail-items">
                    {e.items.map((it, j) => (
                      <li key={j}>{it}</li>
                    ))}
                  </ul>
                ) : (
                  e.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="audit-meta text-muted">
        {item.entity && (
          <span>
            {item.entity}
            {item.entityId ? ` · ${item.entityId}` : ""}
          </span>
        )}
        {item.ip && <span>IP {item.ip}</span>}
        <span className="audit-code">{item.action}</span>
      </p>
    </div>
  );
}

export default function AuditLogTab({
  usersState,
  timeFormat,
}: {
  usersState: AdminUsersState;
  timeFormat?: string;
}) {
  const ids = useId();
  const now = useMinuteNow();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const hasFilters = Object.values(filters).some(Boolean);
  const dateError = filters.from && filters.to && filters.to < filters.from ? "“To” must be on or after “From”." : "";
  const url = dateError ? null : buildUrl(filters);
  const first = useFetchJson<AuditPage>(url, "Failed to load the audit log.");
  const [extra, setExtra] = useState<ExtraPages | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  // Extra pages only belong to the filter set (and first page) they were loaded for.
  const firstPage = first.loading || dateError ? null : first.data;
  const pageKey = firstPage && url ? `${url}|${firstPage.items[0]?.id ?? ""}` : "";
  const ownExtra = extra && extra.key === pageKey ? extra : null;
  const items = firstPage ? [...firstPage.items, ...(ownExtra?.items ?? [])] : [];
  const nextCursor = ownExtra ? ownExtra.nextCursor : (firstPage?.nextCursor ?? null);

  const setFilter = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setMoreError("");
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError("");
    try {
      const res = await fetch(buildUrl(filters, nextCursor), { cache: "no-store" });
      if (!res.ok) {
        setMoreError(await readError(res, "Failed to load more entries."));
        return;
      }
      const data = (await res.json()) as AuditPage;
      setExtra({ key: pageKey, items: [...(ownExtra?.items ?? []), ...data.items], nextCursor: data.nextCursor });
    } catch {
      setMoreError("Couldn't reach the server to load more entries.");
    } finally {
      setLoadingMore(false);
    }
  };

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sortedUsers = [...usersState.users].sort((a, b) =>
    (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: "base" }),
  );

  return (
    <div className="glass-card animate-in">
      <div className="admin-tab-header">
        <div>
          <h2>
            <RiFileList3Line size={22} aria-hidden="true" /> Audit log
          </h2>
          <p className="text-muted">Who changed what, and when. Newest first.</p>
        </div>
        <button
          type="button"
          className="btn-secondary btn-compact"
          onClick={() => {
            setExtra(null);
            first.reload();
          }}
          disabled={first.loading}
        >
          <RiRefreshLine size={16} aria-hidden="true" /> Refresh
        </button>
      </div>

      <div className="admin-filter-bar" role="group" aria-label="Filter the audit log">
        <div className="form-group">
          <label htmlFor={`${ids}-target`}>Affected user</label>
          <select
            id={`${ids}-target`}
            value={filters.targetUserId}
            onChange={(e) => setFilter({ targetUserId: e.target.value })}
          >
            <option value="">Anyone</option>
            {sortedUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name ? `${u.name} (${u.email})` : u.email}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor={`${ids}-actor`}>Done by</label>
          <select id={`${ids}-actor`} value={filters.actorId} onChange={(e) => setFilter({ actorId: e.target.value })}>
            <option value="">Anyone</option>
            {sortedUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name ? `${u.name} (${u.email})` : u.email}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor={`${ids}-action`}>Action</label>
          <select id={`${ids}-action`} value={filters.action} onChange={(e) => setFilter({ action: e.target.value })}>
            <option value="">All actions</option>
            {AUDIT_ACTION_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor={`${ids}-from`}>From</label>
          <input
            id={`${ids}-from`}
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={(e) => setFilter({ from: e.target.value })}
          />
        </div>
        <div className="form-group">
          <label htmlFor={`${ids}-to`}>To</label>
          <input
            id={`${ids}-to`}
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={(e) => setFilter({ to: e.target.value })}
          />
        </div>
        {hasFilters && (
          <button type="button" className="btn-secondary btn-compact admin-filter-clear" onClick={() => setFilters(EMPTY_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>

      {dateError && (
        <div className="dm-message dm-message-error" role="alert" style={{ marginBottom: "16px" }}>
          <RiErrorWarningLine size={18} aria-hidden="true" /> {dateError}
        </div>
      )}
      {first.error && !dateError && (
        <div className="dm-message dm-message-error" role="alert" style={{ marginBottom: "16px" }}>
          <RiErrorWarningLine size={18} aria-hidden="true" /> {first.error}
          <button type="button" className="dm-inline-btn" onClick={first.reload}>
            Retry
          </button>
        </div>
      )}

      <div className="admin-table-wrap" aria-busy={first.loading}>
        {first.loading && (
          <div className="admin-table-loading" role="status">
            <span className="loader-spinner loader-spinner-sm" aria-hidden="true" /> Loading entries…
          </div>
        )}
        {!first.loading && firstPage && items.length === 0 && (
          <div className="admin-empty-state">
            <RiFileList3Line size={28} aria-hidden="true" />
            <p>{hasFilters ? "No entries match these filters." : "Nothing has been recorded yet."}</p>
          </div>
        )}
        {items.length > 0 && (
          <table className="session-table audit-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Action</th>
                <th scope="col">Done by</th>
                <th scope="col">Affected user</th>
                <th scope="col">
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isOpen = expanded.has(item.id);
                const created = new Date(item.createdAt);
                const absolute = created.toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                  hour12: timeFormat !== "24h",
                });
                const detailsId = `${ids}-d-${item.id}`;
                return (
                  <Fragment key={item.id}>
                    <tr className={isOpen ? "audit-row-open" : undefined}>
                      <td>
                        <time dateTime={item.createdAt} title={absolute} className="audit-when">
                          <span>{formatRelative(item.createdAt, now) || absolute}</span>
                          <span className="text-muted audit-abs">{absolute}</span>
                        </time>
                      </td>
                      <td>
                        <span className={`audit-badge audit-area-${actionArea(item.action)}`}>
                          {actionLabel(item.action)}
                        </span>
                      </td>
                      <td>
                        {item.actor ? (
                          <span className="audit-person">
                            <span>{personLabel(item.actor)}</span>
                            {item.actor.name && item.actor.email && (
                              <span className="text-muted audit-email">{item.actor.email}</span>
                            )}
                          </span>
                        ) : (
                          <span className="audit-system">
                            <RiRobot2Line size={14} aria-hidden="true" /> System
                          </span>
                        )}
                      </td>
                      <td>
                        {item.target ? (
                          <span className="audit-person">
                            <span>{personLabel(item.target, "—")}</span>
                            {item.target.name && item.target.email && (
                              <span className="text-muted audit-email">{item.target.email}</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="audit-toggle-cell">
                        <button
                          type="button"
                          className="audit-toggle"
                          aria-expanded={isOpen}
                          aria-controls={detailsId}
                          onClick={() => toggle(item.id)}
                        >
                          <RiArrowDownSLine size={16} aria-hidden="true" />
                          <span>{isOpen ? "Hide" : "Details"}</span>
                          <span className="sr-only"> for {actionLabel(item.action)}</span>
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="audit-details-row" id={detailsId}>
                        <td colSpan={5}>
                          <AuditDetails item={item} timeFormat={timeFormat} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {moreError && (
        <div className="dm-message dm-message-error" role="alert" style={{ marginTop: "12px" }}>
          <RiErrorWarningLine size={18} aria-hidden="true" /> {moreError}
        </div>
      )}
      {!first.loading && nextCursor && (
        <div className="admin-load-more">
          <button type="button" className="btn-secondary" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
      {!first.loading && items.length > 0 && !nextCursor && (
        <p className="text-muted admin-end-note">
          Showing all {items.length} matching entr{items.length === 1 ? "y" : "ies"}.
        </p>
      )}
    </div>
  );
}
