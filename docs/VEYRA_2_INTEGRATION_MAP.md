# VEYRA 2.0 — карта объединения с архивом Developer API P0

Дата анализа: 9 декабря 2026 года.

## Базовые источники

1. Репозиторий koselkovavera3-byte/2.0-Veyra, ветка feat/employee-profiles-p1, HEAD b3ba1fa3c395236b9ef4a4069894e99cc2c281b6.
2. Загруженный архив VEYRA-feat-veyra-api-keys-p0(1).zip, снимок исходников от 7 декабря 2026 года.

## Решение по продукту

- VEYRA 2.0 остаётся главным frontend-продуктом: маркетплейс, профили, пакеты, готовые команды, кабинет, Вера и VI.
- Архив P0 используется как источник серверной реализации: Express runtime, API keys, trace, Supabase migrations, Cloudflare Worker.
- Старые HTML-страницы не переносятся поверх React-приложения. В частности, app/clear.html, app/index.html, app/studio.html и старые демонстрационные страницы не должны заменять новый интерфейс.
- Отдельная страница /developers.html публикует документацию по API и явно сообщает, что серверная интеграция в VEYRA 2.0 ещё не включена.

## Что найдено в архиве

- server/src/server.js, api/index.js: Express API.
- server/src/api-keys.js: выпуск, проверка, отзыв API-ключей.
- server/src/trace.js: trace metadata и очистка секретов из ошибок.
- server/src/provider.js: режимы demo/live AI provider.
- supabase/migrations/202612050001_veyra_studio_p0.sql: база Studio.
- supabase/migrations/202612060001_veyra_developer_api_keys.sql: таблицы и политики API keys.
- worker/: Cloudflare Worker и Durable Object limiter.
- app/studio-api-keys.js: клиентский UI для API keys, зависящий от Supabase auth-контекста старого Studio.

## Что можно переносить

| Модуль | Решение |
|---|---|
| API key lifecycle | Переносить после подключения авторизации и серверной конфигурации |
| Хеширование ключей | Сохранить; raw secret показывать только один раз |
| Usage ledger | Сохранить только метаданные, без request body |
| Trace sanitizer | Сохранить и прогнать тесты |
| AI provider | Сохранить fail-closed поведение для live API |
| Rate limiter | Сохранить ограничение P0; не выдавать его за billing-grade metering |
| Supabase migrations | Проверить RLS и применять в порядке Studio → API Keys |
| Старые HTML и визуальные блоки | Не переносить; использовать новый React UI |
| Старый Studio API keys UI | Переписать под модель состояния и auth-контекст VEYRA 2.0, не копировать без адаптации |

## Текущие доказательства

- GitHub Actions для HEAD b3ba1fa3c395236b9ef4a4069894e99cc2c281b6: Build check — success.
- Архив: npm run build — успешно.
- Архив: npm test — 32 passed, 3 failed. Две тестовые группы не запускаются из-за отсутствующей локальной зависимости express; ещё один тест гонки auth-update падает в тестовом harness (resolvers[0] is not a function). Это не позволяет объявить API P0 полностью проверенным.
- npm install в текущем изолированном окружении завершился по таймауту; зависимости не были установлены.
- Ни Supabase migration, ни production secrets, ни live AI provider в ходе этого анализа не подключались.
- Никаких production API keys или credentials в этот PR не добавлялось.

## Порядок следующего этапа

1. Зафиксировать версии зависимостей и добавить lockfile в отдельном проверяемом изменении.
2. Перенести серверные модули в VEYRA 2.0 отдельным PR, проверить Vercel/Cloudflare routing и тесты.
3. Подключить Supabase Auth, затем миграции, затем RLS/isolation tests.
4. Переписать управление API-ключами внутри нового кабинета.
5. Проверить создание/отзыв ключей двумя тестовыми аккаунтами.
6. Включать live AI только после проверки серверных секретов, rate limits, trace и fail-closed поведения.

## Запреты релизного этапа

- Не публиковать SUPABASE_SERVICE_ROLE_KEY или VEYRA_AI_API_KEY в браузере или репозитории.
- Не включать live режим без работающего provider и успешных end-to-end тестов.
- Не считать локальный кабинет или статическую документацию реальной авторизацией.
- Не объявлять внешнее действие выполненным, если есть только текстовый AI-ответ.
- Не добавлять платную инфраструктуру без отдельного обоснования P0.
