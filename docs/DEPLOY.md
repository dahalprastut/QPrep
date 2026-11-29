# Deploying QPrep on Vercel + Supabase (free)

QPrep runs on two free services:

- **Vercel** runs the app (Next.js).
- **Supabase** holds the database (Postgres) and the uploaded books (Storage).

Nothing needs to be installed on a server. Budget about 30 minutes the first time.

Free-plan limits worth knowing (check the providers' pricing pages, they change):

- Supabase: 500 MB database, 1 GB file storage, 50 MB per file. A free project is **paused after a week without
  activity**; open the Supabase dashboard and press *Restore* if that happens.
- Vercel Hobby: for personal, non-commercial use. A request may run for at most 300 seconds, and request bodies are
  limited to 4.5 MB (books are therefore uploaded from the browser straight to Supabase Storage).

---

## 1. Supabase: create the project

1. Sign in at [supabase.com](https://supabase.com) and click **New project**.
2. Pick a name (`qprep`), set a **database password** (save it somewhere), and choose a region. Pick the same area
   you will pick for Vercel later, for example **East US (North Virginia)**. A database far from the app makes every
   page slow.
3. Wait until the project is ready (a minute or two).

### Collect five values

| Value | Where to find it |
|---|---|
| `DATABASE_URL` | Click **Connect** (top of the project page) → **ORMs** → **Prisma**. Copy the URL that uses port **6543** (transaction pooler). Replace `[YOUR-PASSWORD]` with your database password, and make sure it ends with `?pgbouncer=true&connection_limit=3`. |
| `DIRECT_URL` | Same dialog: the URL that uses port **5432** (session pooler). Replace the password. |
| `SUPABASE_URL` | **Project Settings → Data API** (or **API**): the project URL, `https://<project-ref>.supabase.co`. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Project Settings → API Keys**: the **secret** key (`sb_secret_…`), or the legacy **service_role** key. Keep it secret: it can read and write everything. |
| `SUPABASE_ANON_KEY` | Same page: the **publishable** key (`sb_publishable_…`), or the legacy **anon** key. It is meant to be public; the browser sends it when uploading a book. |

If your database password contains special characters such as `@`, `#` or `/`, the URLs break. Either choose a
password with only letters and numbers (**Project Settings → Database → Reset database password**), or URL-encode
those characters.

### Create the tables

On your own computer, in the project folder:

```bash
DATABASE_URL="<your DATABASE_URL>" DIRECT_URL="<your DIRECT_URL>" npx prisma db push
```

You should see "Your database is now in sync with your Prisma schema".

### Close the database to the public API

Supabase can expose tables through its own web API. QPrep doesn't use that, so switch it off for these tables.
Open **SQL Editor**, paste this and click **Run**:

```sql
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
```

The app connects as the database owner, which is not affected. Run this again after a schema change adds tables.

The storage bucket for uploads (`uploads`, private) is created automatically on the first upload.

---

## 2. Vercel: deploy the app

1. Sign in at [vercel.com](https://vercel.com) with GitHub and click **Add New → Project**.
2. Import the `QPrep` repository. Vercel detects Next.js; leave the build settings as they are.
3. Open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | from step 1 |
   | `DIRECT_URL` | from step 1 |
   | `SUPABASE_URL` | from step 1 |
   | `SUPABASE_SERVICE_ROLE_KEY` | from step 1 |
   | `SUPABASE_ANON_KEY` | from step 1 |
   | `APP_SECRET` | a long random string, e.g. the output of `openssl rand -hex 32`. Encrypts learners' API keys; never change it later. |
   | `CRON_SECRET` | another long random string. Protects the scheduled-tasks address. |
   | `ENABLE_TIME_TRAVEL` | `false` |
   | `VAPID_SUBJECT` | `mailto:you@example.com` (shown to push services) |

   Optional, to give every account free AI credit on your own key:

   | Name | Value |
   |---|---|
   | `LLM_PROVIDER` | `openai_compatible` |
   | `LLM_BASE_URL` | `https://api.deepseek.com` |
   | `LLM_API_KEY` | your key |
   | `LLM_MODEL_SMART` / `LLM_MODEL_FAST` | `deepseek-chat` |
   | `LLM_PRICE_IN` / `LLM_PRICE_OUT` | `0.28` / `0.42` (USD per million tokens) |
   | `LLM_FREE_CREDIT_USD` | `1.00` per account |
   | `LLM_BUDGET_USD` | the most you are willing to spend in total, e.g. `4.00` |

   Without these, the app runs with the offline question writer, and learners can still add their own key in
   **Settings → AI model**.
4. Click **Deploy**. When it finishes you get an address like `https://qprep-<something>.vercel.app`.
5. **Settings → Functions → Function Region**: choose the region closest to your Supabase region (for East US,
   *Washington, D.C. (iad1)*), then redeploy (**Deployments → ⋯ → Redeploy**).

Open the address, sign up, and try the demo book.

---

## 3. Scheduled tasks (reminders, day rollovers, finishing builds)

Vercel runs nothing between requests, so something has to call `https://<your-app>/api/cron/tick` every few
minutes. That call sends reminders, closes out finished days (streaks, missed tasks, new plans) and carries on any
quest that is still being built. `vercel.json` already asks Vercel to call it once a day, which is all the Hobby
plan allows. For proper reminders, let Supabase call it every 5 minutes:

In Supabase **SQL Editor**, replace the two placeholders and run:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'qprep-tick',
  '*/5 * * * *',
  $$
  select net.http_get(
    url := 'https://YOUR-APP.vercel.app/api/cron/tick',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
    timeout_milliseconds := 60000
  );
  $$
);
```

To check it works, open `https://YOUR-APP.vercel.app/api/cron/tick` in a browser: you should get
`{"error":"Unauthorized"}`, which means the address exists and is protected. In Supabase, **Integrations → Cron**
lists the job and its recent runs. To stop it: `select cron.unschedule('qprep-tick');`

(Supabase's dashboard can also create this job without SQL: **Integrations → Cron → Create job → HTTP request**.)

A quest's build also moves forward while its "Building your knowledge map" page is open, so the scheduled call is
only needed for builds you navigate away from.

---

## 4. Updating

- **Code:** push to GitHub; Vercel deploys `main` automatically.
- **Schema changes** (`prisma/schema.prisma`): run the `npx prisma db push` command from step 1 again, with the
  Supabase URLs, then deploy. Do this before the new code goes live.

## 5. Troubleshooting

- **Vercel logs:** project → **Logs** (or **Deployments → a deployment → Functions**).
- **"Can't reach database server":** check `DATABASE_URL` (port 6543, password, `?pgbouncer=true`), and that the
  Supabase project isn't paused.
- **Uploads fail:** check `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY`. Files over 50 MB are
  refused by the free plan.
- **Login doesn't stick:** the site must be opened over `https://` (the `.vercel.app` address is).
- **"APP_SECRET is not set":** add it in Vercel's environment variables and redeploy.
