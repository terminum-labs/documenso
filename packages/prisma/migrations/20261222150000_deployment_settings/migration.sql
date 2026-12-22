CREATE TABLE "DeploymentSettings" (
    "id" INTEGER NOT NULL,
    "authSecret" TEXT NOT NULL,
    "encryptionKey" TEXT NOT NULL,
    "secondaryKey" TEXT NOT NULL,
    "signingCertificate" TEXT,
    "signingPassphrase" TEXT,
    "publicOrigin" TEXT,
    "smtpConfig" TEXT,
    "storageConfig" TEXT,
    "setupCodeHash" TEXT,
    "setupCodeExpiresAt" TIMESTAMP(3),
    "ownerClaimedAt" TIMESTAMP(3),
    CONSTRAINT "DeploymentSettings_pkey" PRIMARY KEY ("id")
);
