import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { DOCUMENSO_ENCRYPTION_SECONDARY_KEY } from '@documenso/lib/constants/crypto';
import { getSiteSettings } from '@documenso/lib/server-only/site-settings/get-site-settings';
import { SITE_SETTINGS_BANNER_ID } from '@documenso/lib/server-only/site-settings/schemas/banner';
import { SITE_SETTINGS_EMAIL_BLOCKLIST_ID } from '@documenso/lib/server-only/site-settings/schemas/email-blocklist';
import { symmetricDecrypt, symmetricEncrypt } from '@documenso/lib/universal/crypto';
import {
  deploymentFields,
  parseDeploymentSettings,
  readDeploymentSettings,
  type DeploymentGroup,
} from '@documenso/lib/universal/deployment-settings';
import { prisma } from '@documenso/prisma';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { data, Form } from 'react-router';

import { parsePublicOrigin } from '../../../../server/terminum-owner';
import { AdminEmailBlocklistSection } from '~/components/general/admin-email-blocklist-section';
import { AdminSiteBannerSection } from '~/components/general/admin-site-banner-section';
import { SettingsHeader } from '~/components/general/settings-header';
import type { Route } from './+types/site-settings';

const readGroup = (group: DeploymentGroup, ciphertext: string | null): Record<string, string> => {
  if (!ciphertext) {
    return readDeploymentSettings(group);
  }
  if (!DOCUMENSO_ENCRYPTION_SECONDARY_KEY) {
    throw new Error('Missing deployment settings encryption key');
  }
  const plaintext = symmetricDecrypt({ key: DOCUMENSO_ENCRYPTION_SECONDARY_KEY, data: ciphertext });
  return JSON.parse(Buffer.from(plaintext).toString('utf8'));
};

const redactGroup = (group: DeploymentGroup, ciphertext: string | null) => {
  const config = readGroup(group, ciphertext);
  return Object.fromEntries(
    deploymentFields[group].map(({ key, secret }) => [key, secret ? '' : config[key] ?? '']),
  );
};

export async function loader() {
  const settings = await getSiteSettings();

  const banner = settings.find((setting) => setting.id === SITE_SETTINGS_BANNER_ID);
  const emailBlocklist = settings.find((setting) => setting.id === SITE_SETTINGS_EMAIL_BLOCKLIST_ID);

  const record = process.env.TARGET_TERMINUM === 'true'
    ? await prisma.deploymentSettings.findUnique({
        where: {
          id: 1,
        },
        select: {
          publicOrigin: true,
          smtpConfig: true,
          storageConfig: true,
        },
      })
    : null;

  const deployment = record ? {
    publicOrigin: record.publicOrigin,
    smtp: redactGroup('smtp', record.smtpConfig),
    storage: redactGroup('storage', record.storageConfig),
  } : null;
  return { banner, emailBlocklist, deployment };
}

