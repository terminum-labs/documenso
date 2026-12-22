import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

import { symmetricDecrypt } from './deployment-crypto.mts';
import { deploymentFields } from './deployment-settings.mts';

const generateSecret = () => randomBytes(32).toString('hex');

const defaultCertificatePath = '/opt/documenso/cert.p12';
if (!process.env.NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH && existsSync(defaultCertificatePath)) {
  process.env.NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH = defaultCertificatePath;
}
const suppliedCertificate =
  process.env.NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS || process.env.NEXT_PRIVATE_SIGNING_LOCAL_FILE_PATH;

const generateSigningIdentity = () => {
  const passphrase = generateSecret();
  const pem = execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-subj', '/CN=Documenso',
    '-days', '3650', '-keyout', '-',
  ], { stdio: ['ignore', 'pipe', 'ignore'] });
  const certificate = execFileSync('openssl', ['pkcs12', '-export', '-passout', 'env:P12_PASSPHRASE'], {
    input: pem,
    env: { ...process.env, P12_PASSPHRASE: passphrase },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  return { certificate: certificate.toString('base64'), passphrase };
};

const prisma = new PrismaClient();
try {
  const { settings, code } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(47050003)`;
    const existing = await tx.deploymentSettings.findUnique({ where: { id: 1 } });
    const hasAdmin = await tx.user.count({ where: { roles: { has: 'ADMIN' } } });
    const ownerClaimedAt = existing?.ownerClaimedAt ?? (hasAdmin ? new Date() : null);
    const configuredUrl = process.env.NEXT_PUBLIC_WEBAPP_URL;
    const publicOrigin = existing?.publicOrigin ?? (configuredUrl ? new URL(configuredUrl).origin : null);
    const code = !ownerClaimedAt || !publicOrigin ? randomBytes(24).toString('base64url') : null;
    const state = {
      publicOrigin,
      ownerClaimedAt,
      setupCodeHash: code ? createHash('sha256').update(code).digest('hex') : null,
      setupCodeExpiresAt: code ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null,
    };

    if (existing) {
      return { settings: await tx.deploymentSettings.update({ where: { id: 1 }, data: state }), code };
    }

    const signing = suppliedCertificate ? null : generateSigningIdentity();
    const settings = await tx.deploymentSettings.create({
      data: {
        id: 1,
        authSecret: process.env.NEXTAUTH_SECRET || generateSecret(),
        encryptionKey: process.env.NEXT_PRIVATE_ENCRYPTION_KEY || generateSecret(),
        secondaryKey: process.env.NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY || generateSecret(),
        signingCertificate: signing?.certificate,
        signingPassphrase: signing?.passphrase,
        ...state,
      },
    });
    return { settings, code };
  });

  process.env.NEXTAUTH_SECRET = settings.authSecret;
  process.env.NEXT_PRIVATE_ENCRYPTION_KEY = settings.encryptionKey;
  process.env.NEXT_PRIVATE_ENCRYPTION_SECONDARY_KEY = settings.secondaryKey;
  process.env.NEXT_PUBLIC_WEBAPP_URL = settings.publicOrigin
    ? settings.publicOrigin + (process.env.NEXT_PUBLIC_BASE_PATH ?? '')
    : 'http://localhost:' + process.env.PORT;
  if (!suppliedCertificate) {
    process.env.NEXT_PRIVATE_SIGNING_LOCAL_FILE_CONTENTS = settings.signingCertificate ?? '';
    process.env.NEXT_PRIVATE_SIGNING_PASSPHRASE = settings.signingPassphrase ?? '';
  }

  for (const [group, ciphertext] of [['smtp', settings.smtpConfig], ['storage', settings.storageConfig]]) {
    if (!ciphertext) {
      continue;
    }
    const decrypted = symmetricDecrypt({ key: settings.secondaryKey, data: ciphertext });
    const config = JSON.parse(Buffer.from(decrypted).toString('utf8'));
    for (const { key } of deploymentFields[group]) {
      if (typeof config[key] === 'string' && config[key]) {
        process.env[key] = config[key];
      } else {
        delete process.env[key];
      }
    }
  }

  if (code) {
    process.env.DOCUMENSO_SETUP_PENDING = 'true';
    if (settings.ownerClaimedAt) {
      process.env.DOCUMENSO_ORIGIN_SETUP = 'true';
    }
    console.log('Open /api/setup-owner to claim Documenso.');
    console.log(`Documenso setup code: ${code}`);
  }
} finally {
  await prisma.$disconnect();
}

await import('./build/server/main.js');
