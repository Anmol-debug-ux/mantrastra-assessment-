# MANTRASTRA – Team Assessment Portal

Private, production-grade examination, live monitoring, analytics, and team selection web application built with **Next.js (App Router + TypeScript)**, **Firebase Authentication & Cloud Firestore**, and **Vercel**.

Designed to evaluate team members across **Git & GitHub** and **Prompt Engineering** (6 prebuilt 30-minute quizzes, 180 original questions total) and provide data-based recommendations for selecting the best two eligible members.

---

## Architecture Overview

| Layer | Technology | Security / Design Role |
|---|---|---|
| Frontend | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, Recharts, Framer Motion, Lucide | Dark navy/blue/violet glassmorphic UI; zero distracting animations inside live exams |
| Auth | Firebase Authentication + server-side username resolution | Users sign in with usernames (`anmol che`, `amit che`, `janvi che`, + 4th slot). Auth emails & password verification happen server-side via Firebase Admin SDK + REST API, minting custom tokens for persisted client sessions |
| Database | Cloud Firestore | Strict defense-in-depth `firestore.rules` denying ALL direct client writes and isolating `questionKeys`, `usernames`, `userAuthMeta`, and `rateLimits` |
| Privileged Backend | Next.js Route Handlers (`/api/**`) + `firebase-admin` | Works on **Firebase Spark (free) tier** (no Blaze plan required for Cloud Functions!) while keeping all Admin SDK keys exclusively server-side on Vercel |
| Real-time Sync | Firestore `onSnapshot` listeners (+ auto-sync fallback) | Powers Admin Live Monitoring, Member Schedules, and Notifications |
| Deployment | Vercel | Security headers in `vercel.json`, `no-store` on all API routes, env-based config |

### Firestore Collections & Isolation

- `users/{uid}` — Role, slot number (1–4), active flag, `mustChangePassword` (owner/admin read only; no client writes).
- `usernames/{docKey}` — **Denied to all clients.** Server-side username → UID mapping.
- `userAuthMeta/{uid}` — **Denied to all clients.** Keeps mapped auth emails private.
- `quizzes/{quizId}` — Quiz catalog (admin read only; members see assigned quizzes through schedules).
- `questions/{questionId}` — Exam-safe questions (NO answers or explanations; delivered by API only after an eligible exam starts).
- `questionKeys/{questionId}` — **Denied to all clients.** Isolated correct answers, explanations, and source URLs.
- `schedules/{scheduleId}` — Non-draft assigned schedules readable by eligible members.
- `attempts/{attemptId}` — Progress metadata & server-anchored timestamps (NO scores or keys).
- `attemptResponses/{attemptId}` — Autosaved selections & per-question active time tracking.
- `results/{resultId}` — Strictly enforced by `firestore.rules`: members can ONLY read when `uid == request.auth.uid && released == true`.
- `notifications`, `rescheduleHistory`, `auditLogs`, `settings`, `passwordRecoveryRequests`, `rateLimits`.

---

## Prebuilt Question Bank (180 Questions)

All six 30-minute quizzes are preloaded (`10 easy`, `12 medium`, `8 hard` = `30 questions`, `30 marks` each):

1. **Git Quiz 01** — Git and GitHub Fundamentals (`git-quiz-01`)
2. **Git Quiz 02** — Git and GitHub Collaboration (`git-quiz-02`)
3. **Git Quiz 03** — Advanced Git and Project Management (`git-quiz-03`)
4. **Prompt Engineering Quiz 01** — Fundamentals (`prompt-quiz-01`)
5. **Prompt Engineering Quiz 02** — Advanced Techniques (`prompt-quiz-02`)
6. **Prompt Engineering Quiz 03** — Agentic AI & Practical Prompting (`prompt-quiz-03`)

Sources referenced include official Git documentation (`git-scm.com`), official GitHub Docs (`docs.github.com`), Conventional Commits, Google Gemini API prompting/structured-output/function-calling docs (`ai.google.dev`), Google Cloud Agentic AI & ADK docs, and OWASP LLM Top 10.

---

## Step-by-Step Firebase & Vercel Deployment Guide