export async function action({ request }: Route.ActionArgs) {
  if (process.env.TARGET_TERMINUM !== 'true') {
    throw new Response(null, { status: 404 });
  }

  if (request.headers.get('Origin') !== new URL(NEXT_PUBLIC_WEBAPP_URL()).origin) {
    throw new Response(null, { status: 403 });
  }

  const form = await request.formData();
  const group = form.get('group');
  if (group === 'smtp' || group === 'storage') {
    const column = group === 'smtp' ? 'smtpConfig' : 'storageConfig';
    const key = DOCUMENSO_ENCRYPTION_SECONDARY_KEY;
    if (!key) {
      throw new Error('Missing deployment settings encryption key');
    }
    const saved = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(47050003)`;
      const record = await tx.deploymentSettings.findUniqueOrThrow({
        where: {
          id: 1,
        },
      });
      const previous = readGroup(group, record[column]);
      const settings = parseDeploymentSettings(group, form, previous);
      if (!settings) {
        return false;
      }

      if (group === 'storage') {
        const locationFields = [
          'NEXT_PUBLIC_UPLOAD_TRANSPORT',
          'NEXT_PRIVATE_UPLOAD_BUCKET',
          'NEXT_PRIVATE_UPLOAD_ENDPOINT',
          'NEXT_PRIVATE_UPLOAD_AZURE_ACCOUNT_NAME',
          'NEXT_PRIVATE_UPLOAD_AZURE_CONTAINER',
          'NEXT_PRIVATE_UPLOAD_AZURE_ENDPOINT',
        ];
        const activeStorage = readDeploymentSettings('storage');
        const locationChanged = locationFields.some((field) => settings[field] !== activeStorage[field]);
        if (locationChanged && await tx.documentData.findFirst({
          where: {
            type: 'S3_PATH',
          },
          select: {
            id: true,
          },
        })) {
          return false;
        }
      }

      const ciphertext = symmetricEncrypt({ key, data: JSON.stringify(settings) });
      await tx.deploymentSettings.update({
        where: {
          id: 1,
        },
        data: {
          [column]: ciphertext,
        },
      });
      return true;
    });
    return data({ saved, group }, { status: saved ? 200 : 400 });
  }

  const value = form.get('publicOrigin');
  const origin = typeof value === 'string' ? parsePublicOrigin(value.trim()) : null;

  if (!origin) {
    return data({ saved: false, group: 'origin' }, { status: 400 });
  }

  await prisma.deploymentSettings.update({
    where: {
      id: 1,
    },
    data: {
      publicOrigin: origin,
    },
  });

  return { saved: true, group: 'origin' };
}

export default function AdminSiteSettingsPage({ loaderData, actionData }: Route.ComponentProps) {
  const { banner, emailBlocklist, deployment } = loaderData;

  const { _ } = useLingui();

  return (
    <div>
      <SettingsHeader title={_(msg`Site Settings`)} subtitle={_(msg`Manage your site settings here`)} />

      <div className="mt-8 space-y-12">
        {deployment && (
          <Form method="post" className="space-y-2">
            <label htmlFor="deployment-origin">
              <Trans>Public origin</Trans>
            </label>
            <Input id="deployment-origin" type="url" name="publicOrigin" defaultValue={deployment.publicOrigin ?? ''} required />
            <Button type="submit"><Trans>Save public origin</Trans></Button>
            {actionData?.group === 'origin' && (
              <p role="status">
                {actionData.saved ? <Trans>Saved. Restart Documenso to apply.</Trans> : <Trans>Enter an HTTP or HTTPS origin without a path.</Trans>}
              </p>
            )}
          </Form>
        )}

        {deployment && (
          <>
            {(['smtp', 'storage'] as const).map((group) => (
              <details key={group}>
                <summary className="cursor-pointer font-medium">
                  {group === 'smtp' ? <Trans>Global email settings</Trans> : <Trans>Object storage settings</Trans>}
                </summary>
                <Form method="post" className="mt-3 grid gap-3">
                  <input type="hidden" name="group" value={group} />
                  {deploymentFields[group].map(({ key, label, options, secret }) => (
                    <div key={key}>
                      <label htmlFor={key}>{label}</label>
                      {options ? (
                        <select id={key} name={key} defaultValue={deployment[group][key]} className="ml-2">
                          <option value="">Default</option>
                          {options.map((option) => <option key={option}>{option}</option>)}
                        </select>
                      ) : (
                        <Input id={key} name={key} defaultValue={deployment[group][key]} type={secret ? 'password' : 'text'} autoComplete={secret ? 'new-password' : undefined} maxLength={8192} />
                      )}
                      {secret && (
                        <label className="flex gap-2">
                          <input type="checkbox" name={`clear_${key}`} />
                          <Trans>Clear stored value</Trans>
                        </label>
                      )}
                    </div>
                  ))}
                  <Button type="submit" className="w-fit">
                    {group === 'smtp' ? <Trans>Save global email settings</Trans> : <Trans>Save object storage settings</Trans>}
                  </Button>
                  {actionData?.group === group && (
                    <p role="status">
                      {actionData.saved ? <Trans>Saved. Restart Documenso to apply.</Trans> : group === 'storage'
                        ? <Trans>Check the provider settings. The storage location cannot change while existing documents use object storage.</Trans>
                        : <Trans>Check the required settings for this provider.</Trans>}
                    </p>
                  )}
                </Form>
              </details>
            ))}
          </>
        )}

        <AdminSiteBannerSection banner={banner} />

        <AdminEmailBlocklistSection emailBlocklist={emailBlocklist} />
      </div>
    </div>
  );
}
