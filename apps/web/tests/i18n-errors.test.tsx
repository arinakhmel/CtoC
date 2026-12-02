import { ERROR_STATUS, MESSAGES_UK, type ErrorCode } from '@ctoc/shared';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { errorText, MESSAGES_EN } from '../src/lib/errorText';
import { I18nProvider } from '../src/lib/i18n';
import { formatUah } from '../src/lib/money';

/** Renders the provider once so that the language from localStorage becomes the current one. */
const useLang = (lang: 'uk' | 'en') => {
  window.localStorage.setItem('ctoc.lang', lang);
  render(<I18nProvider>{null}</I18nProvider>);
};

describe('English error texts and money', () => {
  afterEach(() => useLang('uk'));

  it('every error code has an English text', () => {
    for (const code of Object.keys(ERROR_STATUS) as ErrorCode[]) expect(MESSAGES_EN[code]).toMatch(/\w/);
  });

  it('in Ukrainian the texts and «грн» stay as before', () => {
    useLang('uk');
    expect(errorText('INVALID_CREDENTIALS')).toBe(MESSAGES_UK.INVALID_CREDENTIALS);
    expect(errorText('NETWORK_ERROR')).toBe('Немає зв’язку із сервером. Спробуйте ще раз.');
    expect(formatUah(150000)).toMatch(/грн$/);
  });

  it('in English the texts and the currency are English', () => {
    useLang('en');
    expect(errorText('INVALID_CREDENTIALS')).toBe('Wrong email or password');
    expect(errorText('SOMETHING_NEW')).toBe(MESSAGES_EN.INTERNAL_ERROR);
    expect(errorText('FILE_TOO_LARGE', 'INTERNAL_ERROR', true)).toMatch(/50 MB/);
    expect(formatUah(150000)).toBe('1,500 UAH');
  });
});
