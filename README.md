# Walt Academy Portal — Backend + Dashboard

A standalone school management system for Walt Academy of Excellence: admin,
teacher, parent and student logins, with students, classes, attendance,
academic results, fee invoices/payments and notices. This is independent of
HAES — its own database, its own logins, its own code.

## What it is

- **Backend:** Node.js + Express + SQLite (file-based database, no separate
  database server to install).
- **Frontend:** a plain HTML/CSS/JS dashboard served by the same backend, so
  there's nothing extra to deploy.
- **Roles:** `admin`, `teacher`, `parent`, `student` — each sees only what
  they should (a parent only sees their own children's records, a teacher
  only sees students in classes assigned to them, etc).

## 1. Run it on your computer

You'll need [Node.js](https://nodejs.org) 18 or newer installed.

```bash
cd walt-academy-backend
npm install
cp .env.example .env
```

Open `.env` and set:
- `JWT_SECRET` — any long random string (this signs login sessions).
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — the first admin account's login.

Then start it:

```bash
npm start
```

Open **http://localhost:4000** in your browser and log in with the admin
email/password you set in `.env`. From there, go to **Accounts** to create
teacher, parent and student logins, and **Students** to enrol learners and
assign them to classes.

The database is a single file at `data/walt.db` — back it up regularly.

## 2. Put it online (so staff/parents can reach it from anywhere)

This app needs a server that stays running (not just static file hosting),
so Netlify/Vercel's free static hosting won't run it as-is. Easiest free/cheap
options that support a persistent Node server + file-based SQLite:

- **[Render.com](https://render.com)** — create a new "Web Service", point it
  at this folder (or a GitHub repo containing it), build command `npm
  install`, start command `npm start`. Add a free persistent disk mounted at
  `/opt/render/project/src/data` so the database survives restarts. Set the
  `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` environment variables in
  Render's dashboard.
- **[Railway.app](https://railway.app)** — similar: new project from this
  folder/repo, it auto-detects Node, add a volume for `/app/data`, set the
  same environment variables.
- A basic **VPS** (DigitalOcean, Linode, etc.) also works well — install
  Node, copy the folder up, run with `pm2` or a systemd service so it
  restarts automatically.

Once deployed, you'll have a URL like `https://walt-portal.onrender.com`.
Update the "Student Portal" button on the public website to point there
instead of HAES (see the note left in `index.html`'s `PORTAL_URL` constant).

## 3. Connect the public website

On the school website (`index.html`), the old link to
`https://haes-v1.vercel.app` has been removed. Set the `PORTAL_URL` constant
near the top of that file's script to your new deployed URL, and the
"Student Portal" button/menu link will go straight to this new system.

## API summary

All endpoints are under `/api` and (except `/api/auth/login`) require
`Authorization: Bearer <token>` from login.

| Area        | Endpoints |
|-------------|-----------|
| Auth        | `POST /auth/login`, `GET /auth/me` |
| Users       | `GET/POST /users` (admin), `PUT /users/:id/password` (admin), `PUT /users/me/password` |
| Classes     | `GET /classes`, `POST /classes` (admin) |
| Students    | `GET/POST/PUT/DELETE /students` (scoped by role) |
| Fees        | `GET /fees/student/:id`, `POST /fees` (admin), `POST /fees/:id/payments` (admin) |
| Attendance  | `GET /attendance/student/:id`, `POST /attendance` (teacher/admin) |
| Results     | `GET /results/student/:id`, `POST /results` (teacher/admin) |
| Notices     | `GET/POST /notices` (role-scoped audience), `DELETE /notices/:id` (admin) |

## Security notes before going live

- Change `ADMIN_PASSWORD` immediately after first login (use My Account →
  Change Password, or create a new admin and delete the seed one).
- Use a strong, random `JWT_SECRET` in production.
- Put the deployed site behind HTTPS (Render/Railway do this automatically).
- Back up `data/walt.db` on a schedule.


---

## Fee management (added Dec 2026) — 2026 and 2027

Admin > **Fees** now has ten tabs, replacing the old one-invoice-per-term screen:

| Tab | What it does |
|---|---|
| Dashboard | Collected vs due per term, by class, biggest balances |
| Collection | The Term 1/2/3 collection sheet (same columns as the Excel sheet), filters, CSV export, **+ Pay** button |
| Receipts | Record payments (auto receipt numbers `R2027-0001`), print, void with reason |
| Balances | Full-year arrears per learner, CSV export, WhatsApp reminder link to the parent |
| Fee Structure | Fees per class, per term, per year; copy between terms/years |
| Transport | Routes, vehicle, driver, seats, fees per term per year |
| Learner Profiles | Per-year class, fee factor (sponsorship), boarding, weekend, route, discount, opening balance, parent contacts, status |
| Year Setup | Checklist, add current learners to a year, or start a new year from the last one (promotes classes, carries balances) |
| Import | Load learners and already-collected payments from CSV (e.g. saved from your Excel sheets) |
| Settings | School name, Paybill/Till, bank, term dates |

Parents and students see **Fees** as a statement (per year) with receipts they can print.

### How fees are calculated (same as the Excel workbook)
- Item fee = class fee for that term x **fee factor** (1 = full, 0.5 = half, 0 = sponsored). Weekend tuition and accommodation only if flagged. Transport is not multiplied by the factor.
- Term due = balance b/f + fees + transport - discount. Outstanding = due - receipts. Next term's b/f = this term's outstanding.
- Term 1 b/f = the opening balance if you typed one, otherwise **last year's closing balance carries forward automatically**.
- Voided receipts stay on record but stop counting.

### Setting up 2026 and 2027
1. Fees > Settings: school details and Paybill.
2. Fee Structure + Transport: enter fees for each term of 2026 and 2027.
3. Year Setup: for **2026** use *Add current learners* (or Import your Excel data); for **2027** use *Start from a previous year*.
4. Import the 2026 payments (CSV with `admission_no, payment1..payment6` per term) so 2026 balances carry into 2027.

New database tables are created automatically on first start; nothing existing is deleted. The old `/api/fees` invoice endpoints are untouched. API for the new module is under `/api/finance`.

### Website + portal in one deployment
- Public school website: `/` (file `public/index.html`)
- Portal login and dashboard: `/portal/` (files in `public/portal/`)
- The website's **Student Portal** buttons already point to `/portal/`. If you host the website somewhere else, change `PORTAL_URL` near the bottom of `public/index.html` to the full portal address.
