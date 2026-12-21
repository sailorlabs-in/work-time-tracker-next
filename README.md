# Work Time Tracker

Track working hours with a punch-in/punch-out timer, review them on a calendar,
mark leave, and see trends over time. Built with Next.js, Prisma (PostgreSQL)
and NextAuth.

## Features

- **Work timer**: punch in/out with breaks, overtime milestones, custom alerts,
  and the keyboard shortcut **Alt+P**. Works offline: changes are queued and
  synced when you're back online, and stay in sync across open tabs.
- **Forgotten timer recovery**: if a timer is left running overnight you pick
  the real end time; work is never deleted automatically.
- **Calendar**: monthly view with day details, manual entry, session editing
  with undo, salary calculator, and a day-by-day work report for any period,
  downloadable as PDF or Excel (with live formulas).
- **Leave**: mark a day or range as leave with a short reason. The days turn
  red on the calendar (click the reason to see it in full). It's only a
  marker: hours, salary and insights are unchanged, since a day without work
  already counts as absent.
- **Insights**: worked vs. expected hours, weekly trends, overtime, and
  start/end times.
- **Admin panel**: user timelogs, push notifications, admins, holidays and
  weekend policy, sign-up policy (allowed email domains,
  email verification) and an audit log of every change.
- **Accounts**: email verification and password reset by email (SMTP).
- **Time zones**: each user's own time zone decides what "today" is, both in
  the app and in the cron jobs.

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Prisma 7 + PostgreSQL ·
NextAuth v5 (credentials, JWT) · FullCalendar · SCSS · zod · nodemailer

## Getting started

Requirements: Node.js 20+, PostgreSQL 14+.

```bash
npm install
cp sample.env .env          # then fill in the values
npx prisma migrate deploy   # apply migrations
npm run dev                 # http://localhost:3100
```

Make an existing user an admin with `node scripts/promote-user.js you@example.com`
(`demote-user.js` does the reverse; `check-users.js` lists users).

### Environment variables

See [sample.env](sample.env) for the full list. The important ones:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `NEXTAUTH_SECRET` | Session signing secret (`openssl rand -base64 32`) |
| `CRON_SECRET` | Bearer token the external scheduler sends to `/api/cron/*` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Outgoing email. Without `SMTP_HOST`, emails are printed to the server log |
| `APP_URL` | Public URL used in email links (falls back to `NEXTAUTH_URL`) |
| `NEXT_PUBLIC_NOTIFICATION_*`, `NOTIFICATION_SECRET_KEY` | Push notifications (vibe-message) |

### Scheduled jobs

Call these with `Authorization: Bearer $CRON_SECRET`:

| Endpoint | Schedule | What it does |
| --- | --- | --- |
| `POST /api/cron/notify` | every minute | Progress, completion and custom push notifications (07:00–20:00 in each user's time zone) |
| `POST /api/cron/auto-stop` | hourly, e.g. `5 * * * *` | Stops timers still running at the end of the user's day (23:59 in their time zone) |
| `POST /api/cron/forgotten-timer-reminder` | hourly | Morning reminder (08:00–11:00 local) for users whose timer was auto-stopped |
| `POST /api/cron/sync-db` | optional | Copies prod data to a dev/backup database |

`?secret=` in the query string still works for `/api/cron/notify` but is
deprecated, because URLs end up in logs.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Development server on port 3100 |
| `npm run build` / `npm start` | Production build / server (standalone output) |
| `npm run lint` | ESLint |

## Project structure

```
prisma/              schema.prisma + migrations
public/              sw.js (offline cache + push), manifest, icons
src/app/             App Router pages and API routes (src/app/api)
src/components/      Shared UI (Navbar, ConfirmationModal, banners…)
src/hooks/           useWorkTimer (+ pure timerLogic), useDialog, useNow…
src/lib/             Server and shared helpers: time/timezone, validation,
                     auth, audit, email, offline queue, leave, insights
src/styles/          SCSS partials (base, components, layout, pages)
src/types/           Shared TypeScript types
```

## Deployment

See [deploy.md](deploy.md) (Docker Compose). After deploying a release that
contains new migrations, run `npx prisma migrate deploy`.

## License

MIT. See [LICENSE](LICENSE).
