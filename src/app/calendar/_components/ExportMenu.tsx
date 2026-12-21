"use client";

import { useEffect, useId, useRef, useState } from "react";
import { RiDownload2Line, RiFileList3Line, RiPrinterLine, RiTableLine } from "@remixicon/react";

interface Props {
  monthLabel: string;
  disabled?: boolean;
  onExportSessions: () => void;
  onExportDaily: () => void;
  onPrint: () => void;
}

/** "Export" dropdown for the visible month. */
export default function ExportMenu({ monthLabel, disabled, onExportSessions, onExportDaily, onPrint }: Props) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    // Move focus to the first item when opened
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const idx = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  const run = (fn: () => void) => () => {
    setOpen(false);
    buttonRef.current?.focus();
    fn();
  };

  return (
    <div className="calendar-export" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="btn-add-record calendar-export-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        title={`Export ${monthLabel}`}
      >
        <RiDownload2Line size={16} aria-hidden="true" /> Export
      </button>
      {open && (
        <div className="calendar-export-menu" role="menu" id={menuId} aria-label={`Export ${monthLabel}`} onKeyDown={onMenuKeyDown}>
          <button type="button" role="menuitem" onClick={run(onExportSessions)}>
            <RiFileList3Line size={16} aria-hidden="true" />
            <span>
              Sessions (CSV)
              <small>One row per work session</small>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={run(onExportDaily)}>
            <RiTableLine size={16} aria-hidden="true" />
            <span>
              Daily totals (CSV)
              <small>Worked, expected, overtime per day</small>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={run(onPrint)}>
            <RiPrinterLine size={16} aria-hidden="true" />
            <span>
              Print / Save as PDF
              <small>Printable monthly report</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
