#!/bin/sh

if [ "${TARGET_TERMINUM:-}" = "true" ]; then
    set -eu
    : "${DATABASE_URL:?Attach PostgreSQL}" "${NEXT_PUBLIC_WEBAPP_URL:?Set the public URL}"
    : "${NEXTAUTH_SECRET:?Inject a durable generated auth secret}"
    : "${NEXT_PRIVATE_ENCRYPTION_KEY:?Inject a durable generated key}"
    : "${NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY:?Inject a durable generated key}"
    : "${DOCUMENSO_OWNER_PASSWORD:?Inject a generated owner password}"
    : "${NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS:?Inject the generated PKCS#12 certificate}"
    NEXT_PRIVATE_DATABASE_URL="$(node terminum-url.mjs)"
    export NEXT_PRIVATE_DATABASE_URL
    export NEXT_PRIVATE_DIRECT_DATABASE_URL="$NEXT_PRIVATE_DATABASE_URL"
    export PORT="${PORT:-8080}"
    export NEXT_PRIVATE_INTERNAL_WEBAPP_URL="http://127.0.0.1:$PORT${NEXT_PUBLIC_BASE_PATH:-}"
    export NEXT_PUBLIC_DISABLE_SIGNUP=true
    export NEXT_PUBLIC_UPLOAD_TRANSPORT=database
    npx prisma migrate deploy --schema ../../packages/prisma/schema.prisma
    exec node build/server/main.js
fi

# 🚀 Starting Documenso...
printf "🚀 Starting Documenso...\n\n"

# 🔐 Check certificate configuration
printf "🔐 Checking certificate configuration...\n"

CERT_PATH="${NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH:-/opt/documenso/cert.p12}"

if [ -f "$CERT_PATH" ] && [ -r "$CERT_PATH" ]; then
    printf "✅ Certificate file found and readable - document signing is ready!\n"
else
    printf "⚠️ Certificate not found or not readable\n"
    printf "💡 Tip: Documenso will still start, but document signing will be unavailable\n"
    printf "🔧 Check: http://localhost:3000/api/certificate-status for detailed status\n"
fi

printf "\n📚 Useful Links:\n"
printf "📖 Documentation: https://docs.documenso.com\n"
printf "🐳 Self-hosting guide: https://docs.documenso.com/developers/self-hosting\n"
printf "🔐 Certificate setup: https://docs.documenso.com/developers/self-hosting/signing-certificate\n"
printf "🏥 Health check: http://localhost:3000/api/health\n"
printf "📊 Certificate status: http://localhost:3000/api/certificate-status\n"
printf "👥 Community: https://github.com/documenso/documenso\n\n"

# The Prisma schema requires a direct URL. Without a connection pooler, it is the same as the database URL.
export NEXT_PRIVATE_DIRECT_DATABASE_URL="${NEXT_PRIVATE_DIRECT_DATABASE_URL:-$NEXT_PRIVATE_DATABASE_URL}"

printf "🗄️  Running database migrations...\n"
npx prisma migrate deploy --schema ../../packages/prisma/schema.prisma

printf "🌟 Starting Documenso server...\n"
HOSTNAME=0.0.0.0 node build/server/main.js
