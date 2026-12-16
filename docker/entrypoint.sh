#!/bin/sh
set -e
echo "Применяю миграции…"
prisma migrate deploy --schema=./prisma/schema.prisma
exec node server.js
