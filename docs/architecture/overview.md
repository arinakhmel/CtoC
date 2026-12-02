# CtoC: Technical Solution Overview

A 10-minute introduction for a new team member. Every decision here comes from an ADR in `docs/adr/` (cited as ADR-NNNN), and every requirement from `docs/analysis/requirements-digest.md` (BR-, NFR-, G-, A- ids) or `docs/requirements.md` (US-xx).

> **Naming note.** The design brief called the project "DevMatch" and asked for state machines for "Project, Role, Application". This repository is **CtoC**. The terms are mapped as follows:
> - **Project → Task.** The customer's micro-task.
> - **Role → Student role.** Granted through student-status verification. It is the only role that changes state.
> - **Application → Application** (Відгук).
>
> See Open question OQ-01.

Companion documents:
- [`domain-model.md`](domain-model.md): entities, constraints, invariants, state machines.
- [`api.md`](api.md): the HTTP contract and error codes.
- [`data-model.md`](data-model.md): tables, constraints, indexes.
- [`system.html`](system.html): the same system as one visual page.
- [`risks.md`](risks.md), [`integrations.md`](integrations.md).

---

## 1. What the system does, in one paragraph

CtoC is a micro-task marketplace for **beginner students only**.

1. A **customer** (small business) posts a task with a **fixed price** (no bidding).
2. A **moderator** publishes it after checking it is not homework.
3. **Verified students** apply.
4. The customer picks one executor and **reserves the full price** (simulated escrow in the MVP).
5. The student delivers files.
6. The customer accepts the result or returns it with a comment.
7. On acceptance, the student's balance is credited with the price minus commission, and the profile gets an immutable experience record «Підтверджено платформою CtoC».

---

## 2. C4 level 1: system context

```mermaid
flowchart LR
    visitor["Visitor<br/>(anonymous)"]
    student["Student<br/>(verified beginner)"]
    customer["Customer<br/>(small business)"]
    moderator["Moderator<br/>(platform team)"]
    employer["Employer<br/>(outside the platform)"]

    ctoc["CtoC platform<br/>web app + API<br/>(ADR-0001, ADR-0002)"]

    smtp["SMTP provider<br/>real integration, hosted only"]
    pay["Payment provider<br/>NOT integrated: simulated port"]
    host["Hosting platform<br/>platform only, no API"]
    domains["University domain list<br/>static data we maintain"]

    visitor -- "reads public pages (US-01…05)" --> ctoc
    student -- "verifies, applies, delivers, withdraws" --> ctoc
    customer -- "posts tasks, reserves funds, accepts" --> ctoc
    moderator -- "moderates documents and tasks, settles" --> ctoc
    employer -. "opens a public profile link (US-38)" .-> ctoc

    ctoc -- "confirmation emails (SMTP)" --> smtp
    ctoc -. "PaymentProvider port (future)" .-> pay
    ctoc -- "runs on (optional, ADR-0009)" --> host
    domains -- "seeded into allow-list (BR-01)" --> ctoc
```

### Real integrations versus links and formats

