# Gamif.AI repository instructions

## Project summary

Gamif.AI is a full-stack gamified personal-development application inspired by
Solo Leveling. Users define goals, receive AI-generated tasks, log completed
activities, earn XP and shards, build Strength/Intelligence/Charisma attributes,
and spend shards on rewards.

## Runtime and commands

- Use Node.js 22 LTS.
- Install dependencies with `npm ci`.
- Run the frontend and API together with `npm run dev:full`.
- Frontend: `http://localhost:5173`
- API: `http://localhost:3001`
- Health check: `http://localhost:3001/api/health`
- Build: `npm run build`
- Lint: `npm run lint`
- E2E tests: `npm run test:e2e`

`npm run start` is for the already-built production server in `build/`; it is
not the local development command.

## Local environment

The committed `.env.development` already provides:

```dotenv
VITE_API_BASE_URL=http://localhost:3001/api
STORAGE_MODE=file
```

File storage needs no database credentials and persists users/sessions under
`data/`. Use `.env` only for local secrets and never commit it.

| Variable | Needed for |
| --- | --- |
| `AZURE_OPENAI_API_KEY` | Calibration intake, AI task generation, and daily activity analysis |
| `ACS_CONNECTION_STRING` | Registration and password-reset OTP email delivery |
| `ACS_SENDER_ADDRESS` | Registration and password-reset OTP sender |
| `COSMOS_ENDPOINT`, `COSMOS_KEY`, `COSMOS_DATABASE` | `cosmos` or `migration` storage modes only |

No Azure credentials are required for file storage, health checks, login with
an existing account, manual task/shop operations, XP/shard updates, inventory,
or logout.

The Azure OpenAI endpoint, deployments, models, and API version are currently
defined in `src/server/config/aiConfigs.ts`; the API key comes from the
environment. Deployments are role-based: `gamif-brain` (gpt-6-sol) handles
judgment such as activity extraction and calibration extraction, and
`gamif-fast` (gpt-6-luna) handles task generation and calibration questions.
Both are reasoning models, so requests use `max_completion_tokens` and
`reasoning_effort` instead of `max_tokens` and `temperature`. The older
`daily-task-agent` and `gpt-4o` deployments remain in Azure for the deployed
production app until this change ships.

## Local test account

`tests/e2e/globalSetup.ts` seeds this file-storage account:

```text
Email: tour-test@example.com
Password: TourTest123!
```

Run the E2E suite to recreate it automatically. The account has completed
profile/goals data and sample tasks. It is test data only.

The visible registration UI uses email OTP:

1. Submit username, email, and password to `/api/auth/send-otp`.
2. Azure Communication Services emails a six-digit code.
3. Submit the code to `/api/auth/verify-otp`.
4. The backend creates the user and session.

`POST /api/register` is a credential-free legacy API registration route, but
the current UI does not call it.

## Application flow

The primary UI flow is state-based in `src/App.tsx`, not URL-based:

```text
Authentication -> Profile setup -> Goals setup -> Dashboard
```

1. **Authentication**
   - Login restores a backend session ID from local storage.
   - Registration and password reset use ACS email OTP.
   - Logout removes the backend session and clears local state.
2. **Profile setup**
   - Requires player name and a valid date of birth.
   - Time of birth is optional and defaults to midnight.
3. **Goals setup**
   - Requires at least 50 characters of long-term goals.
   - Goals persist even if AI generation fails; AI errors are non-fatal here.
4. **Rewards calibration**
   - The dashboard is overlaid by `IntakeCalibration` until the user has a
     personal reward catalog.
   - AI generates intake cards, extracts structured answers, and the server
     builds/persists the catalog.
