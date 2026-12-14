# MEDICARE AI – Production deployment (Vercel + Render + GitHub CI)

## Why /chat and /symptom-checker were broken

1. **No API URL in production.** Almost every page calls relative URLs such as `/api/ai/chat`.
   `client/.env` (with `localhost`) is git-ignored, so Vercel built the app with an empty
   `VITE_API_URL`. The browser therefore called `https://medicare-ai-gules.vercel.app/api/...`,
   and the old catch-all rewrite in `vercel.json` answered with `index.html` instead of JSON.
2. **Cross-site cookies.** `/symptom-checker` needs the `patientToken` cookie. A cookie set by
   `*.onrender.com` and used from `*.vercel.app` is a third-party cookie: it needs
   `Secure; SameSite=None` (only set when `NODE_ENV=production`, which the Docker image never
   set) and is blocked by Safari and by Chrome privacy settings anyway.

## What was changed

| File | Change |
|------|--------|
| `client/vercel.json` | Proxies `/api/*` and `/uploads/*` to Render, then SPA fallback. Browser only talks to Vercel → first-party cookies, no CORS problems. |
| `server/Dockerfile` | `ENV NODE_ENV=production` so cookies are `Secure` + `SameSite=None`. |
| `server/server.js` | `app.set("trust proxy", 1)` (Render sits behind a proxy). |
| `server/src/services/ai.service.js` | Clear error if `GEMINI_API_KEY` missing, `GEMINI_MODEL` env override, tolerant JSON parsing. |
| `client/src/main.jsx`, `client/src/axios.js` | 90 s timeout (Render free tier cold start ≈ 50 s). |
| `render.yaml` | Render blueprint (Docker, health check `/api/health`). |
| `.github/workflows/ci.yml` | Optional `deploy-render` job (deploy hook). |
| `client/src/api/axios.js` | Removed (empty, unused file). |

## Step-by-step

### 0. Rotate secrets first
The zip you shared contained real `.env` files (Mongo URI, JWT secret, Gemini key, Google OAuth).
Treat them as leaked: rotate the Gemini key, Google client secret/refresh token, MongoDB
password and `JWT_TOKEN_SECRET`. Never commit `.env` (it is already in `.gitignore`).

### 1. Backend on Render
1. Render → **New → Web Service** → connect the GitHub repo (or **Blueprint** and pick `render.yaml`).
2. Runtime **Docker**, Root directory `server`, Dockerfile path `./Dockerfile`
   (Blueprint: already configured).
3. Health check path: `/api/health`.
4. Environment variables:

   | Key | Value |
   |-----|-------|
   | `NODE_ENV` | `production` |
   | `PORT` | `5000` |
   | `MONGO_URI` | your Atlas URI (Atlas → Network Access: allow `0.0.0.0/0`) |
   | `JWT_TOKEN_SECRET` | long random string |
   | `GEMINI_API_KEY` | key from https://aistudio.google.com/apikey |
   | `CORS_ORIGINS` | `https://medicare-ai-gules.vercel.app` |
   | `BREVO_API_KEY` | Brevo API key (`xkeysib-...`) for emails |
   | `EMAIL_FROM` | sender address verified in Brevo |
   | `EMAIL_FROM_NAME` (optional) | `MEDCARE AI` |
   | `GEMINI_MODEL` (optional) | e.g. `gemini-2.5-flash` if the default model is unavailable for your key |

5. Deploy, then open `https://<service>.onrender.com/api/health` → must return
   `{"success":true,"status":"healthy","database":"connected"}`.

### 2. Frontend on Vercel
1. Edit `client/vercel.json` and replace **both** `YOUR-RENDER-SERVICE.onrender.com`
   with your real Render hostname (no trailing slash).
2. Vercel project settings: **Root Directory = `client`**, Framework **Vite**,
   build `npm run build`, output `dist`.
3. **Do not set `VITE_API_URL`** (leave it empty/unset). Redeploy with
   *Redeploy → clear build cache*.
4. Test: `https://medicare-ai-gules.vercel.app/api/health` must show the JSON from Render
   (if you see the website's HTML, the rewrite is wrong).

### 3. GitHub CI/CD
* Vercel and Render both auto-deploy on every push to `main`.
* The existing workflow runs lint, build, tests and Docker checks first. To make Render deploy
  only after CI passes: Render service → Settings → **Auto-Deploy: Off**, copy the
  **Deploy Hook URL**, and add it as GitHub secret `RENDER_DEPLOY_HOOK_URL`.

### 4. Verify
1. `/chat`: send a message → AI reply (no login needed).
2. `/login` as a patient → `/symptom-checker` → submit symptoms → structured result.
3. Browser DevTools → Network: requests go to `medicare-ai-gules.vercel.app/api/...`
   with `200` and `application/json`.

## Troubleshooting

| Symptom | Cause / fix |
|---------|-------------|
| `/api/...` returns HTML | `vercel.json` placeholder not replaced, or Vercel Root Directory isn't `client`. |
| First request very slow / timeout | Render free tier is waking up (~50 s). Upgrade plan or ping `/api/health` every 10 min (UptimeRobot). |
| Chat says "GEMINI_API_KEY is not configured" | Add the env var on Render and redeploy. |
| Chat says model not found / 404 | Set `GEMINI_MODEL` on Render to a model your key supports. |
| Symptom checker redirects to `/login` | Not logged in as **patient** (doctor/admin sessions don't work), or the proxy isn't active. |
| `Blocked CORS origin` in Render logs | Only if you set `VITE_API_URL`; add that exact origin to `CORS_ORIGINS`. |
| Mongo connection failed | Atlas Network Access must allow Render's IPs (`0.0.0.0/0`). |

> Note: the app's MongoDB transactions (room booking) need a **replica set**; MongoDB Atlas
> provides this by default.