| External thing | What it is for us | Kind |
|---|---|---|
| SMTP provider | Sends confirmation emails, only on a hosted demo. Locally the email goes to the console and a dev outbox page (ADR-0006). | **Real integration** (SMTP), optional |
| Payment provider | Nothing in the MVP. `PaymentProvider` has a simulated implementation (ADR-0007). | **Not integrated.** An interface only. |
| Hosting platform | Runs one Node process (ADR-0009). We use only environment variables and `/healthz`. | **Platform**, no API calls |
| University domain list | Allowed email domains (BR-01). | **Static data** we maintain. No lookup. |
| Email confirmation link | A URL in our own email that points back to us (US-07). | **Link** |
| Public profile URL | A link a student shares with employers (US-38, A-16). | **Link** |
| Ukrainian bank card | Validated for format only (US-36/S2). There is no bank call. | **Format** |
| GitHub | Repository and CI only. No product integration. | **Dev tooling** |
| Telegram (moderators' group) | Optional channel for moderators to approve or reject a student document (OQ-21). Other messengers stay out of scope (`requirements.md` §2). | **Optional API client**, off unless configured |

---

## 3. C4 level 2: containers

```mermaid
flowchart LR
    subgraph browser["Browser"]
        web["Web app<br/>React SPA (Vite)<br/>ADR-0001, ADR-0008"]
    end

    subgraph server["One Node.js process (ADR-0002, ADR-0009)"]
        api["API server<br/>Express 5, REST /api<br/>modules + layers"]
        static["Static file serving<br/>built web app (pnpm start)"]
    end

    db[("Database<br/>SQLite file data/ctoc.db<br/>ADR-0004")]
    files[("File storage<br/>local disk data/uploads<br/>ADR-0004")]
    smtp["SMTP provider<br/>(external, optional)"]

    web -- "JSON over HTTPS, cookie session" --> api
    static -- "serves HTML/JS" --> web
    api -- "Prisma, short transactions" --> db
    api -- "FileStorage port" --> files
    api -- "Mailer port (SMTP or console)" --> smtp
```

There are five containers: the browser SPA, the API, static serving inside the same process, the SQLite file, and the uploads folder. The shared package `packages/shared` is **code**, not a container. It is compiled into both the web app and the API (ADR-0003).

### Components of the Web app (`apps/web`)

| Component | Responsibility |
|---|---|
| `app/` (router, layout, guards) | Maps URLs to pages and redirects by login state and role (US-12/S3, ADR-0006). |
| `features/identity` | Register, login, confirm email, resend. Edit skills and bio. Render the public profile with the badge and experience. |
| `features/verification` | Upload a student document and show its status. |
| `features/tasks` | Feed, task card with gross and net price, customer task form, customer task list. |
| `features/applications` | Apply with a note. "Мої відгуки". Candidate list and executor selection. |
| `features/delivery` | Upload result files, submit, accept or return with a comment. |
| `features/chat` | Task chat with polling (ADR-0005). |
| `features/notifications` | Notification centre with unread state. |
| `features/payments` | Balance, payout breakdown, withdrawal form, sandbox top-up. |
| `features/experience` | Experience record list on profiles. |
| `features/admin` | Back-office pages: both moderation queues, withdrawals, settings. |
| `ui/` | Shared primitives: button, input, badge, status label, money. |
| `lib/api` | One fetch wrapper. Maps error `code` to Ukrainian text from `messages.uk.ts`. |

### Components of the API server (`apps/api`)

Every module has the same layers (ADR-0002): `routes.ts` → `policy.ts` → `service.ts` (owns the transaction) → `domain.ts` (pure state machine) → `repo.ts` (Prisma).

| Module | Responsibility |
|---|---|
| `identity` | Accounts, passwords, sessions, email tokens, domain allow-list, profile (skills, bio, public read model) (US-06, US-07, US-10, US-11, US-24). |
| `verification` | Student documents and moderator decisions. Grants the student role and badge (US-08, US-09, US-39). |
| `tasks` | Task creation, moderation, feed, cancellation. Commission snapshot (US-12…17, US-40). |
| `applications` | Applications, executor selection with escrow (US-18…21, US-25, US-26). |
| `delivery` | Result versions and files, submit, accept, return (US-27…33). |
| `payments` | Escrow, ledger, balances, withdrawals, the `PaymentProvider` port (US-26, US-34…36). |
| `chat` | Messages between the owner and the executor of a task (US-23). |
| `notifications` | Creates notifications inside business transactions and lists them (US-21, US-30). |
| `experience` | Creates immutable experience records on acceptance (US-37, US-38). |
| `admin` | Settings (commission, price limits), manual deal resolution, withdrawal processing (US-03/S3, A-09, A-10). |

Cross-cutting platform code:

| Component | Responsibility |
|---|---|
| `platform/http` | Session middleware, origin check, rate limiting, `validate()`, upload middleware, the central error handler (ADR-0005, ADR-0006). |
| `platform/db` | SQLite connection, the `tx()` helper, migrations and seed on start (ADR-0003, ADR-0004). |
| `platform/ports` | `PaymentProvider` (simulated), `Mailer` (console or SMTP), `FileStorage` (local disk). |

### Shared package (`packages/shared`)

Holds the Zod schemas, status enums, `money` helpers (integer kopecks, commission rounding) and `messages.uk.ts` (the Ukrainian UI strings and error texts).

---

## 4. Frontend pages mapped to stories

**Access codes:**
- **P**: public.
- **A**: any logged-in user.
- **S-**: student with confirmed email.
- **S+**: verified student.
- **C**: customer.
- **M**: moderator.

| Route | Page | Access | Stories |
|---|---|---|---|
| `/` | CtoC: мікрозавдання для студентів-початківців | P | US-01, US-02, US-03 |
| `/payment-safety` | "Оплата та безпека" | P | US-04 |
| `/resume-info` | Як підтверджуємо досвід | P | US-05 |
| `/terms` | Умови та поточна комісія | P | US-03 |
| `/legal/terms` | Умови користування | P | — |
| `/legal/privacy` | Політика конфіденційності | P | — |
| `/legal/safe-deal` | Безпечна угода та комісія | P | — |
| `/register` | Sign-up, choosing student or customer, with display name | P | US-06, US-43, US-44 |
| `/login` | Login. Logout is a button in the header of every page. | P | US-45, US-46 |
| `/confirm-email` | Result of the confirmation link, resend | P | US-07 |
| `/forgot-password` | Request a password reset link by email | P | US-51 |
| `/reset-password` | Set a new password from the emailed link | P | US-51 |
| `/u/:userId` | Public student profile: badge, skills, bio, experience | P | US-09, US-10, US-11, US-24, US-37, US-38 |
| `/me/profile` | Edit skills and bio | S- / S+ | US-10, US-11, US-38/S3 |
| `/me/verification` | Upload a student document and see its status | S- | US-08, US-39/S2 |
| `/feed` | Стрічка завдань | S- | US-12, US-13, US-14, US-15 |
| `/tasks/:id` | Task details, an apply button and an inline note block (OQ-25). Applying needs S+. A non-verified student is prompted to verify. | S- (apply: S+) | US-13, US-15, US-18, US-19, US-42 |
| `/me/applications` | Мої відгуки | S- / S+ | US-20 |
| `/me/work` | "Мої активні завдання" | S+ | US-22, US-29 |
| `/work/:taskId` | Workspace: terms, chat, result upload and submit, revision comment, payout breakdown of a done task | S+ (executor) | US-21, US-22, US-23, US-27, US-28, US-29, US-30, US-32, US-33, US-35 |
| `/me/finance` | "Фінанси" | S+ | US-34, US-35, US-36 |
| `/notifications` | Сповіщення | A | US-21, US-30, US-39/S2, US-47, US-48, US-49 |
| `/c/tasks/new` | Task form | C | US-16, US-17 |
| `/c/tasks` | Мої завдання | C | US-50 |
| `/c/tasks/:id` | Task management: candidates, select and reserve, review result, chat | C (owner) | US-23, US-24, US-25, US-26, US-31, US-32, US-33 |
| `/c/balance` | Баланс і тестове поповнення | C | US-26 (OQ-09) |
| `/mod/verifications` | "Перевірка студентських документів" | M | US-39, US-41 |
| `/mod/tasks` | "Модерація завдань" | M | US-40, US-14, US-15/S2 (resolution: OQ-08) |
| `/mod/withdrawals` | "Заявки на виведення" | M | US-36 (A-10, OQ-10, OQ-42) |
| `/mod/settings` | Комісія платформи | M | US-03/S3 |

Every one of the 51 stories (US-01 to US-42 and the added US-43 to US-51) appears in at least one page row. Logout (US-46) is a header button and is listed on the `/login` row.

---

## 5. End-to-end scenario (happy path)

The user journey `J-1…J-7` from `requirements.md` §1, as pages, endpoints and state changes. Endpoints are defined in [`api.md`](api.md). States are defined in [`domain-model.md`](domain-model.md) §3.

| # | Actor | Page | Endpoints | Result | Stories |
|---|---|---|---|---|---|
| 1 | Visitor | `/`, `/payment-safety`, `/resume-info` | `GET /api/public/settings` | Sees the beginners-only message, the steps and the commission | US-01…US-05 |
| 2 | Student | `/register`, `/confirm-email` | `POST /api/auth/register`, `POST /api/auth/confirm-email` | Account `unconfirmed` → `confirmed` | US-06, US-07 |
| 3 | Student, Moderator | `/me/verification`, `/mod/verifications` | `POST /api/me/verification`, `POST /api/mod/verifications/:id/approve` | `pending_review` → `verified`. Badge shown. | US-08, US-39, US-09 |
| 4 | Student | `/me/profile` | `PUT /api/me/skills`, `PUT /api/me/profile` | Skills and bio on the public profile | US-10, US-11 |
| 5 | Customer, Moderator | `/c/tasks/new`, `/mod/tasks` | `POST /api/tasks`, `POST /api/mod/tasks/:id/publish` | Task `pending_moderation` → `published`. Commission snapshot. | US-16, US-17, US-40 |
| 6 | Student | `/feed`, `/tasks/:id` | `GET /api/tasks`, `POST /api/tasks/:id/applications` | Application `sent` | US-12…US-15, US-18, US-19 |
| 7 | Customer | `/c/tasks/:id` | `GET /api/tasks/:id/applications`, `POST /api/tasks/:id/assign` | Task `in_progress`, escrow `held`, application `accepted` (others `rejected`), notification sent | US-24, US-25, US-26, US-21 |
| 8 | Student, Customer | `/work/:taskId` | `POST /api/tasks/:id/messages`, `POST /api/tasks/:id/result/files`, `POST /api/tasks/:id/result/submit` | Task `in_review` | US-22, US-23, US-27, US-28, US-29 |
| 9 | Customer | `/c/tasks/:id` | `POST /api/tasks/:id/accept` (or `/return` → `revision`) | Task `done`, escrow `released`, payout and commission, experience record, notification | US-31, US-30, US-34, US-37, US-38 (US-32, US-33) |
| 10 | Student, Moderator | `/me/finance`, `/mod/withdrawals` | `POST /api/me/withdrawals`, `POST /api/mod/withdrawals/:id/mark-paid` | Withdrawal `requested` → `paid` | US-35, US-36 (A-10) |

## 6. How a request flows (example: customer accepts a result)

1. `/c/tasks/:id` calls `POST /api/tasks/:id/accept`.
2. Middleware checks the session and origin. `validate()` checks the body.
3. `delivery/policy.canAccept(user, task)` returns 403 for anyone other than the owner (US-31/S2).
4. `delivery/service.accept()` opens **one** transaction:
   - a conditional update of the task (`in_review` → `done`) and the result version;
   - `payments` credits the student's net amount, records the platform commission and releases the escrow;
   - `experience` creates the record;
   - `notifications` inserts «Ваш результат прийнято замовником! Оплату нараховано».
5. If any step fails, the transaction rolls back and nothing is notified (US-30/S2). If zero rows were updated, the response is 409 `TASK_NOT_IN_REVIEW` (US-31/S3).

---

## 7. Open questions

These are stories that are not covered, or that contradict each other or the design. **None of them is silently resolved.** Where the design had to proceed, it uses the assumption named in the third column, and that needs confirmation.

### 7.1 Decided by the product owner (2026-10-27)

| ID | Question | Decision | Applied in |
|---|---|---|---|
| OQ-01 | Project→Task and Role→student-role mapping | Naming only, no product impact. The owner asked what it meant. Treated as accepted by default. | overview naming note |
| OQ-04 | Customers sign up with any email | **Yes.** Confirmed by the same link flow. Written as US-43. | ADR-0006, `api.md` register |
| OQ-06 | Ask for a display name at sign-up | **Yes.** 2–60 characters. Written as US-44. | domain-model User |
| OQ-07 | Customer notifications and a "My tasks" page | **Yes.** Written as US-47, US-48, US-49 and US-50. | `/c/tasks`, `GET /api/my/tasks`, notification types |
| OQ-08 | Customer cancels after selecting an executor | **No.** The customer may delete only before selection. After it, only a moderator resolves (A-09). | domain-model §3.1 |
| OQ-11 | Login and logout stories | **Yes.** Written as US-45 and US-46. Password reset was postponed and is now US-51 (OQ-49). | `api.md` auth endpoints, ADR-0006 |
| OQ-12 | US-34/S2 and S3 gateway and webhook scenarios | **Replaced** by tests for the simulated payment provider. | `traceability.md` US-34 |
| OQ-19 | Feed visibility (was W-02): US-12 says verified students only, US-18/S3 has a non-verified student pressing «Відгукнутися» | **Variant B.** Any student with a confirmed email reads the feed and task details. Only applying needs verification. | `api.md`, overview §4, INV-02, ADR-0006, `traceability.md` |

### 7.2 Still open

| ID | Question | What the design does meanwhile |
|---|---|---|
| OQ-02 | **US-24/S2 contradicts US-18/S3.** US-24/S2 has a non-verified user who submitted an application; US-18/S3 blocks non-verified students from applying. | Follows US-18/S3. US-24/S2 can only happen if verification is revoked after applying (A-18). |
| OQ-03 | «На перевірці» labels two different task states (US-14/US-40 versus US-28/US-29). Which display labels should each use? | Separate internal states `pending_moderation` and `in_review` (ADR-0007). The UI label for moderation is proposed as «На модерації». |
| OQ-05 | US-08 says the «Студент» role is assigned after approval. Our account `role=student` is chosen at sign-up, and "verified" is a separate flag. Is this wording difference acceptable? | `role` is the account type. The requirements' «Студент» role equals `student_verified_at IS NOT NULL`. |
| OQ-09 | US-26/S1 reserves "зі свого балансу/картки" ("from their balance or card"), but there is no story for funding a customer balance. | A labelled sandbox top-up on `/c/balance` (A-06). |
| OQ-10 | US-36 ends at "a request is created". No story covers who pays it out or its statuses. | A moderator marks the request paid or rejected on `/mod/withdrawals` (A-10). |
| OQ-13 | US-36/S2 rejects cards of a "закордонного банку" ("foreign bank"). That needs issuer (BIN) data, which is external data. | Validates 16 digits and the Luhn checksum only. Foreign-issuer detection is open. |
| OQ-14 | US-37 title says "обсягом" ("volume") but the checklist says "описом" ("description") (digest C-05). The record would also publish the customer's task description on a public page (A-16). | Stores title, description and date. Customer confidentiality is not handled. |
| OQ-15 | US-41/S3 expects "technical rules" that make commercial contractors impossible. Only manual moderation exists (US-39). | Not technically enforceable. Relies on US-39. |
| OQ-16 | US-02/S2 and S3 describe a dynamically loaded "How it works" block. The design uses static content (A-23). | These scenarios become content checks, not runtime behaviour. |
| OQ-17 | Limits with no source value: maximum price, title minimum and maximum, description maximum, note, revision comment, message, rejection reason. | Proposed values are marked `[prop]` in `domain-model.md` (A-11). |
| OQ-18 | Result file types: the AC forbids only `.bat` and `.scr`, and US-08/S2 forbids `.zip` **for documents**. Should `.zip` be allowed for results (code deliverables)? | Block-list of executables for results, `.zip` allowed, archive contents not scanned. |
| OQ-20 | `api.md` listed `POST /api/auth/resend-confirmation` as logged-in only, but login (US-45) comes after sign-up and a user with an expired link is not logged in. US-07/S3 says the button is on the "profile/login page". | Resend is public and takes `{ email }`. Unknown email: silent 202. Confirmed email: 409 `EMAIL_ALREADY_CONFIRMED`, which shows the account exists, as `EMAIL_TAKEN` already does. 5 requests per hour per IP. A button on `/login` follows with US-45. |
| OQ-21 | `requirements.md` §2 excludes messenger integrations, but the team wants moderators to review student documents from a Telegram group. The moderator screens (US-39) now exist (`/mod/verifications`, `api.md` §4.8b). | Optional, off unless `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `TELEGRAM_WEBHOOK_SECRET` are set. A plain `fetch` client, not a fourth port (ADR-0002). Student documents (email, ID photo) are then sent to a third party: tell students (privacy). A rejection from Telegram has no reason text, so the fixed reason «Відхилено модератором» is stored (US-39/S2 wants a reason). The web screens are built (US-39) and are the main path: Telegram is an additional entrance to the same decision function, a decision made in either place is «Already decided» in the other, and a Telegram decision now also creates the notification to the student (A-15). Open: confirm the privacy decision with the product owner. | `api.md` §4.8a, `integrations.md`, INV-03 |
| OQ-22 **Closed** | US-15/S1: the net amount on the card is the commission snapshot taken at publication (A-07, NFR-20). The publish endpoint (US-40) and the settings (US-03) that write it do not exist yet, so a published row can have no snapshot. | The API returns the stored `commissionKopecks` and `netKopecks`, or `null` for both when there is none. The UI then shows the price and no net line. The net is never computed from today's rate. US-40 must write the snapshot in the publish transaction and re-run the US-15 tests. **Closed by US-40:** the snapshot is written in the publish transaction (`POST /api/mod/tasks/:id/publish`, `api.md` §4.14a); US-03 (the settings page) is still not built, so the rate is the default until a `commission_bp` row exists. |
| OQ-23 | US-18 checklist C1 says the quick-apply button is "на картці завдання" ("on the task card"), but sc.1 has the student press it on "детальну сторінку" ("the details page") and `traceability.md` names only `/tasks/:id`. Which one is meant? | "Card" is read as the details page: `ApplyButton` is on `/tasks/:id` only, and the feed cards link to it. If the product owner wants the button on the feed card too, `FeedPage.tsx` renders the same `ApplyButton` (no API change). |
| OQ-24 | US-18: what does applying to a task that is no longer open answer? `api.md` described `TASK_NOT_OPEN` as "not `published`, or already has an executor" (409), but a task out of the feed is hidden from students as 404 (US-14/S2, ADR-0006). | 404 `NOT_FOUND` for anything not in the feed (not published, assigned, expired, unknown). 409 `TASK_NOT_OPEN` only if the task leaves the feed between the check and the insert (race). `api.md` §1 and §3 reworded. The race path is tested by setting the executor just before the transaction. `assertTaskOpen` is a conditional write (raw SQL that sets `status` to its current value), so it takes the SQLite write lock before the insert; a plain read first would not, because Prisma starts a deferred `BEGIN`. It is raw SQL so that `updatedAt` of the task does not change on each application, like the chat lock. |
| OQ-25 | US-18 sc.1 is a one-press apply, but US-19 sc.1 says «Відгукнутися» opens a window with the note and «Підтвердити», and US-19 sc.3 presses «Відгукнутися» with an empty field. Both cannot hold for one button. | Two buttons on `/tasks/:id`: «Відгукнутися» applies at once with no note (US-18 sc.1, US-19 sc.3); «Відгукнутися із запискою» opens an inline block with the note field and «Підтвердити» (US-19 sc.1, sc.2). The checklist allows "вікно або блок". Ask the product owner if one button with a dialog is wanted: then the US-18 sc.1 web test becomes two presses. |
| OQ-26 | US-20: `api.md` says only "200" for `GET /api/me/applications`. Paging, and what the list shows of the task, are not decided. | No paging: newest first, capped at 100 (a beginner student has few applications). Each row has the task id, title and fixed price, and nothing of the customer. Add keyset paging like the feed if the cap is ever reached. |
| OQ-27 | US-21: the trigger, `POST /api/tasks/:id/assign` (US-25, with US-24 and the escrow of US-26), does not exist yet. sc.1 and sc.2 need it. | The notification mechanism is built now: `notifyExecutorSelected(tx, executorId, task)` in the notifications service, the list and mark-read endpoints, and `/notifications`. sc.1 and sc.2 are tested with the same kind of transaction written in the test (an application update, the helper, and an injected failure). US-25 must call the helper inside its transaction and re-run sc.1 and sc.2 through the real endpoint (expecting 500 `INTERNAL_ERROR` on an injected failure, W-08). The text is built by the server from `type` and `payload`; `?after=` returns only newer rows. |
| OQ-28 | US-21: with a page limit, an old unread notification could be pushed out by many newer read ones (sc.3: "unread, however long ago"). `api.md` set a cap but did not say how old unread rows are reached. Access "A" has no role or resource rule, so does a module need a `policy.ts`? | Unread rows come first (up to 200), then the newest read ones up to `limit`; `after` still returns only newer rows. A thin `policy.ts` (`assertCanUseNotifications`) is kept as the one place for the access rule, called by the service, so the module has the usual layout. No "load more" yet: read history beyond `limit` is not reachable until a story needs it. |
| OQ-29 | US-22: (a) no assign endpoint exists (US-25), so an executor is a seeded row in the tests. (b) `api.md` says "the student's tasks as executor, with status" for `GET /api/me/work`, but the page is «Мої активні завдання». (c) A-14 says `sent` applications become `rejected` when a task is cancelled. (d) `api.md` gives 403 `NOT_TASK_OWNER` to a customer who deletes someone else's task, which confirms the task exists. (e) The `/work/:taskId` title in `routes.config.ts` is English and covers later stories. | (a) Re-run US-22 sc.1 and sc.2 through the real assign when US-25 lands. (b) The list returns every status, last assigned first, at most 100, and the page shows each status label. Filtering to active ones is a later choice. (c) Not done here: the delete button and the list of the customer belong to US-50, which also rejects the `sent` applications (the tasks service would otherwise call the applications service, which already imports the tasks service). Until then a cancelled task keeps its `sent` applications. (d) `api.md` is followed. (e) The card shows the task title as its heading and leaves the config title alone. |
| OQ-30 | US-23: (a) the customer's page `/c/tasks/:id` does not exist (US-24, US-25), so sc.1 on the customer side is tested through the API only. (b) A-20 says the chat opens at assignment, but `api.md` does not say what a call before that returns. (c) W-18: "миттєво" against polling. (d) UUIDv7 ids are not guaranteed to increase within one millisecond. (e) Only the latest 100 messages are listed. (f) `api.md` gives 403 `NOT_CHAT_PARTICIPANT` to any logged-in user for any existing task id, also an unpublished task or another customer's task, which lets them find out whether an id exists; ADR-0006 prefers 404 for a task the caller must not know about (the same question as OQ-29(d)). | (a) The chat panel is `ChatPanel` and is mounted on `/work/:taskId`; the customer page mounts the same panel when it is built. The executor is a seeded row until assign (US-25): re-run sc.1 through the real assign then. (b) Before assignment GET is 200 with an empty list and POST is 409 `CHAT_CLOSED`; after `done` or `cancelled` GET still lists and POST is 409. (c) Decided: poll every 5 seconds (W-18). (d) The web app polls the whole latest page, so a message that sorts before the last seen id is still shown; `?after=` is for other clients. (e) No paging back through old messages yet. Moderators have no chat access. (f) `api.md` is followed (403), and the web app stops polling after a 401, 403 or 404, which will not change by asking again. Open for the product owner: 404 for a caller who cannot see the task; then `getTaskForChat` and `assertChatParticipant` change together with the DELETE case of OQ-29(d). |
| OQ-31 | US-24: (a) the owner has no endpoint to read their own task (`GET /api/tasks/:id` is for students until the owner branch of US-25 or US-50), so `/c/tasks/:id` has no title or status. (b) US-24/S2 is ⚠ W-01: an unverified student cannot apply (US-18/S3). (c) sc.3 asks for a phone layout without a shift. (d) Order, cap and paging of the list. (e) `api.md` §1 gives 403 `NOT_TASK_OWNER` to another customer's task, which confirms that the task exists, while ADR-0006 prefers 404 for a task the caller must not know about (the same question as OQ-29(d) and OQ-30(f)). (f) The owner check "is the owner of the task" now exists in two policies, `tasks/policy.ts` (`assertTaskOwner`) and `applications/policy.ts` (`assertOwnsTask`); US-25 and US-31 will add more. | (a) `GET /api/tasks/:id/applications` returns a small `task` header (`id`, `title`, `status`, `priceKopecks`). The owner branch of `GET /api/tasks/:id` comes with US-25 or US-50. (b) The traceability reading is kept: the scenario is tested by revoking verification after applying. (c) The tests assert that the profile link is a plain page link with no dialog or new window, and that the app has the mobile viewport; the 390 px layout itself is checked by hand. (d) Oldest first, at most 100, no paging. The page also mounts `ChatPanel` from assignment on, which closes OQ-30(a); the executor is still a seeded row until US-25. No select button yet (US-25). (e) `api.md` is followed (403); one decision for all three questions is open for the product owner. (f) Kept as one-line copies, as ADR-0002 rule 4 says; merge them if the rule grows or the decision of (e) changes it. |
| OQ-32 | US-25, US-26: (a) there is no way to fund a balance until the sandbox top-up of US-26 exists, so a customer cannot select an executor in a manual demo. (b) ADR-0007 §6 puts payments behind a `PaymentProvider` port. (c) `api.md` assumes an `Idempotency-Key` on every assign, and the escrow column is NOT NULL. (d) W-03 (⚠): US-25/S3 says the reservation is required first, US-26 says "before or during". (e) Whether a task past its deadline can still be selected for. | (a) The select and the hold are built (US-25 and the assign part of US-26); `POST /api/me/balance/sandbox-topup`, `GET /api/me/balance` and the page `/c/balance` stay with US-26, so tests seed the balance. (b) Done: the `PaymentProvider` port is in `platform/ports/payment-provider.ts` with `hold`, and the sandbox implementation is `modules/payments/sandbox-provider.ts`; `release`, `refund` and `payout` are added by the stories that need them (US-31, US-34, A-09), as ADR-0007 §6 now says. (c) The header is optional: without it the server makes a key, so the first call works; the repeat protection applies when a key is sent, and the web app always sends one. (d) The decided reading is kept: the reservation is inside the assign call, so US-25/S3 is 422 `INSUFFICIENT_FUNDS`; the product owner has not confirmed it. (e) A task past its deadline is not selected for: 409 `TASK_NOT_OPEN`. |
| OQ-33 | US-26: (a) The sandbox top-up creates money from nowhere. (b) How much can be added at a time. (c) Whether a double click adds twice. (d) What `GET /api/me/balance` shows. (e) Whether the top-up belongs to the `PaymentProvider` port. | (a) It is always on and labelled as a test mode on `/c/balance` (A-06, W-24), so the demo can fund a balance; the route must be removed or gated, for example by an environment switch, in the same change that replaces the sandbox with a real provider (ADR-0007 §6). (b) From 1 UAH to 20 000 UAH per top-up (the highest task price), 30 top-ups a minute per address, and the balance is capped at 10 000 000 UAH so it cannot pass the 32-bit column. (c) It is not idempotent: each request is a top-up and the ledger shows each one. (d) Only the available amount; the reserved amount is not shown. US-34 and US-35 extend it. (e) No: it is sandbox-only (`sandboxTopUp` in `modules/payments/sandbox-provider.ts`), because a real gateway would have its own funding flow. Closes OQ-32(a). |
| OQ-34 | US-25 (found in the review of epic 4): the select does not check that the chosen student is still verified. US-24/S2 shows the badge as not verified after a revocation (W-01), but nothing stops the customer from selecting that student; the student then gets 403 `STUDENT_NOT_VERIFIED` on `/me/work` and cannot see the task they were selected for. | Not changed, so the behaviour of US-25 stays as the scenarios say. Open for the product owner: either refuse the select with a 409 (for example `STUDENT_NOT_VERIFIED`) when `studentVerifiedAt` is null, which needs a read of the student through the identity service inside the transaction, or let an assigned student always read their own task. |
| OQ-35 | US-27: (a) the AC forbids only `.bat` and `.scr`; `domain-model.md` and OQ-18 add a block-list of executables by name and "executables detected by content". (b) `api.md` gives 403 `NOT_EXECUTOR` for an existing task of another user, which confirms that the task exists, while ADR-0006 prefers 404 for a resource the caller must not know about (same question as OQ-29(d), OQ-30(f), OQ-31(e)). (c) `GET /api/tasks/:id/result` is not in the first `api.md`, but the page needs the files after a reload. (d) `FILE_TYPE_NOT_ALLOWED` and `FILE_TOO_LARGE` have one text for documents and another for results in `api.md` §3, but the dictionary holds one text per code. (e) A task past its `deadlineAt` still accepts files: no scenario says otherwise. (f) The 10-file limit is `[prop]`. (g) The customer has no way to download a result until US-31. (h) `data-model.md` said `files.mime` is "detected by content", but a result file may be of any type and US-27 only requires refusing executables by content. (i) The file limit and the draft check in the upload are read-then-write, safe only because the task lock is taken first. | (a) The content is checked by its first bytes (Windows `MZ`, ELF, Mach-O, `#!`), so a renamed `.exe` is refused. It is not a virus scan, archives are not opened and `.zip` is allowed. (b) Kept as `api.md` says (403), as the chat does. Open for the product owner: 404 for every non-executor. (c) Added to `api.md` §1 and §4.14. (d) The result form uses `RESULT_FILE_MESSAGES_UK` in `@ctoc/shared`, the dictionary keeps the document texts. (e) Not blocked. (f) Kept. (g) Download for the customer and the moderator is added by US-31 and US-39 in `assertCanDownload`. (h) For a result the column keeps the type the browser claimed (never served, a download is always `application/octet-stream`); `data-model.md` says so. (i) US-28 (submit) and US-29 (delete a file) must call `lockTaskForDelivery` as their first statement in the transaction, as the upload does, and any change of the version or its files goes through it. |
| OQ-36 | US-28, US-32, US-48: (a) after a return for revision the student sends a new version. `domain-model.md` says "a new `draft` version can start" but not whether the files of the returned version are copied into it. (b) US-48/S3 needs a return for revision, which does not exist before US-32. (c) The submit moves the task with the same conditional update that is the task lock, not with `lockTaskForDelivery`, which refuses nothing that a status change would not. | (a) No carry-over, decided by the product owner when the US-28 plan was approved: the new draft is empty and the student uploads the files again; a submit without a new file is 409 `NO_RESULT_FILES`. Revisit in US-32 if the customer-side flow shows it is too hard. (b) **Resolved with US-32:** US-48/S3 is now tested through the real return (`return-result.test.ts`), and US-48 is `done`. (c) `moveTaskToReview` is the first write of the transaction, so OQ-35 (i) holds. |
| OQ-37 | US-29: (a) the story says the interface blocks editing in review, but not what a delete means: a file row removed, or marked. (b) `domain-model.md` INV-16 named the `submitted` and `accepted` versions but not `returned`. (c) A second delete of the same file, and a delete confirmation. (d) The bytes are removed after the commit, which can fail. (e) The student list «Мої активні завдання» shows the status as plain text; the story asks that it is shown «чітко». | (a) The link to the version is deleted and `files.deleted_at` is set, so the file leaves the list and the limit of ten and cannot be downloaded; the row stays for history (decided by the product owner when the US-29 plan was approved). (b) A returned version is fixed too: INV-16 now says only a draft takes or loses files. (c) A second delete is 404 `NOT_FOUND` and the card treats it as «already deleted»; no confirmation dialog, because the file can be uploaded again. (d) A failure is logged and the request still succeeds, because the file is already out of the list and answers 404; there is no cleanup job for leftover bytes yet, decided to leave it for later. (e) Kept as the existing «Статус: …» text, which is read by screen readers and tests; no extra badge. |
| OQ-38 | US-30: (a) its trigger, `POST /api/tasks/:id/accept` (US-31, with the payout of US-34 and the experience record of US-37), did not exist, so sc.1 and sc.2 could not run through the real action. (b) The text says «Оплату нараховано», which is true only if the same transaction credits the payout (INV-18). (c) Whether the customer gets anything on accept. | **Resolved with US-31, in the same branch.** (a) The mechanism was built first (`notifyResultAccepted(tx, …)`, the page link, tests labelled as the mechanism, `result-accepted.test.ts`). US-31 calls it from `acceptResult` and sc.1, sc.2 and sc.3 of US-30 are covered again through the real endpoint in `accept-result.test.ts`, so US-30 is `done`. No dev flag creates a `result_accepted` row (decided by the product owner). (b) The call is the last step of the accept transaction, after the payout; the test reads the student's balance when the notification is read. (c) Only the student is told, in the app, no email (A-15). The title is in the payload, not in the text (decided by the product owner). |
| OQ-39 | US-31, US-34, US-37: (a) a task that reaches the accept without a price split (`commission_*`, `net_kopecks` are NULL, because it was published before US-40 writes the snapshot, OQ-22). (b) A split with a commission of 0. (c) What the customer may see of a result before deciding. (d) A broken invariant: a task in review without a held escrow or without a submitted version. (f) A credit that would take a balance past its limit (the student, or the platform, which only ever collects commissions). (g) US-34 asks that the money is «доступні до виведення» and shows nowhere in the UI yet; US-37 asks that the record «з'являється» in the profile. | (a) Not accepted and never recomputed from today's rate: 500 `INTERNAL_ERROR` (the controlled code of `api.md` §3, no new code), logged, and the whole accept rolled back; the database already forbids a split that does not add up (INV-08). US-40 must write the snapshot so this cannot happen (decided by the product owner). (b) The student gets the whole price, and no `commission` entry is written, because a ledger entry cannot be 0. (c) The customer reads and downloads only versions that are not a draft (`submitted`, `accepted`, `returned`); a draft stays the executor's (decided by the product owner). (d) The same 500, logged, rolled back. (f) The same limit as a top-up (`LIMITS.balanceMaxKopecks`, ADR-0007), as a conditional write, for the student and the platform alike; a credit that would pass it is 500 `INTERNAL_ERROR`, logged, and the whole accept is rolled back. No honest payout reaches it; the design was silent about the platform balance, so it has the same limit. (g) **Resolved:** the balance «Доступно до виведення» is on `/me/finance` (US-34, US-35), and the record is in the public profile with its order and the mark «Підтверджено платформою CtoC» (US-37, US-38, `api.md` §4.9). |
| OQ-40 | US-32, US-33: (a) the order of the checks of `POST /api/tasks/:id/return`: a `done` task with an empty comment is 400 or 409? (b) The student keeps reading the comment after starting version 2, when the current version has none. (c) US-33/S3 says the system «обмежує введення» and shows a message: cut the text, or not? (d) The text of the notification to the student, which the stories do not give. (e) `result_versions_comment_check` of the database is `status <> 'returned' OR length(revision_comment) BETWEEN 1 AND 2000`: for a NULL comment `length` is NULL and a CHECK passes on NULL, so the database does not refuse a `returned` version with no comment, as `data-model.md` says it does. (f) After a return the current version is the returned one, so the send button of the student was on, and a click was 409 `NO_RESULT_FILES`. (g) The customer's page has two buttons named «Надіслати»: the chat and the return form. | (a) Access, then the comment, then the state (decided by the product owner): `done` with a valid comment is 409 `TASK_ALREADY_DONE`, `done` with an empty comment is 400 `COMMENT_REQUIRED`; documented in `api.md` §4.2a. (b) `GET /api/tasks/:id/result` gives `lastReturn` (the latest comment) while the task is in revision, for the student and the owner (decided by the product owner). (c) Not cut: a counter «N / 2000», the message at once when it is over, «Надіслати» off, and the server refuses too with `COMMENT_TOO_LONG` (decided by the product owner). (d) «Замовник повернув результат на доопрацювання за завданням «[Назва]»», payload `{ taskId, taskTitle }`, the comment is not in it (decided by the product owner). (e) **Open.** Only the application stops it (the schema, and the conditional update that writes the comment). A migration `revision_comment IS NOT NULL AND length(...) BETWEEN 1 AND 2000` would close it; it is not added, because the product owner asked for none when the schema already has the fields. Proposed for a later migration. (f) The button is on only for a new draft with a file, and a hint says to upload the new version. (g) Both stay: they are in different regions with their own labels, and the story names the button «Надіслати». |
| OQ-41 | US-34, US-35: (a) `GET /api/me/finance` is for students only, while `GET /api/me/balance` is also read by a customer; (b) US-35/S1 starts on «сторінка деталей завершеного завдання», the checklist allows «деталей чи фінансів», and the design puts the breakdown on `/me/finance`; (c) US-35/S3 says «таблиця», and the amounts are shown as cards; (d) US-35/S2 says numbers are rounded «до двох знаків після коми», and the formatter shows whole amounts without «,00»; (e) which date is «дата виплати»; (f) how many tasks the list holds; (g) a `done` task without a price split; (h) US-34/S1 calls the balance «доступний до виведення», and withdrawal (US-36) is not built; (i) the page title of `/me/finance`. | (a) Students only (`S+`, as `api.md` already says): a customer is 403 `ROLE_FORBIDDEN`; the student goes through the checks of the balance (`EMAIL_NOT_CONFIRMED`, `STUDENT_NOT_VERIFIED`) (decided by the product owner). (b) Decided by the product owner: scenario 1 is met as worded. The card of a task that is `done` (`/work/:taskId`) shows the block «Виплата» with the same three amounts, from the snapshot already in the task (`GET /api/tasks/:id`, `api.md` §4.13a: no new endpoint); a task that is not `done`, or has no stored split, shows only the agreed price and nothing is calculated. `/me/finance` stays the main place. (c) Cards, one per task, with the three amounts as labelled rows (the `price-block` rows of US-15). A table does not fit 390 px, and the checklist asks only that the three values are clearly visible. (d) Amounts are integer kopecks, rounded half-up once, at publication (INV-08); the page only formats them. The formatter (`formatUah`) shows `1 000 грн` and `999,99 грн`: two decimals when there are kopecks, none when there are not. Decided by the product owner: `formatUah` is not changed. US-35/S2 is about the rounding of the calculation, not about how a number is displayed: 999,99 and 0,05 UAH are shown with two decimals, and `1 000 грн` is exact and does not make the numbers differ. (e) `paidAt` is `completed_at` of the task, written in the same transaction as the `payout` entry (INV-18). (f) The full list, newest first, at most 100 (`LIMITS.myWorkMax`, like `GET /api/me/work`), no pagination (decided by the product owner). (g) Not recomputed and not hidden: 500 `INTERNAL_ERROR`, logged, as OQ-39 (a) (decided by the product owner). (h) **Resolved by US-36:** the page has the withdrawal form «Вивести кошти» below the balance. Closes OQ-39 (g): the page now exists and US-34 is `done`. (i) «Фінанси», in Ukrainian like the pages that are built; `overview.md` §4 and `routes.config.ts` changed together. | `api.md` §1, §4.1b, `traceability.md` §5 (US-34, US-35), `apps/api/src/modules/payments/*`, `apps/web/src/features/payments/pages/FinancePage.tsx`, `components/PayoutBreakdown.tsx`, `apps/web/src/features/tasks/pages/WorkTaskPage.tsx` |
| OQ-42 | US-36 (A-10, OQ-10, OQ-13): (a) the full card number is kept while a request is `requested`, but the serializer rule says a stored card number is never returned; a moderator who pays by hand cannot pay without it. (b) No story says how a request is processed, nor what the student sees then. (c) A rejected request: is the money returned? (d) Whether the student is notified. | (a) Only `GET /api/mod/withdrawals` returns the full `cardNumber`, only to a moderator and only while `requested`; every answer to the student has `cardLast4` only, and the database clears the number on processing (`api.md` §4.1c, §4.1d). (b) A-10: `/mod/withdrawals`, `mark-paid` and `reject`, each a conditional update `WHERE status='requested'` (INV-24) with an audit event; the student sees the status and the reason in `GET /api/me/withdrawals`. (c) Yes: `reject` credits the amount back with a `withdrawal_reversal` entry in the same transaction (INV-20). (d) No: `withdrawal_processed` has no story (A-15). Issuer (BIN) checks stay open (OQ-13, W-13). |
| OQ-43 | US-39: (a) a moderator needs to open the student's document, but `GET /api/files/:fileId` was for the owner and the customer of a task only. (b) the CHECK of `data-model.md` §2 (a published task needs the snapshot) is not in the database. (c) the unpublish of a `published` task (G-17) and the error `TASK_HAS_EXECUTOR` on reject. (d) a task whose deadline has already passed when the moderator sees it. (e) the owner cancels a task right after the publish. | (a) A moderator downloads only a file of kind `student_document` (least privilege, ADR-0006); any other file, such as a result file, stays 403 `FILE_FORBIDDEN` for them (decided by the product owner). `api.md` §1, §4.14, §4.8b; `delivery/policy.ts`. (b) Variant B, decided by the product owner: no migration and no rebuild of `tasks`; `data-model.md` §2 says the CHECK is not there, and the integrity of the snapshot of a `published` task is the domain transaction of publish, not a DB CHECK. Tests that insert a published row without a snapshot on purpose (`net-price`, `feed`, `task-details`, `finance`) stay valid. (c) Decided: not built. Unpublish (G-17) stays in the design, and `TASK_HAS_EXECUTOR` is unreachable on reject in the MVP (`api.md` §1, `domain-model.md` §3.1). (d) The row is marked in the queue («дедлайн минув»); the moderator may still publish, and the task does not reach the feed while the deadline is past (A-13, INV-06). (e) **Open:** a task the owner cancels AFTER the publish (`published` → `cancelled`, A-08) keeps its snapshot, so «cancelled with a snapshot» is a legal state; only a task cancelled BEFORE the publish has none (the publish is then 409 `ALREADY_DECIDED`). The race test asserts that the snapshot exists exactly when the publish answered 200. If the product owner wants the snapshot cleared on cancel, `cancelTaskWithoutExecutor` must do it. |
| OQ-44 | US-44: the checklist says the display name is shown in the task chat and in notifications. `api.md` §4.3c keeps the chat without names (`mine` and `from` say who wrote), and the notification texts have no name. None of the three scenarios asks for it. (b) The name length is counted in code points, like the database CHECK, so 60 emoji are accepted (decided with the implementation). | The name is shown in the applicant list (US-24) and on the public profile (US-09). Chat and notifications stay as they are. Decide whether the chat shows the counterpart's name and which notifications carry a name. |
| OQ-45 | US-46: (a) The route guard (`app/RequireAuth.tsx`) only checks that there is a session. A logged-in user of the wrong role who opens a page of another role (a student on `/mod/tasks`) is not redirected: the page loads and the API answers 403 `ROLE_FORBIDDEN`. The story asks only for the redirect of a visitor. (b) Logout ends the session of this browser only, the user's other sessions stay valid (decided with the product owner). (c) A logout without a session is 401 `AUTH_REQUIRED`, not a silent 204 (decided). (d) The pages with their own «Увійдіть» prompt (`/me/profile`, `/me/verification`) are now caught by the guard first and open `/login`, so their own prompt is no longer reached. | Guard by session only, policies on the server decide roles. Decide whether the guard should also check the role from `GET /api/me` and where a wrong-role user is sent. |
| OQ-46 | US-50: (a) US-50 sc.2 asks for 404 on the management page of another customer's task, while `api.md` §1 gives 403 `NOT_TASK_OWNER` to every owner action (OQ-29(d), OQ-30(f), OQ-31(e)). (b) Cancelling a task rejects its `sent` applications (A-14, open since OQ-29(c)). (c) The number of applications is returned for every task, the page shows it for published ones. | (a) Decided with the implementation: only `GET /api/tasks/:id/applications` (the data of `/c/tasks/:id`) is 404 for another customer's task. Assign, accept, return, delete and chat keep 403; one decision for all of them is still open for the product owner. (b) Done: `DELETE /api/tasks/:id` rejects them in the same transaction (the route is in the applications module, like assign). The students are not notified. (c) As described. |
| OQ-47 | US-03: (a) `PUT /api/mod/settings` writes only the commission (`commissionBp`). The table `settings` also allows `min_price_kopecks` and `max_price_kopecks`, and the page table said «price limits, university domains», but the limits are constants in `LIMITS` that the schemas of US-16/US-17 use, and no story asks to change them. Decided for the MVP: not settable, the title of `/mod/settings` is «Комісія платформи». (b) The commission is shown on `/terms` only. The home page `/` is the stub of US-01 and gets the same line when it is built. (c) The commission is a rate, so only a percent is shown, never a fixed sum (the checklist allows both). | Open |
| OQ-48 | US-04: the page `/payment-safety` tells a student, before registration, that the customer reserves the money before the work and that the payout goes to a card after the customer confirms. In the MVP the escrow is simulated (ADR-0007) and the payout to a card is made by a moderator by hand (A-10), so a promise without a note would say more than the product does. Decided: the page has a short note «У демонстраційній версії кошти умовні, а виплату на картку підтверджує модератор вручну». The note must be removed or reworded when a real payment provider is connected. The commission value is not repeated on the page: it is on `/terms` (US-03). | Open |
| OQ-49 | Password reset was postponed (OQ-11, W-22). The product owner asked for it. No story existed, and `api.md`, `data-model.md` and ADR-0006 do not describe the endpoints or the token table. | **Written as US-51.** Link valid for **1 hour** (US-07 uses 24 h). Reuses the email-token mechanism of US-07. The answer to a request is the same for a known and an unknown email (a silent 202). After a successful reset every session of the user is deleted. Requests are rate limited like login (US-45/S3). Endpoints `POST /api/auth/forgot-password` (5 per hour per IP) and `POST /api/auth/reset-password` (10 per hour per IP) are specified in `api.md` §4.6a. The token table needs no change: `reset_password` already exists in the CHECK. | `requirements.md` US-51, ADR-0006 |
| OQ-50 | Telegram moderation of tasks and an optional task photo. No story covers either: US-16 has four fields, US-40 a web queue, and OQ-21 only student documents. The product owner asked for both. | **Decided with the product owner:** (a) the photo is optional; moderators see it (Telegram post and web queue), and students see it only on the details page of a published task they can open, never in the feed; (b) it is uploaded first (`POST /api/me/task-photo`, JPG or PNG, 10 MB) and attached with `photoFileId` on `POST /api/tasks`; (c) every new task is posted to the moderators' group with the buttons «Опублікувати», «Відхилити» and «Відхилити з причиною», and uses the functions of the web queue, so the first decision wins; (d) a rejection always has a reason: the default «Відхилено модератором» or the reply of a moderator to the bot's prompt; (e) a Telegram decision has no `actorId` and names the moderator in the audit data, and the customer is reached through the task. **Still open:** a student keeps access to the photo only while the task is open (it disappears when the task is taken or expires); photos nobody attached to a task are not cleaned up; the customer does not see the photo again after the upload; any moderator of the group may answer a reason prompt; the post is not re-sent when the first send fails (the web queue has the task). Written in `api.md` §4.4a, §4.8a, §4.14a. | `api.md` §4.4a, §4.8a, `integrations.md` |
| OQ-51 | US-47, US-48 and US-49 ask for an in-app notification only, and A-15 («Email only for account confirmation and reset») and `integrations.md` said so too. The product owner asked for emails to the task owner for these three events. | **Decided with the product owner:** reverse A-15 for these three events only. The in-app notifications stay. One email per successful event, in Ukrainian, sent after the commit through the existing `Mailer` (Brevo or SMTP when configured), with the title and a link to `/c/tasks/:taskId` (the candidates, the result review, and the status with the reason); the rejection email carries the exact saved reason. A delivery error is logged and ignored. Written in `api.md` §4.3b, §4.14, `integrations.md`. **Still open:** no retry or queue for a failed email; no way to switch the emails off; no email to the student for any event; the in-app text and the email text are two separate strings. | `api.md` §4.3b, `integrations.md` |