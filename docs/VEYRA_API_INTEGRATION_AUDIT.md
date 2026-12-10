# VEYRA 2.0 — API integration audit

Дата проверки: 10 декабря 2026 года.

## Подтверждённое состояние

- Ветка `main` содержит Vite/React-приложение с разделами `home`, `catalog`, `builder`, `history`, `cabinet`, `services`.
- В `main` отсутствуют `api/`, `src/DeveloperAccess.tsx` и серверные обработчики API.
- `main/vercel.json` перенаправляет `/api/:path*` и `/studio` на отдельный Vercel deployment: `veyra-git-feat-veyra-api-keys-p0-koselkovavera3-bytes-projects.vercel.app`.
- Ветка `feat/employee-profiles-p1` содержит отдельную реализацию `api/developer/[...path].js`, `api/admin/*`, `api/inquiries.js`, `src/DeveloperAccess.tsx` и Supabase migrations.
- Ветка `integration/marketplace-p0` намеренно основана на актуальном `main`; эти серверные файлы в неё не перенесены.
- Сам внешний Vercel deployment и его переменные окружения в рамках этой проверки не инспектировались. Поэтому его доступность, актуальность и поведение API не подтверждены.

## Решение

Не менять `vercel.json` и не копировать API-маршруты в интеграционную ветку до проверки внешнего deployment. Существующая маршрутизация — часть действующей архитектуры, даже если её backend-репозиторий не находится в текущей ветке.

## Что требуется проверить перед интеграцией

1. Открыть внешний Vercel deployment и подтвердить, какой GitHub repository/branch/commit его собирает.
2. Проверить доступность `/api/health`, developer API и `/studio` без публикации секретов.
3. Сверить имена и версии переменных окружения только по наличию/отсутствию; значения секретов не копировать в GitHub и чат.
4. Сопоставить API-контракт с кабинетом актуального React-приложения.
5. Выбрать один владеющий backend deployment. Не держать два конкурирующих источника для одинаковых `/api/*` маршрутов.
6. Переносить UI кабинета отдельно от backend, затем подключать его к проверенному API контракту.

## Ограничения безопасности

- Не применять Supabase migrations без отдельной проверки и подтверждения.
- Не включать реальные AI-вызовы, платежи или отправку клиентских сообщений.
- Не раскрывать `SUPABASE_SERVICE_ROLE_KEY`, AI API keys и другие секреты.
- Оставлять операции с внешним эффектом за явным подтверждением пользователя.
- До юридической проверки не включать публичный приём и хранение заявок.

## Статусы

| Область | Статус |
|---|---|
| Marketplace 32 роли и пакеты | Ветка интеграции, frontend DEMO |
| Главная без карточек AI-сотрудников | Проверено по исходнику |
| API backend в актуальном `main` | Отсутствует локально; запросы проксируются наружу |
| Внешний API deployment | Не проверен |
| Developer cabinet в актуальном `main` | Компонент не подключён |
| Supabase / live AI / payments | Не активированы в рамках этой работы |
| Production deployment новой ветки | Не подтверждён |


## Дополнительная сверка исходного runtime-репозитория

Проверен отдельный приватный репозиторий `koselkovavera3-byte/VEYRA`:

- Его `main` содержит `api/index.js`, который экспортирует Express-приложение из `server/src/server.js`.
- В Express-коде определены `/api/health`, `/api/runtime/status`, `/api/ai-sales/status`, `/api/ready`, а также Studio endpoints.
- В `VEYRA/main/vercel.json` нет rewrite на отдельный API deployment; `api/index.js` — единственная функция в каталоге `api/` на проверенном снимке.
- Ветка `feat/veyra-api-keys-p0` также содержит `api/index.js` и runtime-код, но её `vercel.json` не подтверждает, что отдельные пути `/api/health` и `/api/studio/*` корректно маршрутизируются на Express handler.
- Следовательно, исходный backend-код существует, но соответствие внешнего deployment URL и конкретного Git commit, а также маршрутизация вложенных API-путей остаются НЕПОДТВЕРЖДЁННЫМИ. Недоступность URL в проверке браузерного инструмента не является доказательством отказа сервера.

### Вывод для интеграции

Не менять proxy target в VEYRA 2.0 только на основании существования runtime в другом репозитории. Сначала подтвердить в Vercel, какой проект и commit обслуживают target URL, затем проверить реальные HTTP ответы для `/api/health`, `/api/studio/config` и `/api/ai-sales/status`. Если Express endpoint не принимает вложенные пути, нужен отдельный catch-all route или согласованная конфигурация rewrites в backend-проекте. Любое такое изменение — отдельный PR в backend-репозитории, не изменение frontend proxy вслепую.


## Проверка GitHub Actions runtime-репозитория

Проверен текущий `main` репозитория `koselkovavera3-byte/VEYRA`:

- HEAD: `c6fd1c7b15844daf869c0c24aa0205f6a79b4390`.
- На этот commit найдены три завершённых запуска `VEYRA CI`, все с итогом `failure`.
- В последнем запуске №1941 завершились ошибкой jobs `test`, `cloudflare-runtime` и `supabase-rls`; Cloudflare Preview был пропущен.
- Логи завершившихся jobs не удалось получить (GitHub artifact/log endpoint вернул BlobNotFound), поэтому точные причины падения не установлены.
- Commit status также показывает Vercel `build-rate-limit`.

Это не доказывает неисправность каждого API endpoint, но означает, что runtime repository сейчас нельзя считать CI-verified. Не переносить его backend в VEYRA 2.0 как проверенный production runtime до восстановления зелёного CI и smoke tests.

