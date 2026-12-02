# External Integrations and Dependencies

Everything the system or the team depends on outside our own code. For each: what we take, how (API, link, or just a format), and what we do if it is unavailable.

**Not integrated:** messengers other than the optional Telegram moderator channel (below, OQ-21) are out of scope for the MVP (`requirements.md` §2). GitHub has no product integration. It appears only as development tooling (see below). Nothing in the product calls a third-party API at runtime except the optional email provider.

## Summary

| Dependency | Type | Needed at runtime? | If unavailable |
|---|---|---|---|
| Email (SMTP provider) | Optional API-like (SMTP) | Only when hosted | Dev outbox page, seeded confirmed accounts |
| Telegram Bot API | Optional HTTPS API client, only when configured | No | Moderators decide in the web screens `/mod/verifications` (US-39) |
| Payment provider | None in the MVP (simulated port) | No | Not applicable |
| Database | Local file, no service | Yes | Reseed |
| File storage | Local disk, no service | Yes | Reseed, re-upload |
| Hosting (free tier) | Platform | Only for a hosted demo | Run locally, tunnel |
| GitHub (repo, Actions) | Development tooling | No | Run checks locally |
| npm registry | Development tooling | At install only | Cached `node_modules`, lockfile |
| University domain list | Static data we maintain | Yes (registration) | Admin edits the list |
| Browser fonts and icons | Bundled, no CDN | No external | Not applicable |

---

## Email (SMTP provider)

- **What we take:** delivery of transactional emails. Registration confirmation and resend (US-06, US-07) and password reset (US-51). Since OQ-51 the task owner also gets an email for a new application (US-47), a submitted result version (US-48) and the publication or rejection of the task, with the saved reason (US-49), after the commit and next to the in-app notification; a failed send never undoes the action. Everything else stays in-app only (A-15).
- **Integration type:** a `Mailer` port (ADR-0006). The hosted implementation uses SMTP credentials from environment variables. The local implementation is console output plus a dev-only outbox page that shows the confirmation link.
- **Constraints:** free tiers limit volume and sender reputation, and a new sender domain often lands in spam. Check current limits when choosing.
- **If unavailable:** registration still works. Confirmation emails do not arrive. The fallback for a demo is seeded, already-confirmed accounts and the outbox page. The system must not fail registration because a send failed. It records the failure and offers «Надіслати лист повторно» (US-07/S3).
- **Risk:** T-08.

## Telegram Bot API (optional, OQ-21)

- **What we take:** an additional way, not the only one: the same decision is also made in the web queue `/mod/verifications` (`api.md` §4.8b), and both run one function, so whichever comes first wins. A group chat where moderators see a new student document (email, id, photo or PDF) and press «✅ Approve» or «❌ Reject». A webhook (`POST /api/webhooks/telegram`, `api.md` §4.8a) receives the click. The same group also gets every new task, labelled «Модерація завдання», with its photo when the customer attached one, and the buttons «Опублікувати», «Відхилити» and «Відхилити з причиною» (the reason is the reply to the bot's prompt); these run the same functions as the web queue `/mod/tasks`, so the first decision wins.
- **Integration type:** plain `fetch` calls to `api.telegram.org` (`sendPhoto`, `sendDocument`, `sendMessage`, `editMessageCaption`, `editMessageText`, `editMessageReplyMarkup`, `answerCallbackQuery`), no library and no port. Variables: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`. All three or nothing is sent.
- **Security:** the webhook accepts only requests with the secret header and only clicks from the configured chat. The bot token never appears in logs or errors.
- **Privacy:** the student's email and document leave our server and are stored by Telegram. Students must be told. A task post carries the title, the description, the price, the customer's name and platform id and the optional photo; never the customer's email. Customers are told next to the photo field who sees it: moderators, and students on the page of the published task.
- **If unavailable:** the upload still succeeds and the request stays `pending`. The moderator decides in the web screens (US-39).

## Payment provider

- **What we take:** nothing in the MVP. Escrow hold and release, student balance credit and withdrawal are simulated by an internal ledger (ADR-0007).
- **Integration type:** a `PaymentProvider` port with a simulated implementation. All payment screens are labelled sandbox.
- **What a real provider would add:** card capture and hold for the customer (US-26), authenticated callbacks (webhooks, NFR-14, US-34/S3), payouts to Ukrainian cards (US-36), regulatory and legal onboarding. These are explicitly out of the MVP. Any provider choice is a new ADR.
- **If unavailable:** not applicable now.
- **Risk:** P-01.

## Database (SQLite)

- **What we take:** persistent relational storage with transactions and constraints.
- **Integration type:** an embedded file (`data/ctoc.db`) through Prisma Client. There is no service to run or reach (ADR-0004).
- **If unavailable or lost:** `pnpm db:reset` recreates the database. On a hosted instance the disk may be wiped on redeploy, which is accepted (T-02). If Prisma's engines cannot be downloaded on a machine, they are fetched once and cached (T-01).

## File storage

- **What we take:** storage for student-ID scans and result files.
- **Integration type:** a `FileStorage` port with a local-disk implementation in `data/uploads/`. Files are served only through authorized endpoints (T-05, T-06).
- **If unavailable or lost:** the metadata remains but files are missing. The UI must show a clear "file unavailable" state rather than crash. Re-upload is the recovery. A hosted object store can later replace the implementation behind the port.

## Hosting (free tier)

- **What we take:** a public URL for an optional demo (ADR-0009).
- **Integration type:** platform only. One Node web service that serves the API and the built frontend. There is no vendor-specific API in our code. We use environment variables and a `/healthz` endpoint.
- **If unavailable or asleep:** run locally. A free tunnel from a laptop gives a public URL. Free-tier terms change, so the provider is chosen in week 4 after checking them (T-07, M-03).

## GitHub (development tooling only)

- **What we take:** source hosting, pull requests, and a single Actions workflow (install, typecheck, test, build).
- **Integration type:** none in the product. It is not an API integration of the app.
- **If unavailable:** work continues locally. The same commands (`pnpm typecheck`, `pnpm test`, `pnpm build`) run on every machine.

## npm registry

- **What we take:** packages at install time only.
- **Integration type:** package manager, with the lockfile committed.
- **If unavailable:** an already-installed `node_modules` keeps working. Do not rely on installing during the demo.

## University domain list

- **What we take:** the set of allowed university email domains (BR-01, G-15).
- **Integration type:** a static data file seeded into a table that admins can edit. It is not an API. There is no external lookup.
- **If incomplete:** the admin adds the domain (P-05).

## Fonts, icons, scripts

- **What we take:** nothing from a CDN. Fonts and icons are bundled with the frontend, so the app works offline and in a restricted network (ADR-0008).
