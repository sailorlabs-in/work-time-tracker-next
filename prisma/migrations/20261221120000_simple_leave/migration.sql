-- Leave becomes a personal calendar marker: no approval workflow, no leave
-- types and no half days. It only colours the calendar and keeps a reason.
--
-- Requests that were rejected or cancelled never were leave, so they go.
-- Pending and approved ones are kept as marked leave.
DELETE FROM "LeaveRequest" WHERE "status" IN ('rejected', 'cancelled');

-- The reason is what the calendar shows, so it's now required.
UPDATE "LeaveRequest"
SET "reason" = INITCAP("leaveType") || ' leave'
WHERE "reason" IS NULL OR BTRIM("reason") = '';
ALTER TABLE "LeaveRequest" ALTER COLUMN "reason" SET NOT NULL;

-- DropIndex
DROP INDEX IF EXISTS "LeaveRequest_status_idx";

-- AlterTable
ALTER TABLE "LeaveRequest"
  DROP COLUMN IF EXISTS "dayPart",
  DROP COLUMN IF EXISTS "leaveType",
  DROP COLUMN IF EXISTS "status",
  DROP COLUMN IF EXISTS "reviewedById",
  DROP COLUMN IF EXISTS "reviewedAt",
  DROP COLUMN IF EXISTS "reviewNote";

-- RenameTable
ALTER TABLE "LeaveRequest" RENAME TO "Leave";
ALTER TABLE "Leave" RENAME CONSTRAINT "LeaveRequest_pkey" TO "Leave_pkey";
ALTER TABLE "Leave" RENAME CONSTRAINT "LeaveRequest_userId_fkey" TO "Leave_userId_fkey";
ALTER INDEX "LeaveRequest_userId_startDate_idx" RENAME TO "Leave_userId_startDate_idx";