5. **Dashboard**
   - Profile: level, XP distribution, shards, streaks, activity heatmap, and
     time-alive display.
   - Tasks: AI or user-created tasks grouped into Strength, Intelligence, and
     Charisma; tasks can be added, edited, deleted, and refreshed.
   - Daily activity: AI extracts activities, applies catalog reward rates, and
     stores unclaimed rewards/history.
   - Reward claim: applies XP by attribute, streak-based shard multipliers,
     level-up calculation, and clears claimed rewards.
   - Shop: users create wishlist rewards and buy them with shards.
   - Inventory: purchased key, regular, and consumable items; consumables can
     be used and removed.
   - First dashboard visit launches a 13-step tour stored per user in
     `localStorage`.

## Architecture

- Frontend: React 19, TypeScript, Vite, Context API.
- Backend: Express 5 in `server.ts`, with all API routes under `/api`.
- Client API services: `src/client/services/`.
- Backend routes: `src/server/routes/`.
- AI prompts/services: `src/server/prompts/` and `src/server/services/`.
- Shared contracts: `src/shared/types/`.
- Storage repository factory: `src/server/db/index.ts`.
- File, Cosmos, and lazy migration storage modes share repository interfaces,
  so route handlers should use `dataOperations` rather than concrete storage.

Level is derived from total XP and must not be stored. The XP requirement is
`100 + floor((level - 1) / 10) * 50`. Streaks use soft decay and affect shard
multipliers. Preserve these central utilities rather than duplicating formulas.

## Main API groups

- Auth: `/api/register`, `/api/login`, `/api/logout`, `/api/auth/*`
- User/session: `/api/user/session/:sessionId`, `/api/user/:userId`
- Tasks: `/api/user/tasks/*`
- Shop/inventory: `/api/user/shop/*`, `/api/user/inventory/use`
- Game stats: `/api/user/experience`, `/api/user/shards`
- AI: `/api/ai/generate-tasks`, `/api/ai/analyze-activity`
- Calibration: `/api/ai/intake/*`
- In-app bug/feature reports: `POST /api/feedback` (emailed through ACS)
- Design feedback: `POST /api/design-feedback`, `GET /api/design-feedback`

## Design prototypes and feedback

- `docs/mockups/reward-engine-v3.html` is a clickable prototype of the
  reward-engine redesign. With `npm run dev:full` running, open
  `http://localhost:5173/docs/mockups/reward-engine-v3.html`.
- Its 💬 Feedback button posts to `/api/design-feedback`, which appends entries to
  `data/design-feedback.json` (independent of `STORAGE_MODE`). Each entry records
  the step, example user and, optionally, the element the reviewer pointed at.
- To review feedback, read `data/design-feedback.json`, then set each entry's
  `status` (`new`, `discussing`, `fixed`, `later` or `wontfix`) and an
  optional `reply`. The prototype's "Your feedback" tab shows both to the
  reviewer.
- Routines added inside the prototype are stored only in that browser's
  `localStorage`; "Reset mockup" clears them.

## Validation guidance

- Prefer the smallest targeted check, then run `npm run build`.
- E2E configuration starts `npm run dev:full` and waits for the API health
  endpoint before testing.
- The existing Playwright coverage focuses on the first-time onboarding tour
  for desktop and mobile Chromium.
- Never commit `.env`, generated `data/users.json`, `data/sessions.json`,
  `data/design-feedback.json`, `node_modules`, or Playwright output.

## Local audit note

On 2026-09-15, Node.js 22.23.2 and a transferred `node_modules` archive were
used to launch the frontend and file-mode API successfully. Health, account
registration/login, profile and goals updates, task CRUD, XP, shards, shop,
inventory consumption, logout, and session invalidation were exercised
successfully.

The transferred dependency archive omitted `@azure/communication-email`,
`@azure/cosmos`, and `@playwright/test`. File-mode startup remains available
because Cosmos and email integrations are loaded only when those features are
used. OTP email, Cosmos storage, full production builds, and Playwright tests
still require those packages. The Dev Box currently rejects npm registry
tarball TLS connections, so obtain the missing packages through an IT-approved
registry or a complete dependency transfer.
