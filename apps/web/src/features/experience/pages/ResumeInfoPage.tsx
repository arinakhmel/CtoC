import { EXPERIENCE_CONFIRMED_LABEL_UK } from '@ctoc/shared';
import { Link } from 'react-router-dom';
import type { PageConfig } from '../../../routes.config';
import { PageTitle } from '../../../ui/PageTitle';

/**
 * /resume-info: US-05. A public page (no sign-in) that explains, before registration, how the experience record of the résumé is
 * confirmed: the platform creates it by itself when a customer accepts the result, and a student can neither add nor edit one (BR-60,
 * BR-62), so the text never says that a user adds projects. The example (sc.3) is an illustration with an invented task, not data.
 * W-17 (decided): sc.2 is a content check, tested as «the text has no such claim».
 */
export function ResumeInfoPage({ page }: { page: PageConfig }) {
  return (
    <article aria-labelledby="page-title" className="resume-info">
      <h1 id="page-title"><PageTitle page={page} /></h1>
      <p>
        Запис про досвід у резюме не пишете ви і не пише замовник: його автоматично створює платформа CtoC після того, як замовник
        прийняв вашу роботу.
      </p>

      <section aria-labelledby="how-title">
        <h2 id="how-title">Як з'являється запис</h2>
        <ol>
          <li>Ви виконуєте завдання й завантажуєте результат.</li>
          <li>Замовник приймає результат.</li>
          <li>Платформа автоматично додає до вашого профілю підтверджений запис про це завдання.</li>
        </ol>
      </section>

      <section aria-labelledby="verified-title">
        <h2 id="verified-title">Чому йому можна вірити</h2>
        <ul>
          <li>Кожен запис верифіковано платформою: він має позначку «{EXPERIENCE_CONFIRMED_LABEL_UK}».</li>
          <li>Запис не можна додати чи змінити вручну, у тому числі самому студентові. Редагування профілю на позначку не впливає.</li>
          <li>Запис з'являється лише за завдання, яке справді виконано й прийнято замовником.</li>
        </ul>
      </section>

      <section aria-labelledby="example-title">
        <h2 id="example-title">Приклад запису</h2>
        <ul aria-label="Приклад запису про досвід" className="experience-list">
          <li>
            <article aria-labelledby="example-record-title">
              <h3 id="example-record-title">Telegram-бот для запису клієнтів на консультацію</h3>
              <p className="badge badge-verified">{EXPERIENCE_CONFIRMED_LABEL_UK}</p>
              <p className="bio">
                Бот на Node.js (grammY) із вибором вільного часу, підтвердженням запису та нагадуванням за добу. Дані зберігаються в
                SQLite, розгортання на безкоштовному хостингу.
              </p>
              <p>
                Виконано: <time dateTime="2026-03-14">14.03.2026</time>
              </p>
            </article>
          </li>
        </ul>
        <p>Це ілюстрація: так виглядатиме підтверджений запис у вашому профілі після першого прийнятого завдання.</p>
      </section>

      <p>
        <Link to="/register">Зареєструватися</Link>
      </p>
    </article>
  );
}
