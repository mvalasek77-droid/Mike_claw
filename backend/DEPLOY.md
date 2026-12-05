# Deploying the CodeGenie backend

The iOS app is only a **client**. When someone taps *Build*, the app sends
the request to this backend — the "Genie Swarm" — which runs the AI agents
that write the app's source. **Until this backend is deployed and reachable,
no build can run**: the app shows "couldn't reach the build service", gets
stuck at 5%, or cycles "Reconnecting…". Deploy it once; every user's build
then just works.

> This is the operator's job (you), done once. Your users never touch any of
> this.

---

## What this service is (and isn't)

- A plain **Python / FastAPI** web service. No macOS, no Xcode, no Apple
  toolchain — it only generates source code and streams progress.
- The actual iOS compile/archive/submit still happens later in **Xcode on a
  Mac**, guided by the app. This backend does not build `.ipa`s.
- **Holds no secrets.** Each user sends *their own* Anthropic/OpenAI key with
  every request, over TLS, used only for that build and never stored. So there
  is nothing sensitive to configure on the host.

### One hard constraint: a single always-on instance

The service keeps each build's progress, files, and live event stream **in
process memory**. That means:

- **Exactly one instance / one worker.** A second replica or worker would run
  jobs the first can't see, and a `/stream` request could land on the wrong
  process and show nothing.
- **It must stay awake.** A host that sleeps on idle and cold-starts will drop
  the live build stream mid-build. Don't use a sleep-on-idle free tier for
  this (see *Hosting & cost* below).

Scale by giving the one instance more CPU/RAM, not by adding
workers/replicas — until job state is moved to a shared store.

---

## Prerequisites

- The repo checked out (this `backend/` folder).
- An account on a container host (Fly.io recommended — config is included).
- Nothing else. No API keys, no env vars.

The repo already contains everything needed to deploy:

| File | Purpose |
|------|---------|
| `backend/Dockerfile` | Portable container (Fly, Render, Railway, Cloud Run). |
| `backend/fly.toml` | Fly.io deploy: one always-on machine, health check. |
| `backend/.dockerignore` | Keeps the image small. |
| `render.yaml` (repo root) | Render blueprint alternative. |

---

## Option A — Fly.io (recommended)

1. Install the CLI: <https://fly.io/docs/flyctl/install>
2. Sign in: `fly auth signup` (or `fly auth login`).
3. From this folder:
   ```bash
   cd backend
   fly launch --copy-config --no-deploy --name codegenie-swarm
   fly deploy
   ```
4. Your address is **`https://codegenie-swarm.fly.dev`**.
   - Fly app names are global. If `codegenie-swarm` is taken, pick another
     name at launch — your URL becomes `https://<that-name>.fly.dev`, and you
     must update the app to match (see *Point the app at it*).
5. Keep it to one machine:
   ```bash
   fly scale count 1
   ```

Verify:
```bash
curl https://codegenie-swarm.fly.dev/api/coding/swarm/health
# expected: {"ok":true,"active_jobs":0}
```

## Option B — Render

1. Create an account at <https://render.com> and connect this GitHub repo.
2. **New → Blueprint**, pick the repo. Render reads `render.yaml` and creates
   the service. Click **Apply**.
3. Render gives you a URL like `https://codegenie-swarm.onrender.com`.

> Use the **Starter** plan (always-on), not Free — the free tier sleeps and
> cold-starts, which breaks the live build stream. `render.yaml` already pins
> Starter for this reason.

## Option C — any container host (Docker)

```bash
cd backend
docker build -t codegenie-swarm .
docker run -p 8000:8000 codegenie-swarm
# serves on http://localhost:8000, health at /api/coding/swarm/health
```
Point it at a public HTTPS address via your host of choice. The container
listens on `$PORT` (default 8000) and needs no env vars.

---

## Point the app at it

The app ships pointing at `https://codegenie-swarm.fly.dev`. If your deployed
URL differs, update it in **two** places and rebuild the app:

- `ios/CodeGenie/Services/Credentials.swift` → `backendURL` default
- `ios/CodeGenie/Features/Settings/SettingsView.swift` → `defaultBackendURL`

(Power users can also override the address at runtime in the app under
**Settings → Power user mode → Build server**, but the shipped default should
be correct so ordinary users never have to.)

---

## Optional: lock the API behind a token

The API is open by default. That's usually fine — a caller still needs *their
own* LLM key to spend anything, and there's per-IP rate limiting — but to
restrict it:

1. Set `CODEGENIE_API_TOKEN=<some-secret>` in the host's environment
   (Fly: `fly secrets set CODEGENIE_API_TOKEN=…`; Render: dashboard env vars).
2. Enter the same token in the app under **Settings → Power user mode →
   Build server** (it is sent as `Authorization: Bearer …`).

The health endpoint stays open either way.

> Do **not** set `CODEGENIE_ALLOW_SERVER_KEY=1` unless you intend to pay every
> caller's LLM bill from a key you put on the server. Left unset, the server
> refuses keyless requests, which is what keeps BYOK honest.

---

## Hosting & cost (as of late 2026)

There is no reliable **always-on free** tier that suits a stateful,
SSE-streaming service:

- **Fly.io** — needs a card; usage is cheap (often a few dollars/month at this
  size). Recommended.
- **Render** — Starter (~$7/mo) is always-on. The free tier sleeps and
  cold-starts; don't use it here.
- **Railway** — works within a small monthly credit, then paid.
- **Koyeb** — free tier has largely closed to new users.
- **Oracle Cloud Always Free VM** — genuinely free and always-on, but you
  administer a real VPS (install Docker, run the container, open the port).
  The most setup, the only $0 always-on option.

---

## Troubleshooting

| Symptom in the app | Likely cause | Fix |
|---|---|---|
| "Couldn't reach the build service" on tapping Build | Backend not deployed / wrong address | Deploy; confirm the health check; check the app's address matches the URL. |
| "Reconnecting (n/10)…" then a failure | Stream can't reach the host | Same as above — the host isn't answering at that address. |
| Stuck at "Planning… 5%" | Was a subscribe race (fixed); if it recurs *with* a live backend, the job is erroring after "planning" | Check server logs: `fly logs` (or the host's log view). |
| 401 on build | No LLM key sent | The user adds their Anthropic/OpenAI key in the app's Settings. |

Health check for any host:
```bash
curl https://<your-host>/api/coding/swarm/health   # {"ok":true,...}
```
