# Вкусняшка

Каталог рецептов с поиском, личным кабинетом и избранным.

## Запуск в Windows

Запустите Docker Desktop и откройте PowerShell в папке с compose.yaml. Команды создадут локальный .env при первом запуске и запустят приложение.

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    $secretBytes = New-Object byte[] 48
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($secretBytes) } finally { $rng.Dispose() }
    "JWT_SECRET=$([Convert]::ToBase64String($secretBytes))" | Set-Content -LiteralPath .env -Encoding ascii
}
docker compose up -d --build --wait
```

Откройте [http://localhost:3000](http://localhost:3000). Если в .env задан APP_PORT, используйте этот порт. В текущей рабочей копии это [http://localhost:3100](http://localhost:3100).

Для демонстрации загрузите 13 готовых рецептов.

```powershell
docker compose exec server node dist/demo/seed.js
```

Демонстрационный вход — `demo-a@vkusnyashka.test` с паролем `demo-password-1`. Второй аккаунт — `demo-b@vkusnyashka.test` с паролем `demo-password-2`.

## Режим защиты

Чтобы Express обслуживал интерфейс и API с одного адреса, выполните команды ниже. Сайт откроется на том же порту.

```powershell
docker compose stop client server
docker compose --profile defense up -d --build --wait app
```

Чтобы загрузить демоданные при первом запуске этого режима, выполните `docker compose --profile defense exec app node dist/demo/seed.js`.

Для остановки используйте `docker compose --profile defense stop`. Эта команда сохраняет базу данных. Для возврата к обычному режиму после остановки выполните `docker compose up -d --build --wait`.
