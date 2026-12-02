import { MESSAGES_UK, RESULT_FILE_MESSAGES_UK, type ErrorCode } from '@ctoc/shared';
import { currentLang } from './i18n';

/**
 * English texts of the API error codes (api.md §3). The Ukrainian texts stay in @ctoc/shared (MESSAGES_UK); this map is only
 * the UI translation for guests who chose English. Clients still key on the code.
 */
export const MESSAGES_EN: Record<ErrorCode, string> = {
  VALIDATION_FAILED: 'Check that the fields are filled in correctly',
  EMAIL_DOMAIN_NOT_ALLOWED: 'Only a university email address can be used to sign up',
  TOKEN_INVALID: 'The link is not valid',
  TOKEN_EXPIRED: 'The link has expired. Send the email again?',
  FILE_TYPE_NOT_ALLOWED: 'Only an image or a PDF is allowed',
  FILE_TOO_LARGE: 'The file is too large. The maximum size is 10 MB',
  TOO_MANY_FILES: 'Too many files in the result',
  SKILL_EMPTY: 'A skill cannot be empty',
  SKILLS_LIMIT: 'Skill limit reached (20)',
  BIO_TOO_LONG: 'The «About me» text is longer than 500 characters',
  TITLE_TOO_SHORT: 'The title is too short',
  PRICE_BELOW_MIN: 'The minimum task price is 50 UAH',
  PRICE_ABOVE_MAX: 'The price is above the allowed limit',
  DEADLINE_IN_PAST: 'The deadline must be in the future',
  NOTE_TOO_LONG: 'The note is too long',
  COMMENT_REQUIRED: 'A comment for the revision is required',
  COMMENT_TOO_LONG: 'The comment is too long',
  MESSAGE_EMPTY: 'A message cannot be empty',
  MESSAGE_TOO_LONG: 'The message is too long',
  REASON_REQUIRED: 'Give the reason for rejection',
  CARD_INVALID: 'Not a valid Ukrainian bank card number',
  AUTH_REQUIRED: 'Log in to continue',
  INVALID_CREDENTIALS: 'Wrong email or password',
  ROLE_FORBIDDEN: 'Access denied',
  ORIGIN_MISMATCH: 'Access denied',
  EMAIL_NOT_CONFIRMED: 'Confirm your email first',
  STUDENT_NOT_VERIFIED: 'Complete your student verification',
  NOT_TASK_OWNER: 'Access denied',
  NOT_EXECUTOR: 'Access denied',
  NOT_CHAT_PARTICIPANT: 'Access denied',
  FILE_FORBIDDEN: 'Access denied',
  NOT_FOUND: 'Not found',
  EMAIL_TAKEN: 'This email is already in use',
  EMAIL_ALREADY_CONFIRMED: 'The email is already confirmed',
  VERIFICATION_PENDING: 'Your document is already waiting for review',
  ALREADY_VERIFIED: 'Your student status is already confirmed',
  ALREADY_APPLIED: 'You have already applied for this task',
  TASK_NOT_OPEN: 'The task is no longer available',
  TASK_ALREADY_ASSIGNED: 'An executor has already been chosen',
  TASK_HAS_EXECUTOR: 'A task with an executor cannot be deleted',
  APPLICATION_NOT_PENDING: 'The application has already been decided',
  RESULT_LOCKED: 'The result is under review, editing is locked',
  NO_RESULT_FILES: 'Add a result file',
  ALREADY_IN_REVIEW: 'The result is already under review',
  TASK_NOT_IN_REVIEW: 'There is no result under review',
  TASK_ALREADY_DONE: 'The deal is already completed',
  CHAT_CLOSED: 'The chat is closed',
  ALREADY_DECIDED: 'The decision has already been made',
  DOMAIN_EXISTS: 'The domain is already on the list',
  INVALID_TRANSITION: 'This action is not available in the current status',
  INSUFFICIENT_FUNDS: 'Insufficient funds',
  INSUFFICIENT_BALANCE: 'Not enough money on the balance to withdraw',
  RATE_LIMITED: 'Too many attempts. Try again later',
  INTERNAL_ERROR: 'Something went wrong. Try again later',
};

const RESULT_FILE_MESSAGES_EN: typeof RESULT_FILE_MESSAGES_UK = {
  FILE_TYPE_NOT_ALLOWED: 'This file type is not allowed for security reasons',
  FILE_TOO_LARGE: 'The file is too large. The maximum size is 50 MB',
} as unknown as typeof RESULT_FILE_MESSAGES_UK;

const NETWORK = { uk: 'Немає зв’язку із сервером. Спробуйте ще раз.', en: 'No connection to the server. Please try again.' };

/**
 * The text of an error code in the chosen UI language. NETWORK_ERROR is the client's own code; an unknown code reads as `fallback`.
 * `resultFile` picks the result-upload texts of FILE_TYPE_NOT_ALLOWED and FILE_TOO_LARGE (US-27).
 */
export function errorText(code: string, fallback: ErrorCode = 'INTERNAL_ERROR', resultFile = false): string {
  const lang = currentLang();
  if (code === 'NETWORK_ERROR') return NETWORK[lang];
  if (resultFile && (code === 'FILE_TYPE_NOT_ALLOWED' || code === 'FILE_TOO_LARGE')) {
    return (lang === 'en' ? RESULT_FILE_MESSAGES_EN : RESULT_FILE_MESSAGES_UK)[code];
  }
  const map: Record<string, string> = lang === 'en' ? MESSAGES_EN : MESSAGES_UK;
  return map[code] ?? map[fallback];
}
