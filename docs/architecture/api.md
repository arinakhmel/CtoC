# CtoC: API Contract

The contract between `apps/web` and `apps/api`. The style is decided in ADR-0005: REST with JSON under `/api`, a cookie session (ADR-0006), and Zod schemas from `packages/shared`. Entity rules are in [`domain-model.md`](domain-model.md) and cited as INV-xx.

## Conventions

| Topic | Rule |
|---|---|
| Base path | `/api`. Health check: `GET /healthz`. |
| Authentication | `sid` cookie (httpOnly, SameSite=Lax). No session → **401** `AUTH_REQUIRED`. |
| CSRF | A request other than GET that carries the `sid` cookie must send an `Origin` header equal to the web app origin (`APP_URL`). Otherwise **403** `ORIGIN_MISMATCH`. Requests without the cookie cannot act as a user and are not checked (public endpoints). |
| Body | JSON with `camelCase` keys. Unknown keys are **stripped**, so a forged `price` is ignored (US-42/S2). |
| Uploads | `multipart/form-data` with the field `file`. |
| Money | Integer kopecks in fields ending in `Kopecks`. |
| Time | ISO-8601 UTC strings. |
| Caching | Every `/api` answer has `Cache-Control: no-store` (set once for the whole API): balances, chats, notifications, lists and badges are personal or change at once. |
| Ids | Opaque strings (UUID). |
| Lists | Feed and lists use `?cursor=<id>&limit=20`. Chat and notifications use `?after=<id>` for polling. |
| Hidden resources | If a resource exists but the caller may not know it exists, the answer is 404, not 403 (for example an unpublished task in the feed). If the caller knows the resource and lacks rights, the answer is 403 (US-23/S3, US-31/S2, US-39/S3). |

**Access codes:**
- **P**: public.
- **A**: any logged-in user.
- **S-**: student, email confirmed.
- **S+**: verified student.
- **C**: customer.
- **Own**: owner customer of the task.
- **Ex**: executor of the task.
- **M**: moderator.

---

## 1. Endpoints

### Identity and profile

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| POST | `/api/auth/register` | US-06, US-43, US-44 | P | 201 (body: §4.5) | 400 `VALIDATION_FAILED`, `EMAIL_DOMAIN_NOT_ALLOWED` · 409 `EMAIL_TAKEN` · 429 |
| POST | `/api/auth/confirm-email` | US-07/S1, S2 | P | 200 (body: §4.6) | 400 `TOKEN_INVALID`, `TOKEN_EXPIRED` |
| POST | `/api/auth/resend-confirmation` | US-07/S3 | P (OQ-20) | 202, no body | 400 `VALIDATION_FAILED` · 409 `EMAIL_ALREADY_CONFIRMED` · 429 |
| POST | `/api/auth/forgot-password` | US-51/S1, S3 | P | 202, no body | 400 `VALIDATION_FAILED` · 429 `RATE_LIMITED` |
| POST | `/api/auth/reset-password` | US-51/S1, S2 | P | 204, no body | 400 `TOKEN_INVALID`, `TOKEN_EXPIRED`, `VALIDATION_FAILED` · 429 `RATE_LIMITED` |
| POST | `/api/auth/login` | US-45 | P | 200, sets `sid` (body: §4.7) | 400 `VALIDATION_FAILED` · 401 `INVALID_CREDENTIALS` · 429 `RATE_LIMITED` |
| GET | `/api/auth/team-login` | ADR-0010 | P | 200 `{ enabled }`: true when the server has `TEAM_LOGIN_CODE`. The code is never returned | — |
| POST | `/api/auth/team-login/check` | ADR-0010 | P | 204 for the right `{ code }` | 400 `VALIDATION_FAILED` · 401 `INVALID_CREDENTIALS` · 404 `NOT_FOUND` (feature off) · 429 `RATE_LIMITED` (5 wrong codes / 15 min / IP) |
| POST | `/api/auth/team-login` | ADR-0010 | P | 200, sets `sid` (body: §4.7) for `{ code, account: student \| customer \| moderator }` | 400 `VALIDATION_FAILED` · 401 `INVALID_CREDENTIALS` · 404 `NOT_FOUND` (feature off, or the demo account is missing) · 429 `RATE_LIMITED` |
| POST | `/api/auth/logout` | US-46 | A | 204 (no body, §4.7) | 401 `AUTH_REQUIRED` · 403 `ORIGIN_MISMATCH` |
| GET | `/api/me` | US-45 | A | 200 (body: §4.7) | 401 `AUTH_REQUIRED` |
| PUT | `/api/me/profile` | US-11 | S- | 200 (body: §4.11) | 400 `BIO_TOO_LONG`, `VALIDATION_FAILED` · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` |
| PUT | `/api/me/skills` | US-10 | S- | 200 (body: §4.10) | 400 `SKILL_EMPTY`, `SKILLS_LIMIT`, `VALIDATION_FAILED` · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` |
| GET | `/api/skills?query=` | US-10 | A | 200 (body: §4.10) | 401 `AUTH_REQUIRED` |
| GET | `/api/profiles/:userId` | US-09, US-24, US-37, US-38 | P (A-16) | 200 (body: §4.9), `no-store` | 404 `NOT_FOUND` |
| GET | `/api/public/settings` | US-03, US-15 | P | 200 (body: §4.1e), `Cache-Control: no-store` | 500 `INTERNAL_ERROR` (a stored rate outside the range) |

### Verification

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| POST | `/api/me/verification` | US-08 | S- | 201 (body: §4.8) | 400 `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`, `VALIDATION_FAILED` (no file) · 401 `AUTH_REQUIRED` · 403 `EMAIL_NOT_CONFIRMED`, `ROLE_FORBIDDEN` · 409 `VERIFICATION_PENDING`, `ALREADY_VERIFIED` |
| GET | `/api/me/verification` | US-08, US-39/S2 | S- | 200 (body: §4.8) | 401 `AUTH_REQUIRED` · 403 `EMAIL_NOT_CONFIRMED`, `ROLE_FORBIDDEN` |
| POST | `/api/webhooks/telegram` | US-39 (moderator channel, OQ-21) | P, secret header | 200 `{ "ok": true }` | 400 `VALIDATION_FAILED` · 404 `NOT_FOUND` (not configured or wrong secret) |

