import { SALT_ROUNDS } from '@documenso/lib/constants/auth';
import { createPersonalOrganisation } from '@documenso/lib/server-only/organisation/create-organisation';
import { prisma } from '@documenso/prisma';
import { hash } from '@node-rs/bcrypt';

export const provisionTerminumOwner = async () => {
  const email = 'owner@example.invalid';
  const password = process.env.DOCUMENSO_OWNER_PASSWORD;

  if (!password || !/^[A-Za-z0-9_-]{32,72}$/.test(password)) {
    throw new Error('Invalid generated owner password');
  }

  const { ownerId, needsOrganisation } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(47050003)`;

    const existingOwner = await tx.user.findUnique({
      where: {
        email,
      },
    });

    if (existingOwner && (existingOwner.source !== 'terminum' || !existingOwner.emailVerified)) {
      throw new Error('The owner address is already in use');
    }

    const owner = existingOwner ?? await tx.user.create({
      data: {
        email,
        emailVerified: new Date(),
        name: 'Owner',
        source: 'terminum',
        password: await hash(password, SALT_ROUNDS),
        roles: ['USER', 'ADMIN'],
      },
    });

    const organisation = await tx.organisation.findFirst({
      where: {
        ownerUserId: owner.id,
      },
    });

    return { ownerId: owner.id, needsOrganisation: !organisation };
  });

  if (needsOrganisation) {
    await createPersonalOrganisation({
      userId: ownerId,
      throwErrorOnOrganisationCreationFailure: true,
    });
  }
};
