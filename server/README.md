# ORION MUSIC account API

Каркас авторизации для Cloudflare Workers и D1.

## Локальный запуск

1. Установить Wrangler.
2. Создать D1-базу orion-music.
3. Применить schema.sql.
4. Скопировать wrangler.toml.example в wrangler.toml и указать database id.
5. Запустить wrangler dev.

Пароли хранятся только в виде PBKDF2-SHA-256 хэша с солью. Сессии хранят SHA-256-хэш токена.

API: POST /api/auth/register, POST /api/auth/login, GET /api/auth/me, POST /api/auth/pair/start, POST /api/auth/pair/approve.