### 1. Create a Firebase Project
1. Go to [Firebase Console](https://console.firebase.google.com/) and create a new project.
2. Disable public sign-ups in **Authentication → Sign-in method**:
   - Enable **Email/Password** provider ONLY (keep all others off).
   - Under **Authentication → Settings → User actions**, uncheck **Enable create (sign-up)** if desired (all accounts are provisioned via Admin SDK).
3. Create **Cloud Firestore Database** in **Production mode** in a region close to your team (e.g., `asia-south1`).

### 2. Deploy Firestore Security Rules & Indexes
Install Firebase CLI (`npm i -g firebase-tools`), login, and deploy:
```bash
firebase login
firebase use --add   # select your Firebase project
firebase deploy --only firestore:rules,firestore:indexes
```

### 3. Generate Credentials (NEVER Commit Them!)
- **Client Web Config**: Firebase Console → Project Settings → General → Add Web App → copy `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.
- **Admin Service Account**: Firebase Console → Project Settings → Service Accounts → **Generate new private key**. Copy `project_id`, `client_email`, and `private_key` (escape newlines as `\n` on a single line for `.env.local` and Vercel).

### 4. Configure `.env.local` & Provision Initial Accounts
Copy `.env.example` to `.env.local` and populate all Firebase client & admin variables plus temporary initial passwords:
- `INITIAL_ADMIN_PASSWORD` (for **Anmol Che**, username `anmol che`)
- `INITIAL_MEMBER_1_PASSWORD` (for **Amit Che**, username `amit che`)
- `INITIAL_MEMBER_2_PASSWORD` (for **Janvi Che**, username `janvi che`)

Then run:
```bash
npm install
npm run provision
```
This script:
1. Seeds all **6 prebuilt quizzes & 180 questions** (splitting `questions` and server-only `questionKeys`).
2. Initializes portal settings (default 4 active slots, 50% Git / 50% Prompt weighting).
3. Creates the initial 3 Firebase Auth accounts with custom role claims (`admin` strictly for Anmol Che, `member` for Amit & Janvi), leaving Slot #4 open for the admin to provision from **Admin → Team Members**.

**Important:** Remove `INITIAL_*_PASSWORD` values from `.env.local` immediately after provisioning.

### 5. Deploy to Vercel
1. Push this repository to a **private** GitHub repository (confirm `.env.local` and any service-account JSONs are gitignored).
2. Go to [Vercel](https://vercel.com/) → **New Project** → import your repo.
3. Under **Environment Variables**, add:
   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`
   - `FIREBASE_ADMIN_PROJECT_ID`
   - `FIREBASE_ADMIN_CLIENT_EMAIL`
   - `FIREBASE_ADMIN_PRIVATE_KEY` (literal `\n` escapes)
   - `AUTH_EMAIL_DOMAIN` (`mantrastra.internal`)
4. Do **NOT** set `ENABLE_LOCAL_TEST_STORE` in Vercel (it is also forcibly ignored whenever `NODE_ENV=production`).
5. Click **Deploy**.
6. In Firebase Console → Authentication → Settings → **Authorized domains**, add your deployed `*.vercel.app` domain (and custom domain if used).

---

## Verification & Testing Commands

```bash
npm test          # Domain logic, 180-question bank integrity, ranking & Firestore rules assertions
npm run typecheck # Strict TypeScript check
npm run lint      # ESLint check
npm run build     # Production Next.js build
```

### Production Security Verification Checklist
- [ ] Admin Anmol Che signs in via **Admin Login** and accesses `/admin`.
- [ ] Members Amit Che & Janvi Che are rejected from **Admin Login** and redirected from `/admin` to `/dashboard`.
- [ ] Wrong passwords and unknown usernames show identical generic error messages.
- [ ] Admin creates the 4th team member account in **Team Members** and verifies slot usage hits `4/4`.
- [ ] Quiz remains invisible to members while `draft`, shows countdown before `startAt`, enables `Start Quiz` during live window, and blocks after `endAt`.
- [ ] Refreshing mid-exam preserves answers, question order, option order, and server remaining time (changing device clock grants ZERO extra time).
- [ ] Submitting displays `"QUIZ SUBMITTED SUCCESSFULLY"` and `"Results will be announced soon."` with zero score/key leakage.
- [ ] Requesting `/api/member/results/<otherId>` or an unreleased `<ownId>` returns `403`.
- [ ] Direct Firestore client read of `questionKeys/*`, `usernames/*`, or unreleased `results/*` is denied.
- [ ] Admin releases results individually or in batch; member sees full breakdown, topic accuracy, strengths, weaknesses, and recommendations.
- [ ] Rankings exclude incomplete assessments from official ranks and clearly list missing quizzes.

---

## Optional Development/QA Mode

For isolated local UI testing prior to connecting Firebase keys, you may temporarily set `ENABLE_LOCAL_TEST_STORE=true` alongside `INITIAL_*_PASSWORD` variables in a local `.env.local` and run `npm run dev`. A **QA Mode** badge is prominently shown, passwords are `scrypt`-hashed, and this adapter is strictly blocked whenever `NODE_ENV=production`.