### Tasks and feed

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| GET | `/api/tasks` (feed) | US-12, US-13, US-14, US-15 | S- (any student with a confirmed email) | 200 (body: §4.12) | 400 `VALIDATION_FAILED` (bad `limit` or `cursor`) · 401 `AUTH_REQUIRED` · 403 `EMAIL_NOT_CONFIRMED`, `ROLE_FORBIDDEN` |
| GET | `/api/tasks/:id` | US-13, US-15, US-22 | S- (published) · Ex (own assigned task) · Own · M | 200 (body: §4.13, executor: §4.13a) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` · 404 `NOT_FOUND` |
| POST | `/api/me/task-photo` | US-16 (optional photo) | C (confirmed) | 201 (body: §4.4a) | 400 `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`, `VALIDATION_FAILED` (no file) · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` |
| POST | `/api/tasks` | US-16, US-17, US-40/S3 | C (confirmed) | 201, always `pending_moderation` | 400 `VALIDATION_FAILED` (also a bad `photoFileId`), `TITLE_TOO_SHORT`, `PRICE_BELOW_MIN`, `PRICE_ABOVE_MAX`, `DEADLINE_IN_PAST` · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` |
| GET | `/api/my/tasks` | US-50 | C | 200 (body: §4.13b, each task with `applicationsCount`) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN` |
| DELETE | `/api/tasks/:id` | US-22/S2, US-50, A-08 | Own | 204 | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED`, `NOT_TASK_OWNER` · 404 `NOT_FOUND` · 409 `TASK_HAS_EXECUTOR`, `INVALID_TRANSITION` |

### Applications and executor selection

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| POST | `/api/tasks/:id/applications` | US-18, US-19, US-42 | S+ | 201 | 400 `NOTE_TOO_LONG` · 403 `STUDENT_NOT_VERIFIED` · 404 `NOT_FOUND` (not in the feed: not published, assigned, expired or unknown) · 409 `ALREADY_APPLIED`, `TASK_NOT_OPEN` (race only) |
| GET | `/api/me/applications` | US-20 | S- | 200 (body: §4.3a) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` |
| GET | `/api/tasks/:id/applications` | US-24, US-25 | Own | 200 (body: §4.3d) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` · 404 `NOT_FOUND` (an unknown task and another customer's task, US-50) |
| POST | `/api/tasks/:id/applications/:appId/reject` | US-20/S3 | Own | *Planned, not implemented yet (W-20).* 200 | 403 · 409 `APPLICATION_NOT_PENDING` |
| POST | `/api/tasks/:id/assign` | US-25, US-26, US-21 | Own | 200 (body: §4.1) | 400 `VALIDATION_FAILED` (no `applicationId`, or a bad `Idempotency-Key`) · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED`, `NOT_TASK_OWNER` · 404 `NOT_FOUND` (task, or an application that is not this task's) · 409 `TASK_ALREADY_ASSIGNED`, `TASK_NOT_OPEN`, `APPLICATION_NOT_PENDING` · 422 `INSUFFICIENT_FUNDS` |

### Delivery and acceptance

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| GET | `/api/me/work` | US-22, US-29 | S+ (executor) | 200 (body: §4.13a): the student's tasks as executor, with status | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED`, `STUDENT_NOT_VERIFIED` |
| POST | `/api/tasks/:id/result/files` | US-27 | Ex | 201 (body: §4.14) | 400 `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`, `TOO_MANY_FILES`, `VALIDATION_FAILED` (no file) · 401 `AUTH_REQUIRED` · 403 `NOT_EXECUTOR` · 404 `NOT_FOUND` · 409 `RESULT_LOCKED`, `INVALID_TRANSITION` |
| GET | `/api/tasks/:id/result` | US-27, US-29, US-31 | Ex · Own (the owner sees only versions that are not drafts) | 200 (body: §4.14) | 401 `AUTH_REQUIRED` · 403 `NOT_EXECUTOR` · 404 `NOT_FOUND` |
| DELETE | `/api/tasks/:id/result/files/:fileId` | US-29/S3 | Ex | 204 (no body, §4.14) | 401 `AUTH_REQUIRED` · 403 `NOT_EXECUTOR`, `ORIGIN_MISMATCH` · 404 `NOT_FOUND` · 409 `RESULT_LOCKED`, `INVALID_TRANSITION` |
| POST | `/api/tasks/:id/result/submit` | US-28, US-48, US-29, US-32/S1 | Ex | 200 (body: §4.14) | 401 `AUTH_REQUIRED` · 403 `NOT_EXECUTOR` · 404 `NOT_FOUND` · 409 `NO_RESULT_FILES`, `ALREADY_IN_REVIEW`, `INVALID_TRANSITION` |
| POST | `/api/tasks/:id/accept` | US-31, US-30, US-34, US-37 | Own | 200 (body: §4.2) | 401 `AUTH_REQUIRED` · 403 `NOT_TASK_OWNER`, `ORIGIN_MISMATCH` · 404 `NOT_FOUND` · 409 `TASK_ALREADY_DONE`, `TASK_NOT_IN_REVIEW` · 500 `INTERNAL_ERROR` (a broken invariant, nothing changes) |
| POST | `/api/tasks/:id/return` | US-32, US-33, US-48/S3 | Own | 200 (body: §4.2a) | 400 `COMMENT_REQUIRED`, `COMMENT_TOO_LONG`, `VALIDATION_FAILED` (a comment that is not a string) · 401 `AUTH_REQUIRED` · 403 `NOT_TASK_OWNER`, `ORIGIN_MISMATCH` · 404 `NOT_FOUND` · 409 `TASK_ALREADY_DONE`, `TASK_NOT_IN_REVIEW` · 500 `INTERNAL_ERROR` (a broken invariant, nothing changes) |
| GET | `/api/files/:fileId` | US-27, US-31, US-39 | File owner · Own (US-31: files of a version that is not a draft) · M (US-39: only files of kind `student_document`, OQ-43 a; and `task_photo`, §4.4a) · S- (only a `task_photo` of a published task the student can open, §4.4a) | 200, `attachment` (body: §4.14) | 401 `AUTH_REQUIRED` · 403 `FILE_FORBIDDEN` · 404 `NOT_FOUND` |

### Chat and notifications

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| GET | `/api/tasks/:id/messages?after=` | US-23 | Own · Ex | 200 (body: §4.3c) | 400 `VALIDATION_FAILED` (bad `after`) · 401 `AUTH_REQUIRED` · 403 `NOT_CHAT_PARTICIPANT` · 404 `NOT_FOUND` |
| POST | `/api/tasks/:id/messages` | US-23 | Own · Ex | 201 (body: §4.3c) | 400 `MESSAGE_EMPTY`, `MESSAGE_TOO_LONG` · 401 `AUTH_REQUIRED` · 403 `NOT_CHAT_PARTICIPANT` · 404 `NOT_FOUND` · 409 `CHAT_CLOSED` |
| GET | `/api/me/notifications?after=&limit=` | US-21, US-30, US-47, US-48, US-49 | A | 200 (body: §4.3b) | 400 `VALIDATION_FAILED` (bad `limit` or `after`) · 401 `AUTH_REQUIRED` |
| POST | `/api/me/notifications/:id/read` | US-21/S3 | A (recipient) | 204 (repeat is a no-op 204) | 401 `AUTH_REQUIRED` · 404 `NOT_FOUND` (not yours, or unknown) |

### Payments

| Method | Path | Stories | Access | Success | Errors |
|---|---|---|---|---|---|
| GET | `/api/me/balance` | US-26, US-34 | S+ · C | 200 (body: §4.1a) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED`, `STUDENT_NOT_VERIFIED` |
| GET | `/api/me/finance` | US-35, US-34 | S+ | 200 (body: §4.1b) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN` (a customer too), `EMAIL_NOT_CONFIRMED`, `STUDENT_NOT_VERIFIED` · 500 `INTERNAL_ERROR` (a done task without a price split, OQ-39 a) |
| POST | `/api/me/balance/sandbox-topup` | US-26 (OQ-09) | C | 200 (body: §4.1a) | 400 `VALIDATION_FAILED` · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED` · 429 `RATE_LIMITED` |
| POST | `/api/me/withdrawals` | US-36 | S+ | 201 (body: §4.1c) | 400 `CARD_INVALID`, `VALIDATION_FAILED` (amount) · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED`, `STUDENT_NOT_VERIFIED` · 422 `INSUFFICIENT_BALANCE` · 429 `RATE_LIMITED` |
| GET | `/api/me/withdrawals` | US-36 | S+ | 200 (body: §4.1c) | 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `EMAIL_NOT_CONFIRMED`, `STUDENT_NOT_VERIFIED` |

### Moderation and admin

All return 401 without a session and **403 `ROLE_FORBIDDEN`** for non-moderators (US-39/S3).

| Method | Path | Stories | Success | Errors |
|---|---|---|---|---|
| GET | `/api/mod/verifications?status=pending` | US-39 | 200 (body: §4.8b) | 400 `VALIDATION_FAILED` (bad `status`) |
| POST | `/api/mod/verifications/:id/approve` | US-39/S1, US-09 | 200 (body: §4.8b) | 404 `NOT_FOUND` · 409 `ALREADY_DECIDED` |
| POST | `/api/mod/verifications/:id/reject` | US-39/S2, US-41/S2 | 200 (body: §4.8b) | 404 `NOT_FOUND` · 400 `REASON_REQUIRED` · 409 `ALREADY_DECIDED` |
| POST | `/api/mod/users/:id/revoke-student` | A-18 | 200 | 409 `INVALID_TRANSITION` |
| GET | `/api/mod/tasks?status=pending_moderation` | US-40 | 200 (body: §4.14a) | 400 `VALIDATION_FAILED` (bad `status`) |
| POST | `/api/mod/tasks/:id/publish` | US-40/S1, US-49/S1 | 200 (body: §4.14a) | 404 `NOT_FOUND` · 409 `ALREADY_DECIDED` |
| POST | `/api/mod/tasks/:id/reject` | US-40/S2, US-15/S2 | 200 | 400 `REASON_REQUIRED` · 404 `NOT_FOUND` · 409 `ALREADY_DECIDED` (`TASK_HAS_EXECUTOR` is unreachable here in the MVP: the unpublish of G-17 is not built, OQ-43 c) |
| POST | `/api/mod/tasks/:id/resolve` (`release` \| `refund`) | A-09 (OQ-08) | 200 | 409 `INVALID_TRANSITION` |
| GET | `/api/mod/withdrawals?status=requested` | US-36, A-10 (OQ-10) | 200 (body: §4.1d) | 400 `VALIDATION_FAILED` (bad `status`) |
| POST | `/api/mod/withdrawals/:id/mark-paid` and `/reject` | US-36, A-10 (OQ-10) | 200 (body: §4.1d) | 400 `REASON_REQUIRED` (reject) · 404 `NOT_FOUND` · 409 `ALREADY_DECIDED` |
| GET, PUT | `/api/mod/settings` | US-03/S3 | 200 (body: §4.1e), `Cache-Control: no-store` | 400 `VALIDATION_FAILED` (PUT) · 401 `AUTH_REQUIRED` · 403 `ROLE_FORBIDDEN`, `ORIGIN_MISMATCH` (PUT) |
| GET, POST, DELETE | `/api/mod/university-domains` | A-17 | 200, 201, 204 | 409 `DOMAIN_EXISTS` |

### Development only

| Method | Path | Purpose | Access |
|---|---|---|---|
| GET | `/api/dev/outbox` | Shows sent emails and confirmation links (ADR-0006) | Only when `NODE_ENV !== 'production'`. Returns 404 otherwise. |

---

## 2. Error format

One shape for every error (ADR-0005):

```json
{
  "error": {
    "code": "PRICE_BELOW_MIN",
    "message": "Мінімальна вартість завдання — 50 грн",
    "details": [{ "field": "priceKopecks", "code": "PRICE_BELOW_MIN" }]
  }
}
```

- `code` is stable. **The UI keys its behaviour and text on `code`**, not on `message`.
- `message` is a Ukrainian default from `messages.uk.ts`, the same file the UI uses.
- `details` is present only for 400 errors, one entry per invalid field.

## 3. Error code dictionary

Messages marked **[AC]** are quoted from a Gherkin scenario and must match exactly. The others are proposed.

| HTTP | Code | When | Message (uk) | Source |
|---|---|---|---|---|
| 400 | `VALIDATION_FAILED` | Generic schema failure. `details` lists the fields. | «Перевірте правильність заповнення полів» | US-16/S2, US-17/S3 |
| 400 | `EMAIL_DOMAIN_NOT_ALLOWED` | A student email is not on the university allow-list. | **[AC]** «Дозволено реєстрацію лише з використанням університетської електронної пошти» | US-06/S2 |
| 400 | `TOKEN_INVALID` | Unknown or used confirmation or reset token, or a token of the other kind. | «Посилання недійсне» | US-07, US-51/S2 |
| 400 | `TOKEN_EXPIRED` | Token past its lifetime (24 h for confirmation, 1 h for reset). The UI offers a resend or a new reset request. | «Термін дії посилання минув. Надіслати лист повторно?» | US-07/S2, US-51/S2 |
| 400 | `FILE_TYPE_NOT_ALLOWED` | Document not JPG/PNG/PDF, or result is an executable. | «Дозволено лише зображення або PDF» (documents) · «Цей тип файлу заборонено з міркувань безпеки» (results) | US-08/S2, US-27/S2 |
| 400 | `FILE_TOO_LARGE` | Over 10 MB (document) or 50 MB (result). | **[AC]** «Файл занадто великий. Максимальний розмір — 10 МБ» (50 МБ for results) | US-08/S3, US-27/S3 |
| 400 | `TOO_MANY_FILES` | More than 10 files in one result version. | «Забагато файлів у результаті» | domain-model [prop] |
| 400 | `SKILL_EMPTY` | Empty skill. | «Навичка не може бути порожньою» | US-10/S2 |
| 400 | `SKILLS_LIMIT` | More than 20 skills. | «Досягнуто ліміту навичок (20)» | US-10/S3 |
| 400 | `BIO_TOO_LONG` | Bio over 500 characters. | «Текст «Про мене» перевищує 500 символів» | US-11/S2 |
| 400 | `TITLE_TOO_SHORT` | Title under 5 characters. | «Назва занадто коротка» | US-16/S3 |
| 400 | `PRICE_BELOW_MIN` | Price below the minimum. | «Мінімальна вартість завдання — 50 грн» | US-17/S2 |
| 400 | `PRICE_ABOVE_MAX` | Price above the maximum. | «Ціна перевищує допустимий ліміт» | US-17/CL |
| 400 | `DEADLINE_IN_PAST` | Deadline not in the future. | «Строк має бути в майбутньому» | domain-model [prop] |
| 400 | `NOTE_TOO_LONG` | Note over 500 characters. | «Записка перевищує допустиму довжину» | US-19/S2 |
| 400 | `COMMENT_REQUIRED` | Return without a comment. | **[AC]** «Коментар до доопрацювання є обов'язковим» | US-32/S3, US-33/S2 |
| 400 | `COMMENT_TOO_LONG` | Comment over 2000 characters. | «Коментар перевищує допустиму довжину» | US-33/S3 |
| 400 | `MESSAGE_EMPTY` | Empty chat message. | «Повідомлення не може бути порожнім» | US-23/S2 |
| 400 | `MESSAGE_TOO_LONG` | Message over 2000 characters. | «Повідомлення занадто довге» | domain-model [prop] |
| 400 | `REASON_REQUIRED` | Moderator rejection without a reason. | «Вкажіть причину відхилення» | US-39/S2, US-40/S2 |
| 400 | `CARD_INVALID` | Not 16 digits, or the Luhn check fails. | «Невірний формат української банківської картки» | US-36/S2 |
| 401 | `AUTH_REQUIRED` | No or expired session. The UI redirects to `/login`. | «Увійдіть, щоб продовжити» | US-12/S3 |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password. | «Невірна пошта або пароль» | US-45/S2 |
| 403 | `ROLE_FORBIDDEN` | Wrong role for the endpoint (for example a student opening `/api/mod/*`). | «Доступ заборонено» | US-39/S3 |
| 403 | `ORIGIN_MISMATCH` | CSRF check failed. | «Доступ заборонено» | ADR-0006 |
| 403 | `EMAIL_NOT_CONFIRMED` | Action needs a confirmed email. | «Спершу підтвердіть пошту» | US-08/S1 |
| 403 | `STUDENT_NOT_VERIFIED` | Action needs a verified student. The UI links to `/me/verification`. | «Завершіть верифікацію статусу студента» | US-18/S3 |
| 403 | `NOT_TASK_OWNER` | Not the customer who owns the task. | «Доступ заборонено» | US-31/S2 |
| 403 | `NOT_EXECUTOR` | Not the executor of the task. | «Доступ заборонено» | US-27 |
| 403 | `NOT_CHAT_PARTICIPANT` | Neither the owner nor the executor. | «Доступ заборонено» | US-23/S3 |
| 403 | `FILE_FORBIDDEN` | No right to download the file. | «Доступ заборонено» | NFR-07 |
| 404 | `NOT_FOUND` | The resource does not exist or must not be revealed. | «Не знайдено» | US-14 |
| 409 | `EMAIL_TAKEN` | Email already registered. | **[AC]** «Ця електронна пошта вже використовується» | US-06/S3 |
| 409 | `EMAIL_ALREADY_CONFIRMED` | Resend after confirmation. | «Пошту вже підтверджено» | US-07 |
| 409 | `VERIFICATION_PENDING` | A request is already waiting. | «Ваш документ уже очікує перевірки» | INV-04 |
| 409 | `ALREADY_VERIFIED` | Already a verified student. | «Статус студента вже підтверджено» | US-08 |
| 409 | `ALREADY_APPLIED` | Second application to the same task. | **[AC]** «Ви вже подали відгук на це завдання» | US-18/S2 |
| 409 | `TASK_NOT_OPEN` | Apply: the task left the feed between the visibility check and the insert (taken, unpublished or expired in that moment); a task already out of the feed is 404 `NOT_FOUND` (OQ-24). Assign: the task is not `published`, its deadline has passed, or its price changed since it was read. | «Завдання вже недоступне» | US-18/S1, US-25 |
| 409 | `TASK_ALREADY_ASSIGNED` | An executor is already selected. | «Виконавця вже обрано» | US-25/S2 |
| 409 | `TASK_HAS_EXECUTOR` | Delete or unpublish after an executor was selected. | «Завдання з виконавцем не можна видалити» | US-22/S2 |
| 409 | `APPLICATION_NOT_PENDING` | The application was already decided. | «Рішення щодо відгуку вже ухвалено» | US-20 |
| 409 | `RESULT_LOCKED` | Changing the files of a submitted or returned version (INV-16), or any file of a task in review. | «Результат на перевірці, редагування заблоковано» | US-29/S3 |
| 409 | `NO_RESULT_FILES` | Submit without files. | «Додайте файл результату» | US-28/S2 |
| 409 | `ALREADY_IN_REVIEW` | Submitting again while in `in_review`. | «Результат уже на перевірці» | US-28/S3 |
| 409 | `TASK_NOT_IN_REVIEW` | Accept or return when not in `in_review`. | «Немає результату на перевірці» | US-32/CL |
| 409 | `TASK_ALREADY_DONE` | Accept or return after `done`. | «Угоду вже завершено» | US-31/S3, US-32/S2 |
| 409 | `CHAT_CLOSED` | Writing after `done` or `cancelled`, or before an executor is chosen (the chat is not open yet). | «Чат закрито» | A-20 |
| 409 | `ALREADY_DECIDED` | Second moderator decision. | «Рішення вже ухвалено» | NFR-18 |
| 409 | `DOMAIN_EXISTS` | Duplicate university domain. | «Домен уже є у списку» | A-17 |
| 409 | `INVALID_TRANSITION` | Any other illegal state change. | «Дія недоступна в поточному статусі» | domain-model §3 |
| 422 | `INSUFFICIENT_FUNDS` | Customer balance is below the task price when selecting. Selection is cancelled. | **[AC]** «Недостатньо коштів» | US-26/S2 |
| 422 | `INSUFFICIENT_BALANCE` | Withdrawal above the available balance. | **[AC]** «Недостатньо коштів на балансі для виведення» | US-36/S3 |
| 429 | `RATE_LIMITED` | Too many register, login or resend attempts. | «Забагато спроб. Спробуйте пізніше» | US-45/S3, NFR-13 |
| 500 | `INTERNAL_ERROR` | Unexpected failure. The whole transaction is rolled back, so no notification is sent and no status changes. No internals in the response. | «Щось пішло не так. Спробуйте пізніше» | US-21/S2, US-30/S2, US-34/S2 |

The 422, 429 and 500 codes go beyond the requested 400–409 set. They follow the ADR-0005 status mapping (422 is a business rule with valid input, 429 is a rate limit, 500 is an unexpected failure).

---

## 4. Examples of non-trivial endpoints

### 4.1 `POST /api/tasks/:id/assign` (select executor and reserve funds)

This is one transaction: escrow hold, task `in_progress`, the chosen application `accepted`, the others `rejected`, and a notification (INV-11).

The request carries an idempotency key, so a double-click or retry returns the same result (US-26/S3). The `Idempotency-Key` header is a client-made value of 8 to 100 characters (a UUID). With the same key again the first result is returned and nothing is charged twice. A key already used for another task is 400, also when two requests race for it. The same key with a different `applicationId` for the same task still returns the first result: the key names the attempt, not the application. For a repeat, the key is looked up first, so the `applicationId` of the repeat is not checked at all: even an id that belongs to another task gets the first result (200). It is harmless, because nothing is written or charged on a repeat. Without the header the server makes a key, so the first call works and a repeat is 409 `TASK_ALREADY_ASSIGNED` (OQ-32). Access is checked before the body: another customer's task is 403 even with a bad body.

The steps, all in one transaction (INV-10, INV-11, INV-12): the task `published` → `in_progress` with the executor (the deadline must still be in the future, else 409 `TASK_NOT_OPEN`); the chosen `sent` application → `accepted` (409 `APPLICATION_NOT_PENDING` if it was decided); the conditional debit of the customer's balance, the escrow `held` and the `hold` ledger entry (422 `INSUFFICIENT_FUNDS` rolls everything back); every other `sent` application → `rejected`; the notification to the student.

```http
POST /api/tasks/7d0c…/assign
Content-Type: application/json
Idempotency-Key: 3f6a2b1e-…

{ "applicationId": "a91e…" }
```

```json
200 OK
{
  "task": { "id": "7d0c…", "status": "in_progress", "executorId": "u-55…", "priceKopecks": 50000 },
  "escrow": { "id": "e-12…", "status": "held", "amountKopecks": 50000 },
  "applications": { "accepted": "a91e…", "rejectedCount": 3 }
}
```

The customer's sandbox balance is 300 UAH but the price is 500 UAH (US-26/S2). Nothing changes:

```json
422 Unprocessable Entity
{ "error": { "code": "INSUFFICIENT_FUNDS", "message": "Недостатньо коштів" } }
```

Another tab already assigned an executor (US-25/S2):

```json
409 Conflict
{ "error": { "code": "TASK_ALREADY_ASSIGNED", "message": "Виконавця вже обрано" } }
```

### 4.1a `GET /api/me/balance` and `POST /api/me/balance/sandbox-topup` (US-26)

`GET` returns the caller's available balance in kopecks, 0 if there is no balance yet. The answer has `Cache-Control: no-store`, so a balance that just changed shows on the next request. Access "S+ · C": a customer with a confirmed email, or a verified student. Each reads only their own balance. US-34 shows the student's earnings through the same endpoint.

`POST` is the **sandbox** funding (OQ-09, A-06): money from nowhere, so a customer can reserve a task before any real payment exists. Access "C" (a customer with a confirmed email). The page says it is a test mode. The body is `{ "amountKopecks": 50000 }`: a whole number from 100 (1 UAH) to 2 000 000 (20 000 UAH), anything else is 400 `VALIDATION_FAILED`. The balance never passes 1 000 000 000 kopecks (10 000 000 UAH), well inside the 32-bit integer of the column: a top-up that would pass it is 400 `VALIDATION_FAILED` and changes nothing. At most 30 top-ups a minute per client address, else 429 `RATE_LIMITED`. The owner is the session and the ledger kind is fixed, so other keys are ignored. It is one transaction: the balance goes up and a positive `topup` ledger entry is written, so the balance equals the sum of its entries (INV-20). It is not idempotent: each call is a top-up. It is not part of the `PaymentProvider` port.

```json
200 OK
{ "balance": { "availableKopecks": 50000 } }
```

### 4.1b `GET /api/me/finance` (US-35, US-34)

The student's money in one answer: the balance that is available to withdraw, and the breakdown of every task they were paid for. Access "S+" only: a customer is 403 `ROLE_FORBIDDEN` (unlike `GET /api/me/balance`, which a customer may also read), and a student goes through the same checks as for the balance (401 `AUTH_REQUIRED`, 403 `EMAIL_NOT_CONFIRMED`, 403 `STUDENT_NOT_VERIFIED`). The answer has `Cache-Control: no-store`. There is no query and no body.

- `balance.availableKopecks` is the same number as in `GET /api/me/balance` (0 if there is no balance yet).
- `tasks` holds only the caller's own tasks (`executor` is the caller) that are `done`. A task that is not `done`, and every task of another student, is never in it.
- Newest first, by the time of the payment, then by `taskId` descending for a tie. No pagination: the full list, at most 100 items, the same limit as `GET /api/me/work` (`LIMITS.myWorkMax`).
- The three amounts come from the task, not from today's rate (A-07, INV-08): `grossKopecks` is `price_kopecks`, `commissionKopecks` and `netKopecks` are the snapshot taken at publication, so `grossKopecks = commissionKopecks + netKopecks` exactly. Nothing is recalculated. `commissionKopecks` is 0 when the commission was 0 (OQ-39 b).
- `paidAt` is the time the task was completed (`completed_at`): the accept writes it in the same transaction as the `payout` entry (INV-18), so it is the time of the payment. ISO 8601, UTC.
- A `done` task without a price split cannot be accepted (OQ-39 a), so it should not exist. If one does, the answer is 500 `INTERNAL_ERROR`, logged, with no internals in the body: it is neither recomputed nor left out.

```json
200 OK
{ "balance": { "availableKopecks": 90000 },
  "tasks": [ { "taskId": "7d0c…", "title": "Логотип для кав’ярні",
               "grossKopecks": 100000, "commissionKopecks": 10000, "netKopecks": 90000,
               "paidAt": "2026-11-18T10:00:00Z" } ] }
```

### 4.1c `POST /api/me/withdrawals` and `GET /api/me/withdrawals` (US-36)

A verified student asks to withdraw money from the available balance to a Ukrainian bank card. The MVP pays out by hand: the request waits for a moderator (§4.1d, A-10, OQ-10). Access "S+", the same checks as `GET /api/me/finance` (§4.1b). The access check runs before the body is validated, so a customer learns nothing about the rules of the body (403 before 400).

```json
POST /api/me/withdrawals
{ "amountKopecks": 50000, "cardNumber": "4111 1111 1111 1111" }
```

- `amountKopecks` is a positive integer (400 `VALIDATION_FAILED` otherwise). `cardNumber` is 16 digits with a valid Luhn checksum; spaces are ignored (400 `CARD_INVALID` otherwise, US-36/S2). Whether the issuer is a Ukrainian bank cannot be checked without issuer (BIN) data: it is **not** checked (W-13, OQ-13). Unknown keys are stripped.
- **One transaction** (ADR-0007): the conditional debit `available >= amount` of the student's balance (no row, or too little: 422 `INSUFFICIENT_BALANCE`, nothing changes, US-36/S3), the request `requested` with the full card number and its last four digits, and a negative `withdrawal` ledger entry with the request's id. The balance always equals the sum of its entries (INV-20). Two requests at once that together exceed the balance give one 201 and one 422.
- The money leaves the available balance at once: it cannot be spent twice while the request waits (A-10).
- **The full card number is never returned** to the student, in any answer. Only `cardLast4`. It is kept only while the request is `requested`, so the moderator can pay it, and the database clears it when the request is processed (`withdrawals_card_retention_check`).
- Limited to 10 requests a minute per user (429 `RATE_LIMITED`).

```json
201 Created
{ "withdrawal": { "id": "w-1…", "amountKopecks": 50000, "cardLast4": "1111", "status": "requested",
                  "createdAt": "2026-11-19T10:00:00Z", "processedAt": null, "reason": null },
  "balance": { "availableKopecks": 40000 } }
```

`GET /api/me/withdrawals` gives the caller's own requests only, newest first, at most 100 (`LIMITS.withdrawalsMax`), in the same shape: `{ "withdrawals": [ … ] }`. `reason` is the moderator's reason of a `rejected` request, `null` otherwise. The display labels are `WITHDRAWAL_STATUS_LABELS_UK`: «Очікує виплати», «Виплачено», «Відхилено».

### 4.1d Withdrawal processing by a moderator (US-36, A-10, OQ-10)

No story covers who pays a request out (OQ-10). The MVP decision A-10: a moderator pays it by hand outside the platform and records the result here. Moderators only (INV-25): 401 without a session, 403 `ROLE_FORBIDDEN` for anyone else.

- `GET /api/mod/withdrawals?status=requested` (`status` is `requested`, the default, `paid` or `rejected`; anything else is 400 `VALIDATION_FAILED`): oldest first, so the queue is served in order, at most 100. Each item adds the student `{ id, displayName }` and, **only while it is `requested`**, the full `cardNumber`, which the moderator needs to make the payment (OQ-42). A processed request has `cardNumber: null`.
- `POST /api/mod/withdrawals/:id/mark-paid` (empty body): one transaction, the conditional update `requested` → `paid` that also clears the card number and sets `processedBy` and `processedAt`, and an audit event `withdrawal.paid`. No balance changes: the money already left at request time.
- `POST /api/mod/withdrawals/:id/reject` `{ "reason": "…" }` (1 to 500 characters, 400 `REASON_REQUIRED` when empty): one transaction, the conditional update `requested` → `rejected` with the reason, the card number cleared, the amount credited back to the student's balance with a positive `withdrawal_reversal` entry (INV-20), and an audit event `withdrawal.rejected`.
- Both decide only a request that is still `requested`: the first decision wins and a second, or two at once, is 409 `ALREADY_DECIDED` with no change (INV-24). An unknown id is 404 `NOT_FOUND`. The answer is `{ "withdrawal": { … } }` in the shape of the list.
- The student gets no notification yet: `withdrawal_processed` is proposed with no story (A-15). The status is seen in `GET /api/me/withdrawals`.

### 4.1e Commission setting: `GET /api/public/settings`, `GET` and `PUT /api/mod/settings` (US-03)

The one setting built in the MVP is the commission rate. The body of all three answers is the same: `{ "commissionBp": 1000 }`, an integer in basis points (1000 = 10 %). Before anyone sets it the answer is `LIMITS.commissionBp.default` (1000). The page shows it as digits (`10%`, `12,5%`).

- `GET /api/public/settings`: no session needed, `Cache-Control: no-store`, so a rate changed by the moderator shows on the next load of `/terms` with no stale cache (US-03 sc.3). The body has only the rate: no who and when. A stored value that is not an integer in `LIMITS.commissionBp.min..max` (0..5000) is never sent or used: 500 `INTERNAL_ERROR`, logged (the same rule as the publish of US-40, INV-08).
- `GET /api/mod/settings`: the same body for the moderator's form. Moderators only (INV-25): 401 without a session, 403 `ROLE_FORBIDDEN` for anyone else. The role is checked before anything else.
- `PUT /api/mod/settings` `{ "commissionBp": 1500 }`: the rate must be an integer in 0..5000, otherwise 400 `VALIDATION_FAILED` and nothing changes. **Only `commissionBp` is writable** (OQ-47): any other key is dropped by the schema, so the price limits cannot be set here. One transaction: the upsert of the row `commission_bp` (`updated_by` is the moderator) and an audit event `settings.update` with `{ from, to }`. The last change wins. The new rate is for tasks published afterwards; a published task keeps its snapshot (INV-08). A PUT from another origin is 403 `ORIGIN_MISMATCH` (ADR-0006).

### 4.2 `POST /api/tasks/:id/accept` (accept result)

The owner of the task accepts the result that the student sent for review (US-31). The body is empty and is not read: nothing in a request can set an amount, a status or an executor. It is **one transaction** (INV-18, INV-23): any failure leaves the task `in_review`, the escrow `held` and nothing credited, and the error is logged (US-34/S2, W-06). The steps, in this order:

1. the task goes `in_review` → `done` with `completedAt`, by a conditional update that is the first write and so also the lock. The deal already closed is 409 `TASK_ALREADY_DONE`; any other state (in progress, in revision, not assigned, cancelled) is 409 `TASK_NOT_IN_REVIEW`;
2. the price split stored on the task at publication must exist and add up to the price. A task without it (published before US-40 writes it, OQ-22) is **not** accepted and the amount is never computed from today's rate: 500 `INTERNAL_ERROR`, logged, nothing changes (OQ-39);
3. the version under review goes `submitted` → `accepted` with `decidedAt`;
4. the escrow is released through the `PaymentProvider` port (the sandbox moves no money outside the ledger): `held` → `released`; the student's balance goes up by `net` with a `payout` ledger entry; the platform's balance (`platform`) by `commission` with a `commission` entry, which is not written when the commission is 0. Both credits are conditional writes under the same limit as a top-up (`LIMITS.balanceMaxKopecks`): a credit that would pass it is refused like a broken invariant, 500 `INTERNAL_ERROR`, logged, and the whole accept is rolled back (OQ-39). The customer was already debited by the hold, so `-price + net + commission = 0` and every balance equals the sum of its ledger entries (INV-20);
5. the experience record of the student is created: the title and the description of the task and the completion time (US-37, one per task, INV-21). It is shown in the public profile, newest first, with the mark «Підтверджено платформою CtoC» (§4.9, US-37, US-38);
6. the notification «Ваш результат прийнято замовником! Оплату нараховано» is written for the student, as the last step, so it is only said when the payout is in (US-30, §4.3b).

Errors: 401 no session · 403 `NOT_TASK_OWNER` for anyone but the owner, also the executor and any student (US-31/S2) · 404 unknown task · 409 as above · 500 `INTERNAL_ERROR` when a step fails or an invariant is broken (no split, no held escrow, no submitted version). Calling it again returns 409 `TASK_ALREADY_DONE` without any change, so a double click, two tabs or two requests at once give one 200 and the rest 409, exactly one payout, one commission, one record and one notification (US-31/S3, US-34/S3, INV-19). Only the database may refuse a second payout, commission or record too: the unique indexes `(task_id, kind)` of the ledger and `task_id` of the experience record.

```http
POST /api/tasks/7d0c…/accept
Content-Type: application/json

{}
```

```json
200 OK
{
  "task": { "id": "7d0c…", "status": "done", "completedAt": "2026-11-20T14:03:11Z" },
  "payout": { "grossKopecks": 100000, "commissionKopecks": 10000, "netKopecks": 90000 },
  "experienceRecordId": "x-41…"
}
```

A user who is not the owner calls it (US-31/S2):

```json
403 Forbidden
{ "error": { "code": "NOT_TASK_OWNER", "message": "Доступ заборонено" } }
```

### 4.2a `POST /api/tasks/:id/return` (return for revision)

The owner of the task sends the result that is under review back to the student, with a required comment (US-32, US-33). Body: `{ "comment": "…" }`.

```http
POST /api/tasks/7d0c…/return
Content-Type: application/json

{ "comment": "Додайте висновки та виправте шапку документа" }
```

```json
200 OK
{ "task": { "id": "7d0c…", "status": "revision" },
  "result": { "version": 1, "status": "returned", "revisionComment": "Додайте висновки та виправте шапку документа",
              "submittedAt": "2026-11-13T10:00:00Z",
              "lastReturn": { "version": 1, "comment": "Додайте висновки та виправте шапку документа", "returnedAt": "2026-11-14T10:00:00Z" },
              "files": [ … ] } }
```

**The order of the checks** (decided by the product owner): access first, then the comment, then the state of the task.
1. 401 without a session; 404 for an unknown task; 403 `NOT_TASK_OWNER` for anyone but the owner, also the executor and any student. This runs before the body is read, so a stranger learns nothing about the comment rules;
2. the comment, with `returnForRevisionSchema` of `@ctoc/shared`, which the page uses too: it is trimmed, then it must be 1 to 2000 characters. A missing field, an empty string, or only spaces is 400 `COMMENT_REQUIRED` («Коментар до доопрацювання є обов'язковим»); more than 2000 characters (after trimming) is 400 `COMMENT_TOO_LONG` («Коментар перевищує допустиму довжину»); a comment that is not a string (a number, `null`, an array, an object) is 400 `VALIDATION_FAILED`. The text is never cut;
3. the state of the task, inside the transaction. So a task that is `done` with a valid comment is 409 `TASK_ALREADY_DONE` (US-32/S2), while a task that is `done` with an empty comment is 400 `COMMENT_REQUIRED`.

**One transaction** (INV-17, INV-23); a failure at any step leaves the task in review:
1. the task goes `in_review` → `revision` by a conditional update that is the first write and so also the lock. The deal already closed is 409 `TASK_ALREADY_DONE`; any other state (in progress, already in revision, not assigned, cancelled) is 409 `TASK_NOT_IN_REVIEW`;
2. the version under review goes `submitted` → `returned`, with the comment and `decidedAt`. If there is none, or the task has no executor, it is a broken invariant: logged, 500 `INTERNAL_ERROR`, rolled back;
3. the notification `result_returned` is written for the student (§4.3b), as the last step.

It changes **no escrow, balance, ledger entry or experience record**: the money stays held until the result is accepted. The files of the returned version are fixed (INV-16); the student's next upload opens a new draft, version N+1, which starts empty (OQ-36). A second return, or a return and an accept at the same time, give one 200 and the rest 409: both are conditional updates of the same row, so only one wins, and a lost accept pays nothing, a lost return changes nothing (INV-18).

`lastReturn` is the latest comment of the customer. `GET /api/tasks/:id/result` (§4.14) and the answer of an upload give it **while the task is in revision**, for the executor and for the owner, so the student keeps reading it after a new draft was started, when the current version has no comment of its own. At any other time it is `null`.

### 4.3 `POST /api/tasks/:id/applications` with a forged price

The schema has no `price` field, so it is stripped. The application uses the customer's price (US-42/S2, US-13/S2).

```http
POST /api/tasks/7d0c…/applications
Content-Type: application/json

{ "note": "Маю досвід у подібних лабораторних роботах", "priceKopecks": 100 }
```

```json
201 Created
{ "application": { "id": "a91e…", "taskId": "7d0c…", "status": "sent",
                   "note": "Маю досвід у подібних лабораторних роботах",
                   "createdAt": "2026-11-12T09:15:00Z" } }
```

A second call (US-18/S2):

```json
409 Conflict
{ "error": { "code": "ALREADY_APPLIED", "message": "Ви вже подали відгук на це завдання" } }
```

US-47. In the same transaction that stores the application, the owner of the task gets a notification `application_received` (§4.3b), through `notifyApplicationReceived(tx, …)`. A refused application (409 `ALREADY_APPLIED`, 409 `TASK_NOT_OPEN`, 403, 404) rolls back and tells no one. Every application makes its own notification, there is no grouping.

### 4.3a `GET /api/me/applications` (my applications)

US-20. The caller's own applications, newest first, at most 100 (OQ-26). Access "S-": a student with a confirmed email, verified or not. The status is the stored one (`sent`, `accepted`, `rejected`); the UI shows «Надіслано», «Прийнято», «Відхилено».

```json
200 OK
{ "applications": [
  { "id": "a91e…", "taskId": "7d0c…", "status": "sent", "note": null,
    "createdAt": "2026-11-12T09:15:00Z",
    "task": { "id": "7d0c…", "title": "Логотип для кав’ярні", "priceKopecks": 50000 } }
] }
```

### 4.3b `GET /api/me/notifications` (notification centre)

US-21. The caller's own notifications (ids are UUIDv7, so they sort by time). Without `after`: every unread one first (up to 200, newest first), then the newest read ones, `limit` of them (default 20, at most 50). So an old unread notification is listed however many newer read ones exist (sc.3). With `after=<id>`: only the rows newer than that id, newest first, at most `limit`, for polling. `text` is built by the server from `type` and `payload`.

```json
200 OK
{ "notifications": [
  { "id": "0192…", "type": "executor_selected",
    "text": "Вас обрано виконавцем завдання Парсер сайту",
    "payload": { "taskId": "7d0c…", "taskTitle": "Парсер сайту" },
    "read": false, "createdAt": "2026-11-12T09:15:00Z" }
] }
```

A notification is created inside the business transaction it reports (INV-23), through `notifyExecutorSelected(tx, …)` of the notifications service. If that transaction fails, no notification exists (US-21/S2).

**Emails to the task owner (US-47, US-48, US-49, OQ-51).** Three of these notifications are also sent by email through the `Mailer` (Brevo or SMTP when configured, otherwise the console and the dev outbox), in Ukrainian, to the owner's address; the in-app notification stays and is unchanged. Every other notification stays in-app only (A-15).

| Event | Subject | Text | Link (`APP_URL` + path) |
|---|---|---|---|
| a student applied (US-47) | «Новий відгук на завдання «Назва»» | «Студент подав відгук на ваше завдання «Назва». Переглянути кандидатів: …» | `/c/tasks/:taskId` |
| a result version was submitted (US-48, each version) | «Студент надіслав результат за завданням «Назва» на перевірку» | the same sentence and «… можна на сторінці завдання: …» | `/c/tasks/:taskId` |
| the task was published (US-49) | «Ваше завдання «Назва» опубліковано» | the same sentence and «Сторінка завдання: …» | `/c/tasks/:taskId` |
| the task was rejected (US-49) | «Ваше завдання «Назва» відхилено» | «Ваше завдання «Назва» відхилено. Причина: [the saved reason, word for word]» and the link | `/c/tasks/:taskId` |

- **When.** One email per successful event, sent **after** the transaction that caused it has committed (never inside it, so a rollback sends nothing). A refused, repeated or lost-race action (409, 403, 404, 400, a rolled-back 500) sends none. The web and Telegram decisions on a task both run `publishTask` / `rejectTask`, which send the email, so the owner gets one whichever entrance decided.
- **Failure.** A delivery error is logged (never the address or the text) and swallowed: the saved action, the in-app notification and the answer to the caller are unchanged. There is no retry or queue in the MVP, so a failed email is lost.
- **Links** are built from `APP_URL` (a trailing slash is dropped; the local default is `http://localhost:5173`). The subject is one line whatever the title holds.

The types that exist, with the text of each (the text is built by the server from the type and the payload, the UI shows it as it is):

| `type` | Who gets it | `text` | `payload` | Link on `/notifications` |
|---|---|---|---|---|
| `executor_selected` | the selected student (US-21) | «Вас обрано виконавцем завдання [Назва]» | `{ taskId, taskTitle }` | `/work/:taskId` |
| `application_received` | the customer who owns the task (US-47) | «Новий відгук на завдання «[Назва]»» | `{ taskId, taskTitle }` | `/c/tasks/:taskId` (the candidates, US-24) |
| `result_submitted` | the customer who owns the task (US-28, US-48) | «Студент надіслав результат за завданням «[Назва]» на перевірку» | `{ taskId, taskTitle }` | `/c/tasks/:taskId` |
| `message_received` | the other participant of the chat, the customer or the student | «Нове повідомлення в чаті завдання «[Назва]»» (the text of the message is not in it) | `{ taskId, taskTitle, forCustomer }` | `/c/tasks/:taskId` for the customer, `/work/:taskId` for the student. Created in the transaction of the message; none is added while an unread one of the same task exists. One email, after the commit, only when a notification was created |
| `result_returned` | the executor, the student (US-33) | «Замовник повернув результат на доопрацювання за завданням «[Назва]»» (the comment is not in it: the task card shows it) | `{ taskId, taskTitle }` | `/work/:taskId` |
| `result_accepted` | the executor, the student (US-30) | «Ваш результат прийнято замовником! Оплату нараховано» (fixed, the title is only in the payload) | `{ taskId, taskTitle }` | `/work/:taskId` |

`result_accepted` is written by `notifyResultAccepted(tx, executorId, task)` on the transaction of the accept. It writes only the row: it opens no transaction and changes no task, escrow, balance or ledger. It is called by `POST /api/tasks/:id/accept` (§4.2, US-31) as the last step of the transaction that also credits the payout, because the text says «Оплату нараховано» (INV-18, OQ-38). A payload that does not have the expected shape gets the neutral text «Нове сповіщення» and no link.

### 4.3c Chat of a task (US-23)

`GET /api/tasks/:id/messages?after=<id>` and `POST /api/tasks/:id/messages`. Access "Own · Ex": the customer who owns the task and its executor (INV-22). Access is checked before the query or the body: an outsider with a bad body gets 403, not 400. An unknown task is 404.

- The chat is open from assignment (`in_progress`, `in_review`, `revision`) and read-only after `done` or `cancelled`. Before an executor is chosen it is not open: GET is 200 with an empty list, POST is 409 `CHAT_CLOSED` (OQ-30).
- GET returns the messages oldest first, at most 100. Without `after` it is the latest 100. With `after=<id>` only the messages newer than that id, for polling. The web app polls every 5 seconds (W-18).
- POST takes `{ "body": "…" }`, trimmed, 1 to 2000 characters counted as Unicode code points (an emoji is one). The sender is the session and the task is the URL; other keys are ignored. The send is one transaction: a conditional update that proves the sender is a participant and the chat is still open, then the insert.
- A message shows `mine` (for the caller) and `from` (`customer` or `executor`). No names, ids of the other side or emails.

```json
201 Created
{ "message": { "id": "0192…", "body": "Добрий день! Уточніть формат файлів.",
               "createdAt": "2026-11-12T09:15:00Z", "mine": true, "from": "executor" } }

200 OK
{ "messages": [ { "id": "0192…", "body": "Надішліть у форматі SVG",
                  "createdAt": "2026-11-12T09:20:00Z", "mine": false, "from": "customer" } ] }
```

```json
403 Forbidden
{ "error": { "code": "NOT_CHAT_PARTICIPANT", "message": "Доступ заборонено" } }
```

### 4.3d `GET /api/tasks/:id/applications` (the owner's candidate list, US-24)

Access "Own": the customer who owns the task. A student is 403 `ROLE_FORBIDDEN`. An unknown task and another customer's task are both 404 `NOT_FOUND` (US-50 sc.2, ADR-0006: the management page does not say that a task exists; it is the same body for both). The other owner actions (assign, accept, return, delete, chat) keep 403 `NOT_TASK_OWNER` until the product owner decides OQ-31(e) for all of them. The list is oldest first, at most 100. It is read-only. The task header (`task`) is there because the owner has no other endpoint for the task yet (OQ-31). It carries `deadlineAt` (the page turns the select off after it) and `hasExecutor` (a cancelled task that never had one shows no chat).

The answer has `truncated`: `true` when the task has more than 100 applicants and the list was cut, so the page can say so. Each applicant is the application (§4.3) plus the public profile of the student (§4.9): `verified` is `studentVerifiedAt IS NOT NULL` as it is now (INV-03), so a student whose verification was revoked after applying shows `false` (US-24/S2, W-01). No email, role or hash, and no price.

```json
200 OK
{ "task": { "id": "7d0c…", "title": "Логотип для кав’ярні", "status": "published", "priceKopecks": 50000,
            "deadlineAt": "2030-05-20T15:30:00Z", "hasExecutor": false, "moderationReason": null },
  "truncated": false,
  "applications": [
    { "id": "a91e…", "taskId": "7d0c…", "status": "sent", "note": "Маю досвід", "createdAt": "2026-11-12T09:15:00Z",
      "student": { "id": "5b2f…", "displayName": "Олена Коваль", "verified": true, "skills": ["HTML", "Java"], "bio": "Студентка 2 курсу" } }
  ] }
```

`task.moderationReason` is the text saved when a moderator rejected the task, exactly as saved (§4.14a, §4.8a): «Відхилено модератором» for the default Telegram button, or the custom reason typed on the web or in Telegram. It is `null` for every other status. The page `/c/tasks/:id` shows it next to the status «Відхилено» as «Причина: …» and shows nothing when there is none (an old row). Only the owner reads it (404 for anyone else).

The name links to `/u/:userId` (§4.9), a public page.

### 4.4 `POST /api/tasks` (create task, with field-level validation)

```http
POST /api/tasks
Content-Type: application/json

{ "title": "A", "description": "", "priceKopecks": 2000,
  "deadlineAt": "2026-12-01T18:00:00Z", "status": "published" }
```

```json
400 Bad Request
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Перевірте правильність заповнення полів",
    "details": [
      { "field": "title", "code": "TITLE_TOO_SHORT" },
      { "field": "description", "code": "VALIDATION_FAILED" },
      { "field": "priceKopecks", "code": "PRICE_BELOW_MIN" }
    ]
  }
}
```

The `status` field is stripped. A valid request always creates a task in `pending_moderation` (US-40/S3, INV-05).

Optional field `photoFileId` (a UUID from §4.4a). Without it the task is created as before. It must name a file of kind `task_photo` that the caller uploaded, that is not deleted and that no other task uses; anything else (unknown, malformed, someone else's, another kind, already used) is 400 `VALIDATION_FAILED` with `details: [{ "field": "photoFileId", "code": "VALIDATION_FAILED" }]` and no task is created. The link is the unique column `tasks.photo_file_id`, so two requests racing for one photo give one task and one 400 (ADR-0007). After the commit the task is posted to the moderators' Telegram group (§4.8a); a failed send never fails the creation.

### 4.4a `POST /api/me/task-photo` (the optional photo of a task)

Step one of an optional photo; the task itself stays a JSON request (§4.4). `multipart/form-data` with one field `file`. Access: a customer with a confirmed email (401 `AUTH_REQUIRED`, 403 `ROLE_FORBIDDEN`, 403 `EMAIL_NOT_CONFIRMED`), checked before the file is received. Rules: **JPG or PNG only**, recognised by the first bytes, not by the name or the claimed type (a PDF, an executable renamed to `.jpg` or an empty file is 400 `FILE_TYPE_NOT_ALLOWED` / `VALIDATION_FAILED`); at most `LIMITS.taskPhotoMaxBytes` (10 MB), one byte more is 400 `FILE_TOO_LARGE`. The form says «Дозволено лише зображення JPG або PNG» for the first, because the dictionary text of the code mentions PDF.

```json
201 Created
{ "photo": { "id": "f3a1…", "mime": "image/png", "sizeBytes": 482113 } }
```

- A `File` row of kind `task_photo` is created, owned by the customer. No storage key and no hash leave the server.
- A photo that no task uses stays as an unused file (the customer left the form). Cleaning such files is not built.
- **Who sees the photo.** The customer who uploaded it and moderators download it with `GET /api/files/:fileId` (§4.14). A **student** may download it only while the task it belongs to is one that student can open on the details page: the feed rule (INV-06), that is published, without an executor and with a future deadline, and the student has a confirmed email. Once the task is assigned, expires, is cancelled or is rejected, the student gets 403 `FILE_FORBIDDEN` again. Every other user, and a student for a photo that is not on such a task, gets 403 `FILE_FORBIDDEN`.
- **Where it is shown.** On the student's **details page only** (`GET /api/tasks/:id`, §4.13). It is never in a feed card (§4.12), in the executor's view or list (§4.13a), or in any other serializer; moderators get it in `GET /api/mod/tasks` (§4.14a) and in the Telegram post (§4.8a).

Access is checked before the body (a student with a bad body gets 403, not 400). A valid request:

```json
201 Created
{ "task": { "id": "7d0c…", "title": "Логотип для кав’ярні", "description": "…", "priceKopecks": 40000,
            "deadlineAt": "2026-12-01T18:00:00.000Z", "status": "pending_moderation",
            "createdAt": "2026-11-13T10:00:00.000Z" } }
```

The response is the customer's own view: no commission fields (they are taken at publication) and no executor.

### 4.5 `POST /api/auth/register` (US-06, US-43)

```json
{ "role": "student", "email": "user@knu.edu.ua", "displayName": "Олена Коваль", "password": "secret-pass" }
```

201. No session is created; the user logs in after confirming the email (US-07). The email is not echoed back.

```json
{ "user": { "id": "…", "role": "student", "displayName": "Олена Коваль", "emailConfirmed": false } }
```

- A student email must pass two checks: the `.edu.ua` suffix (shared schema) and a domain listed in `university_domains` (A-17). Both fail with 400 `EMAIL_DOMAIN_NOT_ALLOWED` and `details: [{ "field": "email", … }]`.
- A repeated email, in any letter case, gives 409 `EMAIL_TAKEN` (INV-01, unique NOCASE index).
- Rate limit: 10 requests per hour per IP, then 429 `RATE_LIMITED` (proposal).
- The confirmation email goes through the `Mailer` port. A failed send does not fail the registration.

### 4.6 `POST /api/auth/confirm-email` and `POST /api/auth/resend-confirmation` (US-07)

```json
{ "token": "…token from the emailed link…" }
```

200, and the account is confirmed. No session is created.

```json
{ "user": { "id": "…", "role": "student", "displayName": "Олена Коваль", "emailConfirmed": true } }
```

- A token works once. An unknown, used or replaced token gives 400 `TOKEN_INVALID`. A token past its 24 h lifetime that was never used gives 400 `TOKEN_EXPIRED`, and the UI offers a resend.
- Resend takes `{ "email": "user@knu.edu.ua" }` and answers 202 with no body. It stores a new token, invalidates the older unused ones and sends a new email (the dev outbox shows it). An unknown email also gets 202 and nothing is sent. A confirmed account gets 409 `EMAIL_ALREADY_CONFIRMED`. Limit: 5 requests per hour per IP, then 429 `RATE_LIMITED` (proposal). Public access is open question OQ-20.

### 4.6a `POST /api/auth/forgot-password` and `POST /api/auth/reset-password` (US-51)

```json
{ "email": "user@knu.edu.ua" }
```

`forgot-password` answers 202 with no body. It stores a new `reset_password` token (valid **1 hour**, only its hash is stored), invalidates the older unused reset tokens of the user and sends an email with the link `/reset-password?token=…` through the `Mailer` port. An unknown email gets the same 202 and nothing is sent, so the answer never shows whether an account exists (OQ-49). An unconfirmed account may reset too, and the reset does not confirm its email. Limit: 5 requests per hour per IP, then 429 `RATE_LIMITED` (proposal). The timing differs a little for an unknown email (no email is sent), as for `resend-confirmation`.

```json
{ "token": "…token from the emailed link…", "password": "new-secret-pass" }
```

`reset-password` answers 204 with no body and creates no session: the user logs in with the new password. In one transaction the token is consumed by a conditional update (single use, not expired), the password hash is replaced and **every session of the user is deleted**. An unknown, used, replaced or non-reset token gives 400 `TOKEN_INVALID`. A reset token past its 1 h lifetime that was never used gives 400 `TOKEN_EXPIRED`. The password follows the sign-up rule (8 characters, 400 `VALIDATION_FAILED`), and a failed validation does not spend the link. Two parallel requests with one link: one gets 204, the other 400 `TOKEN_INVALID`. Limit: 10 requests per hour per IP (proposal).

### 4.7 `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/me` (US-45, US-46)

```json
{ "email": "user@knu.edu.ua", "password": "secret-pass" }
```

200, with `Set-Cookie: sid=…; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800` (`Secure` in production). The session lasts 7 days and is not renewed. `GET /api/me` returns the same body for a valid cookie, and 401 `AUTH_REQUIRED` for no, unknown or expired cookie.

```json
{ "user": { "id": "…", "role": "student", "displayName": "Олена Коваль", "emailConfirmed": true, "studentVerified": false } }
```

- A wrong password and an unknown email give the identical 401 `INVALID_CREDENTIALS` («Невірна пошта або пароль»). An unknown email still runs a password comparison, so the timing is similar.
- A user with an unconfirmed email can log in (`emailConfirmed: false`). The UI then offers only the resend of the confirmation email.
- Only the SHA-256 of the cookie value is stored in `sessions.id`.
- Limit: 5 failed logins per 15 minutes per IP, then 429 `RATE_LIMITED` even for a correct password. Successful logins are not counted and reset the count (proposal, in memory, single API instance).
- The start page by role is decided by the web app: student → `/feed`, customer → `/c/tasks`, moderator → `/mod/verifications`.
- `POST /api/auth/logout` (US-46) answers 204 with no body, deletes the session row of the cookie that made the request and clears the `sid` cookie. Only this session ends, the user's other sessions stay. The delete is one conditional statement and its count is checked: the old cookie is 401 `AUTH_REQUIRED` at once, and a second or parallel logout with it is 401 as well (never 500). A request with the cookie must carry the `Origin` header (403 `ORIGIN_MISMATCH`). The web app then clears its cached data and opens `/`.
- A missing or expired session on a protected page, or a 401 `AUTH_REQUIRED` during an action: the web app opens `/login` with the message of that code («Увійдіть, щоб продовжити»).
- Moderators are created by `pnpm db:seed` (`SEED_MODERATOR_EMAIL`, `SEED_MODERATOR_PASSWORD`), never by registration (ADR-0006).

### 4.8 `POST /api/me/verification` and `GET /api/me/verification` (US-08)

`POST` is `multipart/form-data` with one field `file`. The type is detected from the **content** (JPEG, PNG or PDF), not from the name or the browser's content type, so a renamed `.exe` is rejected. The limit is 10 MB: exactly 10 MB is accepted, one byte more gives 400 `FILE_TOO_LARGE`. Both errors carry `details: [{ "field": "file", … }]` and store nothing.

201, and the same shape is returned by `GET` (`{ "verification": null }` before the first upload):

```json
{ "verification": { "id": "…", "status": "pending", "label": "Очікує перевірки", "reason": null, "createdAt": "2026-11-10T10:00:00.000Z", "decidedAt": null } }
```

- The label «Очікує перевірки» follows decision W-14. `reason` is filled only for a rejected request. The file and the moderator are never returned.
- Uploading never grants the student role or the badge: `studentVerifiedAt` is set only by a moderator approving the request (INV-03).
- At most one request per student is `pending` (INV-04, partial unique index): a second upload gives 409 `VERIFICATION_PENDING`. After a rejection or a revocation the student may upload again.
- Access: a student with a confirmed email. No session gives 401, a customer or moderator 403 `ROLE_FORBIDDEN`, an unconfirmed email 403 `EMAIL_NOT_CONFIRMED`, an already verified student 409 `ALREADY_VERIFIED`.
- Files are stored through the `FileStorage` port (local disk, `apps/api/data/uploads`, or `UPLOAD_DIR`) under a random key, and are never served as static files. Downloading is for the moderator (US-39).

### 4.8a `POST /api/webhooks/telegram` (US-39 through Telegram, OQ-21)

Optional. Active only when `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `TELEGRAM_WEBHOOK_SECRET` are all set. Then a stored student document is posted to the moderators' group (`sendPhoto` for an image, `sendDocument` for a PDF) with the student's email and id and the buttons «✅ Approve» (`verify:<requestId>`) and «❌ Reject» (`reject:<requestId>`). The button carries the id of the **request** (the document the moderator saw), not of the user: so the old button of a document that was already decided (for example on the web) never decides a newer document of the same student. `callback_data` is limited to 64 bytes by Telegram, and `verify:` plus one id is 43. A failed send is logged and never fails the upload.

- **Authentication.** Public route, but the header `X-Telegram-Bot-Api-Secret-Token` must equal `TELEGRAM_WEBHOOK_SECRET` (set it with `setWebhook`, `secret_token`). Missing, wrong or not configured: 404 `NOT_FOUND`. Clicks from any chat other than `TELEGRAM_CHAT_ID` are ignored.
- **Stale buttons.** The button names one request, not the student. The click decides only that request while it is `pending`; if it was already decided (on the web, in Telegram) or the id is unknown, the bot answers «Already decided» and nothing changes, so the old button of a document can never decide a newer pending document of the same student (INV-04, INV-24).
- **Approve:** that request becomes `approved` and `studentVerifiedAt` is set (INV-03), in one transaction with an audit event `verification.approved` (`{ via: "telegram", moderator }`). **Reject:** that request becomes `rejected` with the reason «Відхилено модератором»; no badge. `decidedBy` stays empty because a Telegram moderator has no account.
- **Idempotent.** The decision is a conditional update of the `pending` request. A second click or a second moderator changes nothing and sends no second email.
- **After the commit** (a failure here never undoes the decision and the answer stays 200, so Telegram does not retry): the caption is edited to `✅ Approved by @name` or `❌ Rejected by @name` and the buttons are removed, and the student gets an email through the `Mailer`.
- Body: the Telegram `Update` (`telegramUpdateSchema` in `@ctoc/shared`). An update that is not a button click, or a reply to the bot's reason prompt (below), is acknowledged with 200 and ignored. A message of an unexpected shape is never 400, so Telegram does not retry it.

#### Task moderation in the same group (US-16, US-40)

The same bot, group and webhook also carry task moderation. When a task is created (§4.4) and Telegram is configured, the task is posted **after the commit** to `TELEGRAM_CHAT_ID`: `sendPhoto` with the photo when the customer attached one (§4.4a), otherwise `sendMessage` (text only). The first line is **«Модерація завдання»**, so a moderator can tell it from a student document; then the title, the price in UAH, the deadline (UTC), the customer's name and platform id (never the email), the task id and the description. The description is shortened to fit Telegram (1024 characters for a photo caption, 4096 for a message); the full text is in the web queue. If the stored photo cannot be read the task is still sent as text. A failed send is logged and never fails the creation; the task then waits in the web queue (§4.14a).

| Button | `callback_data` | Effect |
|---|---|---|
| ✅ Опублікувати | `task_publish:<taskId>` | `publishTask`: the same function as `POST /api/mod/tasks/:id/publish` |
| ❌ Відхилити | `task_reject:<taskId>` | `rejectTask` with the default reason «Відхилено модератором» |
| ✍️ Відхилити з причиною | `task_reject_why:<taskId>` | Decides nothing. The bot posts a prompt with `force_reply` and a last line `#task <taskId> <postMessageId>`. |

- **One decision, two entrances.** Publish and reject call the same service functions as the web queue (§4.14a): one transaction, the conditional update `pending_moderation` → `published` | `rejected`, the audit event and the notification to the customer («Ваше завдання «Назва» опубліковано» / «… відхилено. Причина: …»). The first decision wins (INV-24): a click or a reply after a decision on the web, in Telegram, or after the owner cancelled the task changes nothing, sends no second notification and the bot answers «Вже вирішено». A decision on the web afterwards is 409 `ALREADY_DECIDED`.
- **A reason is always saved.** The default button saves «Відхилено модератором». For a custom reason the moderator presses «Відхилити з причиною» and **replies to the bot's prompt** with the text (`moderationRejectSchema`: 1 to 500 characters after trimming). The reply is recognised by its `reply_to_message` (sent by a bot, in the configured chat, with the marker line), so no state is stored. An empty or too long reply decides nothing and the bot asks again. Any moderator of the group may answer the prompt; the task stays `pending_moderation` until someone does, and a prompt for a task that is already decided is answered «Вже вирішено». The customer receives the reason that was saved, in the same notification as for a web rejection.
- **Audit.** The event `task.published` | `task.rejected` has `entity` `task`, `entityId` = the task id and **no `actorId`** (a Telegram moderator has no account), as for student documents. `dataJson` has `{ via: "telegram", moderator, telegramUserId }` (and the commission split or the reason). The customer's account is reached through the task (`Task.customerId`), so the record leads to the account if it must be blocked later.
- **After the commit** the post is edited (the caption of a photo, the text of a message) to «✅ Опубліковано: @name» or «❌ Відхилено: @name» with the reason, and the buttons are removed; for a reply the buttons are removed from the post and the bot answers with the status. A failure here never undoes the decision and the answer stays 200.
- **Operation.** The webhook must also receive messages: `allowed_updates=["callback_query","message"]` (README). With the bot's privacy mode on, Telegram still delivers replies to the bot's own messages.

### 4.8b `GET /api/mod/verifications` and `POST /api/mod/verifications/:id/approve` | `/reject` (US-39, web screens)

The moderator's web queue; Telegram (§4.8a) stays an additional way to the same decision (OQ-21). Access: a moderator only (INV-25). The role is checked before the query or the body, so a student or a customer is 403 `ROLE_FORBIDDEN` even with an invalid body, and no session is 401 `AUTH_REQUIRED`.

- `GET /api/mod/verifications?status=pending|approved|rejected` (default `pending`; anything else is 400 `VALIDATION_FAILED`): oldest first, at most 100.

```json
{ "items": [ { "id": "…", "student": { "id": "…", "displayName": "Олена Коваль", "email": "olena@lpnu.ua" },
               "file": { "id": "…", "originalName": "квиток.pdf", "mime": "application/pdf", "sizeBytes": 482113 },
               "status": "pending", "reason": null, "createdAt": "2026-11-10T10:00:00.000Z", "decidedAt": null } ] }
```

- `POST …/:id/approve` (empty body) and `POST …/:id/reject` `{ "reason": "…" }` (the shared `moderationRejectSchema`, 1 to 500 characters, 400 `REASON_REQUIRED` when empty or spaces only). `:id` is the id of the **request** (`VerificationRequest.id`), the document the moderator saw; unknown id is 404 `NOT_FOUND`. The answer is `{ "verification": { … } }` in the shape of a list item.
- One decision, two entrances: this and the Telegram webhook run the same function. One transaction: the conditional update `pending` → `approved` | `rejected` (`WHERE id = <requestId> AND userId AND status = 'pending'`: both entrances name the request the moderator saw, the web by `:id`, Telegram by the `requestId` in the button; the `userId` is read from that request), the badge on approve (INV-03), an audit event `verification.approved` | `verification.rejected` (`{ via: "web" }`, actor = the moderator) and a notification `verification_approved` | `verification_rejected` (`{ reason }`) to the student (A-15, US-39/S2). `decidedBy` is the moderator's id here and stays empty for Telegram.
- The first decision wins: a second one, two at once, or a decision on a request that is no longer `pending` (the student uploaded a new document in between) is 409 `ALREADY_DECIDED` with no change (INV-04, INV-24). A decision made here is also «Already decided» for a later Telegram click, and the other way round.
- After the commit the student gets an email through the `Mailer`; a failure there never undoes the decision.
- `GET /api/files/:fileId` lets a moderator download only a file of kind `student_document` (OQ-43 a). Any other file is 403 `FILE_FORBIDDEN`.

### 4.9 `GET /api/profiles/:userId` (US-09)

Public, no session needed. `Cache-Control: no-store`, so a badge granted by a moderator shows on the next request.

```json
{ "profile": { "id": "…", "displayName": "Олена Коваль", "verified": true, "skills": ["HTML", "Java"], "bio": "Студент 2 курсу…",
               "experience": [ { "id": "x-41…", "title": "Логотип для кав’ярні", "description": "Векторний логотип…",
                                 "completedAt": "2026-11-18T10:00:00Z", "confirmedBy": "platform" } ] } }
```

- `verified` is `studentVerifiedAt IS NOT NULL` and nothing else (INV-03). A student who has not uploaded a document, or whose request is pending or rejected, has `verified: false`.
- Every **student** account has a profile, including one with an unconfirmed email. A missing id, a customer and a moderator all give the same 404 `NOT_FOUND`, so the URL does not reveal which accounts exist.
- The email, the role and the hash are never returned. `skills` is the list from US-10 (alphabetical, `[]` when empty). `bio` is the «Про мене» text from US-11 (`""` when empty), shown as plain text. `experience` is the list of US-37 and US-38, below.
- `experience` (US-37, US-38, INV-21): the student's experience records, **newest first** by `completedAt`, then by `id` (US-37/S3), at most 100 (`LIMITS.experienceMax`), `[]` when there are none. A record is created only by the accept of a task (US-31, in its transaction) and copies the task's title and description and the completion time (W-15, OQ-14: «обсяг» of the story is read as the description). Only records of a `done` task are listed, so a cancelled task never shows one (US-37/S2, W-07). `confirmedBy` is always `"platform"`: the UI shows it as «Підтверджено платформою CtoC» (US-38/S1). The amounts of the task are not published.
- **No endpoint writes an experience record** (US-38/S2): there is no `POST`, `PUT`, `PATCH` or `DELETE` under `/api/me/experience` or anywhere else, so such a request is 404 `NOT_FOUND`. Editing skills (`PUT /api/me/skills`) or the bio (`PUT /api/me/profile`) never touches the records (US-38/S3).
- The only way to become verified is a moderator approving the request (US-39/S1).

### 4.10 `PUT /api/me/skills` and `GET /api/skills` (US-10)

```json
{ "skills": ["Java", "HTML"] }
```

200, with the saved set, alphabetical (Ukrainian collation, so Cyrillic names come before Latin ones):

```json
{ "skills": ["HTML", "Java"] }
```

- `PUT` **replaces the whole set** in one transaction, so it is repeatable, and `[]` clears it. Each name reuses the existing skill ignoring case (ASCII only, a SQLite limit) or creates one outside the catalogue (`in_catalog = 0`). A failure leaves the previous set unchanged.
- Rules (shared schema): each skill is trimmed and 1–40 characters, at most 20 skills, no duplicates ignoring case. An empty skill gives 400 `SKILL_EMPTY`, more than 20 gives 400 `SKILLS_LIMIT`, anything else invalid gives 400 `VALIDATION_FAILED`.
- Access: a student with a confirmed email (no session 401, other roles 403 `ROLE_FORBIDDEN`, unconfirmed 403 `EMAIL_NOT_CONFIRMED`).
- `GET /api/skills?query=` returns `{ "skills": ["Java", "JavaScript"] }`: catalogue skills only, containing `query` ignoring case, sorted, at most 20. Any logged-in user may call it. The catalogue is seeded by a migration (20 skills) and is not extended by students' own skills.
- There is no "get my skills" endpoint: the editor reads `GET /api/me` and then `GET /api/profiles/:id` (§4.9).

### 4.11 `PUT /api/me/profile` (US-11)

```json
{ "bio": "Люблю код 💻, дизайн 🎨 і каву ☕!" }
```

200, with the saved text:

```json
{ "bio": "Люблю код 💻, дизайн 🎨 і каву ☕!" }
```

- The text is stored **exactly as typed**: no trimming, line breaks and emoji unchanged (stored as UTF-8). `""` clears it. The first save creates the profile row, later saves update it (one atomic upsert).
- The limit is 500 **characters, counted as Unicode code points**, the same way as the database CHECK `length(bio) <= 500`. So 500 emoji are accepted (1000 UTF-16 units) and 501 give 400 `BIO_TOO_LONG` («Текст «Про мене» перевищує 500 символів»). A missing or non-string `bio` gives 400 `VALIDATION_FAILED`.
- Access: a student with a confirmed email (no session 401, other roles 403 `ROLE_FORBIDDEN`, unconfirmed 403 `EMAIL_NOT_CONFIRMED`). A student can only change their own bio. The body has no user id.
- The web form shows a live counter and blocks the save over the limit. It never cuts the text off.

### 4.12 `GET /api/tasks` (feed, US-12)

```http
GET /api/tasks?limit=20&cursor=<id of the last task of the previous page>
```

200:

```json
{
  "tasks": [
    { "id": "…", "title": "Парсер сайту", "description": "Потрібен скрипт, що збирає ціни.",
      "priceKopecks": 50000, "commissionKopecks": 5000, "netKopecks": 45000,
      "deadlineAt": "2026-12-01T18:00:00.000Z", "publishedAt": "2026-11-10T10:00:00.000Z" }
  ],
  "nextCursor": "…"
}
```

- Access: any student with a confirmed email (decision OQ-19). No session 401 `AUTH_REQUIRED`, customer or moderator 403 `ROLE_FORBIDDEN`, unconfirmed 403 `EMAIL_NOT_CONFIRMED`. Access is checked before the query, so a forbidden user with a bad `limit` still gets 403.
- Contents (INV-06): `status = 'published'`, no executor and `deadlineAt` in the future. A task that is pending, rejected, cancelled, taken or expired is absent. A task without a deadline cannot exist (`NOT NULL`), so the feed never skips one (US-12/S2, W-10).
- Order: newest `publishedAt` first, ties by `id` descending. The cursor is keyset based on `(publishedAt, id)`, so a task published or taken meanwhile never repeats or skips a task, and the cursor task may leave the feed between two pages. `nextCursor` is `null` on the last page. An empty feed is `{ "tasks": [], "nextCursor": null }`.
- `limit`: integer 1…50, default 20 (`LIMITS.feedPage`). A bad `limit` or a `cursor` that is not a published task gives 400 `VALIDATION_FAILED` with `details: [{ field, code }]`.
- The card has no customer, status or moderation fields, and no commission **rate** (`commissionBp`).
- Net price (US-15): `commissionKopecks` and `netKopecks` are the **snapshot taken at publication** (`priceKopecks = commissionKopecks + netKopecks`, INV-08). They are read as stored and never recomputed from the current rate, so the card shows what will be paid (NFR-20, ADR-0007). A published row that has no snapshot yet (the publish endpoint of US-40 writes it) gives `null` for **both**, and the UI shows no net line. A price of 0 or less cannot exist (INV-07, W-04), so there is no calculation for it.

### 4.13 `GET /api/tasks/:id` (details for a student, US-13)

200: `{ "task": { "id", "title", "description", "priceKopecks", "commissionKopecks", "netKopecks", "deadlineAt", "publishedAt", "photo" } }`, the same fields as a feed card plus `photo` (`{ "id", "mime", "sizeBytes" }` of the optional photo of §4.4a, or `null` when the customer attached none; the bytes come from `GET /api/files/:fileId`). The page shows the photo only when `photo` is not `null` and renders **nothing** otherwise: no heading, placeholder text or empty block. A feed card has no `photo` key. The price is shown with the same net price rules (§4.12, US-15). The price is the fixed amount set by the customer.

- Access: the same as the feed (any student with a confirmed email), checked first: 401 `AUTH_REQUIRED`, 403 `ROLE_FORBIDDEN`, 403 `EMAIL_NOT_CONFIRMED`.
- Visibility for a student is the feed rule (INV-06). A task that is pending, rejected, cancelled, taken or expired is 404 `NOT_FOUND`, so its existence is not leaked (US-14/S2).
- The executor of the task reads it in any state (§4.13a, US-22). Reading a task that is not published, by its owner or by a moderator, stays with US-22 and US-50; US-40 built the moderator's queue (§4.14a) and does not extend this section.

### 4.13b `GET /api/my/tasks` and the delete of an own task (US-50)

Access "C": a customer. A student is 403 `ROLE_FORBIDDEN`, no session 401. Every task of the caller in any state, newest first, at most 100 (no paging). Only the caller's own rows are read, so another customer's task is never in the list (sc.2).

```json
200 OK
{ "tasks": [
  { "id": "7d0c…", "title": "Парсер сайту", "priceKopecks": 50000, "deadlineAt": "2026-12-01T12:00:00Z",
    "status": "published", "applicationsCount": 2 }
] }
```

`status` is the internal value (`pending_moderation`, `published`, `rejected`, `in_progress`, `in_review`, `revision`, `done`, `cancelled`); the page shows the Ukrainian labels. `applicationsCount` is the number of applications of the task in any status; the page shows it beside a published task only.

`DELETE /api/tasks/:id` (US-22/S2, US-50/S3, A-08, A-14): 204. The owner may delete a task only before an executor is chosen, while it is `pending_moderation` or `published`. In ONE transaction the task becomes `cancelled` (`cancelled_at` is set, it leaves the feed) and every `sent` application of it becomes `rejected` with `decided_at`. A failure at either step rolls back both. A task with an executor is 409 `TASK_HAS_EXECUTOR` and nothing changes, a task in another state 409 `INVALID_TRANSITION`, another customer's task 403 `NOT_TASK_OWNER`. Students are not notified of the rejection (no story asks for it).

### 4.13a The executor's view of a task (US-22)

`GET /api/tasks/:id` for the executor of the task, and each item of `GET /api/me/work`: the §4.13 fields plus `status` and `assignedAt`. An assigned task has left the feed, so only its executor can read it; another student still gets 404 `NOT_FOUND`. No customer or moderation fields.

```json
200 OK
{ "task": { "id": "7d0c…", "title": "Логотип для кав’ярні", "description": "…",
            "priceKopecks": 50000, "commissionKopecks": 5000, "netKopecks": 45000,
            "deadlineAt": "2030-05-20T15:30:00Z", "publishedAt": "2026-11-10T10:00:00Z",
            "status": "in_progress", "assignedAt": "2026-11-11T10:00:00Z" } }
```

`GET /api/me/work` returns `{ "tasks": [ … ] }`: the tasks where the caller is the executor, in every status, last assigned first, at most 100 (OQ-29).

`DELETE /api/tasks/:id` (US-22/S2, INV-13): the owner cancels a task that has no executor. 204 and the task becomes `cancelled` from `pending_moderation` or `published`. With an executor: 409 `TASK_HAS_EXECUTOR`, nothing changes. In any other state (rejected, cancelled, done): 409 `INVALID_TRANSITION`. Someone else's task: 403 `NOT_TASK_OWNER`. It is one conditional update.

### 4.14a `GET /api/mod/tasks`, `POST /api/mod/tasks/:id/publish` | `/reject` (US-40, US-49)

The moderator's queue of new tasks (`/mod/tasks`). Access: a moderator only (INV-25). The role is checked before the query or the body, so a student or a customer is 403 `ROLE_FORBIDDEN` even with an invalid body, and no session is 401 `AUTH_REQUIRED`.

- `GET /api/mod/tasks?status=pending_moderation|published|rejected` (default `pending_moderation`; anything else is 400 `VALIDATION_FAILED`): oldest first, at most `LIMITS.taskQueueMax` (100).

```json
{ "items": [ { "id": "…", "title": "Логотип для кав’ярні", "description": "…", "priceKopecks": 100000,
               "deadlineAt": "2026-11-27T10:00:00.000Z", "customer": { "id": "…", "displayName": "Кав’ярня «Зерно»" },
               "status": "pending_moderation", "moderationReason": null,
               "photo": { "id": "f3a1…", "mime": "image/png", "sizeBytes": 482113 }, "createdAt": "2026-11-20T10:00:00.000Z" } ] }
```

The customer's email is never in it. `photo` is `null` when the customer attached none (§4.4a); the moderator downloads it with `GET /api/files/:fileId`.

- `POST …/:id/publish` (empty body) and `POST …/:id/reject` `{ "reason": "…" }` (the shared `moderationRejectSchema`, 1 to 500 characters after trimming, 400 `REASON_REQUIRED` when empty or spaces only). Unknown id is 404 `NOT_FOUND`. The answer is `{ "task": { … } }` in the shape of a list item.
- **Publish** is one transaction: the rate is read (`Setting commission_bp`, or `LIMITS.commissionBp.default` when there is no row; a stored value outside the integers `LIMITS.commissionBp.min`..`max` (0..5000) is never used: 500 `INTERNAL_ERROR`, logged, nothing is published, as OQ-39 a), the split is `splitPrice` (INV-08), and ONE conditional update `WHERE status = 'pending_moderation'` writes `status = published`, `commission_bp`, `commission_kopecks`, `net_kopecks`, `published_at`. An audit event `task.published` and a notification `task_published` (`{ taskId, taskTitle }`, text «Ваше завдання «Назва» опубліковано») to the customer are in the same transaction.
- **Reject** is the same shape: the conditional update `pending_moderation` → `rejected` with `moderation_reason`, no snapshot, an audit event `task.rejected` and a notification `task_rejected` (`{ taskId, taskTitle, reason }`, text «Ваше завдання «Назва» відхилено. Причина: …»).
- Telegram (§4.8a) runs the same two functions. The audit event of a web decision has the moderator as `actorId`; a Telegram decision has none and names the Telegram moderator in `dataJson`.
- The first decision wins (INV-24): a repeat, two at once, or a task the owner cancelled in between is 409 `ALREADY_DECIDED` with no change. The unpublish of a `published` task (G-17) is not built in the MVP (OQ-43 c).

### 4.14 Result files of a task (US-27)

`POST /api/tasks/:id/result/files` is `multipart/form-data` with one field `file`. Only the executor of the task may call it, and only while the task is `in_progress` or `revision` (INV-14, INV-16): in `in_review` it is 409 `RESULT_LOCKED`, in `done` or `cancelled` 409 `INVALID_TRANSITION`. Another logged-in user gets 403 `NOT_EXECUTOR` for an existing task, and an unknown task is 404. Access is checked before the file is received, so the answer never depends on the file (a stranger who sends a forbidden or empty file still gets 403, and the server does not buffer the body). The rules, in this order (US-27/S2, S3):

- blocked by **name**: `.exe .bat .cmd .com .scr .msi .ps1 .vbs`, and by **content**: Windows (`MZ`), ELF, Mach-O and `#!` files, so a renamed file is caught too. 400 `FILE_TYPE_NOT_ALLOWED`. This is a check of the first bytes, not a virus scan, and archives are not opened (OQ-18, OQ-35). `.zip` is allowed;
- the limit is 50 MB: exactly 50 MB is accepted, one byte more is 400 `FILE_TOO_LARGE`. This limit is enforced while the file is received (the transport layer), so it applies before the name and content checks above;
- at most 10 files in one version: the 11th is 400 `TOO_MANY_FILES`, also when two uploads arrive at once;
- an empty file or a missing field is 400 `VALIDATION_FAILED`.

The first upload opens a version in `draft` (`version` = last + 1) and the next ones go into it. The status of the task does not change: submitting is US-28. The answer is the whole current result, and `GET /api/tasks/:id/result` returns the same shape (`{ "result": null }` before the first upload). No storage key and no hash leave the server.

```json
201 Created
{ "result": { "version": 1, "status": "draft", "revisionComment": null, "submittedAt": null,
              "files": [ { "id": "f3a1…", "name": "Звіт.pdf", "mime": "application/pdf",
                           "sizeBytes": 482113, "createdAt": "2026-11-18T10:02:11Z" } ] } }
```

`GET /api/files/:fileId` is always a download: `Content-Disposition: attachment` with the original name, `Content-Type: application/octet-stream` whatever the uploader claimed, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`. The owner of the file (the executor who uploaded it) may download it. Since US-31 the customer who owns the task may too, but only a file of a version that is **not a draft** (sent for review, accepted or returned): a draft is still the executor's alone, so its file is 403 `FILE_FORBIDDEN` for the customer. An unknown or deleted file is 404, anyone else's file 403 `FILE_FORBIDDEN`. A moderator downloads only a file of kind `student_document` (US-39, OQ-43 a) or `task_photo` (§4.4a); any other file is 403 `FILE_FORBIDDEN`.

`GET /api/tasks/:id/result` is read by the executor, who sees the current version, a draft included, and by the customer who owns the task, who sees the latest version that is not a draft and gets `{ "result": null }` while there is none (US-31). Anyone else is 403 `NOT_EXECUTOR` (OQ-35 b). While the task is in revision both also get `lastReturn`, the latest comment of the customer, which stays after the student started a new draft (§4.2a, US-33); at any other time it is `null`.

The upload form shows the two result texts of §3 («Цей тип файлу заборонено з міркувань безпеки», «… Максимальний розмір — 50 МБ»), not the document texts that the dictionary holds for the same codes.

#### Submit for review: `POST /api/tasks/:id/result/submit` (US-28, US-48)

The executor sends the saved files to the customer. No body is read: nothing in a request can set a status or a version. It is **one transaction** (INV-15, INV-16, INV-23):

1. the task moves from `in_progress`, or `revision`, to `in_review` by a conditional update, which is also the first write and so the task lock that US-28 and US-29 must take (OQ-35 i). A task that is already `in_review` is 409 `ALREADY_IN_REVIEW` (US-28/S3, a double click or a second tab); any other state of the executor's own task (`done`, `cancelled`) is 409 `INVALID_TRANSITION`. A task nobody was chosen for has no executor, so it is 403 `NOT_EXECUTOR` before this step (INV-14);
2. the `draft` version must exist and hold at least one file, otherwise 409 `NO_RESULT_FILES` and step 1 is rolled back (US-28/S2). The page also keeps the button off while there is no file;
3. the version moves from `draft` to `submitted` and gets `submittedAt`;
4. the customer who owns the task gets a `result_submitted` notification (US-48): «Студент надіслав результат за завданням «Парсер сайту» на перевірку», payload `{ taskId, taskTitle }`. A refused submit creates none (US-48/S2). Each submitted version creates its own, also after a revision (US-48/S3). The same owner also gets **one email** per submitted version, after the commit (§4.3b, OQ-51): subject «Студент надіслав результат за завданням «Назва» на перевірку», the title and a link to `/c/tasks/:taskId`. A refused or repeated submit sends none.

The unknown task is 404, anyone but the executor 403 `NOT_EXECUTOR` (OQ-35 b). The deadline does not block a submit (OQ-35 e). The chat stays open in `in_review` (INV-22) and the files are locked: an upload is 409 `RESULT_LOCKED`.

```json
200 OK
{ "task": { "id": "7d0c…", "status": "in_review" },
  "result": { "version": 1, "status": "submitted", "revisionComment": null, "submittedAt": "2026-11-19T09:30:00Z",
              "files": [ { "id": "f3a1…", "name": "Звіт.pdf", "mime": "application/pdf",
                           "sizeBytes": 482113, "createdAt": "2026-11-18T10:02:11Z" } ] } }
```

```json
409 Conflict
{ "error": { "code": "NO_RESULT_FILES", "message": "Додайте файл результату" } }
```

#### Delete a file of the result: `DELETE /api/tasks/:id/result/files/:fileId` (US-29)

The executor deletes a file from the **draft** version, only while the task is `in_progress` or `revision`. 204 without a body. A submitted, accepted or returned version is never changed (INV-16). It is one transaction, and its first write is the task lock that OQ-35 (i) asks for:

1. the lock: a task already `in_review` is 409 `RESULT_LOCKED` (US-29/S3), `done` and `cancelled` are 409 `INVALID_TRANSITION`. This is what makes a delete and a submit at the same time safe: the one that gets the lock first decides. A submit that finds the last file gone is 409 `NO_RESULT_FILES` (INV-15); a delete after the submit is 409 `RESULT_LOCKED`;
2. the file must belong to this task, otherwise 404 `NOT_FOUND` (a file of another task is not revealed, also not when it is the same executor's). A file of a version that is not a draft is 409 `RESULT_LOCKED`;
3. the link to the version is deleted by a conditional delete and `files.deleted_at` is set, each with its count checked. The file leaves the result and frees its place in the limit of ten.

The bytes are removed **after** the commit. If that fails it is logged and the request still succeeds: the file is out of the list and `GET /api/files/:fileId` answers 404 for it, so the leftover bytes are never served. There is no cleanup job yet. A second delete of the same file is 404. Anyone but the executor is 403 `NOT_EXECUTOR`, an unknown task 404, and a request with the session cookie but no matching `Origin` is 403 `ORIGIN_MISMATCH`.

After the last file is deleted the draft stays: a submit is then 409 `NO_RESULT_FILES` until a file is uploaded again.

On the card, «Видалити» is shown next to a file only for a draft of an editable task. In review there is no form, no «Видалити» and no send button, and a note says «Результат на перевірці, редагування заблоковано до рішення замовника».
