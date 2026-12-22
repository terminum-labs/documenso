import { createHash } from 'node:crypto';

import { formatPath } from '@documenso/lib/constants/app';
import { SALT_ROUNDS } from '@documenso/lib/constants/auth';
import { createPersonalOrganisation } from '@documenso/lib/server-only/organisation/create-organisation';
import { prisma } from '@documenso/prisma';
import { hash } from '@node-rs/bcrypt';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

const claimSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{32}$/),
  email: z.string().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).refine((value) => Buffer.byteLength(value) <= 72),
});
const originSetupSchema = claimSchema.pick({ code: true });

export const parsePublicOrigin = (value: string | undefined) => {
  try {
    const url = new URL(value ?? '');
    return ['https:', 'http:'].includes(url.protocol) && url.origin === value ? url.origin : null;
  } catch {
    return null;
  }
};

const claimOwner = async (input: z.infer<typeof claimSchema>, publicOrigin: string) => {
  const setupCodeHash = createHash('sha256').update(input.code).digest('hex');
  const pendingClaim = {
    id: 1,
    ownerClaimedAt: null,
    setupCodeHash,
    setupCodeExpiresAt: { gt: new Date() },
  };

  if (!(await prisma.deploymentSettings.findFirst({ where: pendingClaim, select: { id: true } }))) {
    return false;
  }

  const password = await hash(input.password, SALT_ROUNDS);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(47050003)`;
    const claimed = await tx.deploymentSettings.updateMany({
      where: { ...pendingClaim, setupCodeExpiresAt: { gt: new Date() } },
      data: {
        publicOrigin,
        ownerClaimedAt: new Date(),
        setupCodeHash: null,
        setupCodeExpiresAt: null,
      },
    });

    if (claimed.count !== 1) {
      return false;
    }

    await tx.user.create({
      data: {
        email: input.email,
        emailVerified: new Date(),
        name: 'Owner',
        source: 'terminum',
        password,
        roles: ['USER', 'ADMIN'],
      },
    });
    return true;
  });
};

const claimOrigin = async (code: string, publicOrigin: string) => {
  const claimed = await prisma.deploymentSettings.updateMany({
    where: {
      id: 1,
      ownerClaimedAt: { not: null },
      publicOrigin: null,
      setupCodeHash: createHash('sha256').update(code).digest('hex'),
      setupCodeExpiresAt: { gt: new Date() },
    },
    data: {
      publicOrigin,
      setupCodeHash: null,
      setupCodeExpiresAt: null,
    },
  });
  return claimed.count === 1;
};

export const ensureOwnerOrganisation = async () => {
  const owner = await prisma.user.findFirst({
    where: { source: 'terminum', roles: { has: 'ADMIN' } },
    select: { id: true, ownedOrganisations: { select: { id: true }, take: 1 } },
  });

  if (owner && !owner.ownedOrganisations.length) {
    await createPersonalOrganisation({
      userId: owner.id,
      throwErrorOnOrganisationCreationFailure: true,
    });
  }
};

export const ownerSetup = new Hono();

ownerSetup.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; form-action 'self'");
  c.header('Referrer-Policy', 'same-origin');
  if (process.env.DOCUMENSO_SETUP_PENDING !== 'true') {
    return c.notFound();
  }
  await next();
});

ownerSetup.get('/', (c) => c.html(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claim Documenso</title><h1>Claim Documenso</h1>
<p>Get the setup code from the app's private deployment logs.</p>
<form method="post">
<p><label>Setup code <input name="code" autocomplete="off" required></label></p>
${process.env.DOCUMENSO_ORIGIN_SETUP === 'true' ? '<button>Set public origin</button>' : `
<p><label>Email <input name="email" type="email" autocomplete="email" required></label></p>
<p><label>Password <input name="password" type="password" autocomplete="new-password" minlength="12" required></label></p>
<button>Claim owner account</button>`}
</form></html>`));

ownerSetup.post('/', bodyLimit({ maxSize: 4096 }), async (c) => {
  const origin = parsePublicOrigin(c.req.header('Origin'));
  const fetchSite = c.req.header('Sec-Fetch-Site');
  if (
    !origin ||
    (!origin.startsWith('https://') && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) ||
    (fetchSite && fetchSite !== 'same-origin')
  ) {
    return c.text('Invalid request origin', 403);
  }

  if (c.req.header('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
    return c.text('Unsupported content type', 415);
  }

  const form = await c.req.parseBody();
  const ownerInput = claimSchema.safeParse(form);
  const originInput = originSetupSchema.safeParse(form);
  const claimed = process.env.DOCUMENSO_ORIGIN_SETUP === 'true'
    ? originInput.success && await claimOrigin(originInput.data.code, origin)
    : ownerInput.success && await claimOwner(ownerInput.data, origin);
  if (!claimed) {
    return c.text('Invalid or expired setup code or invalid owner details', 400);
  }

  process.env.NEXT_PUBLIC_WEBAPP_URL = origin + (process.env.NEXT_PUBLIC_BASE_PATH ?? '');
  delete process.env.DOCUMENSO_SETUP_PENDING;
  delete process.env.DOCUMENSO_ORIGIN_SETUP;
  await ensureOwnerOrganisation();

  return c.redirect(formatPath('/signin'), 303);
});
