type SettingField = {
  key: string;
  label: string;
  options?: readonly string[];
  secret?: boolean;
};

export const deploymentFields = {
  smtp: [
    { key: 'NEXT_PRIVATE_SMTP_TRANSPORT', label: 'Email transport', options: ['smtp-auth','smtp-api','resend','mailchannels'] },
    { key: 'NEXT_PRIVATE_SMTP_HOST', label: 'SMTP host' },
    { key: 'NEXT_PRIVATE_SMTP_PORT', label: 'SMTP port' },
    { key: 'NEXT_PRIVATE_SMTP_SECURE', label: 'Implicit TLS', options: ['false','true'] },
    { key: 'NEXT_PRIVATE_SMTP_UNSAFE_IGNORE_TLS', label: 'Disable STARTTLS', options: ['false','true'] },
    { key: 'NEXT_PRIVATE_SMTP_SERVICE', label: 'SMTP service' },
    { key: 'NEXT_PRIVATE_SMTP_USERNAME', label: 'SMTP username' },
    { key: 'NEXT_PRIVATE_SMTP_PASSWORD', label: 'SMTP password', secret: true },
    { key: 'NEXT_PRIVATE_SMTP_APIKEY_USER', label: 'SMTP API username' },
    { key: 'NEXT_PRIVATE_SMTP_APIKEY', label: 'SMTP API key', secret: true },
    { key: 'NEXT_PRIVATE_SMTP_FROM_NAME', label: 'From name' },
    { key: 'NEXT_PRIVATE_SMTP_FROM_ADDRESS', label: 'From address' },
    { key: 'NEXT_PRIVATE_RESEND_API_KEY', label: 'Resend API key', secret: true },
    { key: 'NEXT_PRIVATE_MAILCHANNELS_API_KEY', label: 'MailChannels API key', secret: true },
    { key: 'NEXT_PRIVATE_MAILCHANNELS_ENDPOINT', label: 'MailChannels endpoint' },
    { key: 'NEXT_PRIVATE_MAILCHANNELS_DKIM_DOMAIN', label: 'MailChannels DKIM domain' },
    { key: 'NEXT_PRIVATE_MAILCHANNELS_DKIM_SELECTOR', label: 'MailChannels DKIM selector' },
    { key: 'NEXT_PRIVATE_MAILCHANNELS_DKIM_PRIVATE_KEY', label: 'MailChannels DKIM private key', secret: true },
  ] as readonly SettingField[],
  storage: [
    { key: 'NEXT_PUBLIC_UPLOAD_TRANSPORT', label: 'Storage provider', options: ['database','s3','azure-blob'] },
    { key: 'NEXT_PRIVATE_UPLOAD_BUCKET', label: 'S3 bucket' },
    { key: 'NEXT_PRIVATE_UPLOAD_REGION', label: 'S3 region' },
    { key: 'NEXT_PRIVATE_UPLOAD_ENDPOINT', label: 'S3 endpoint' },
    { key: 'NEXT_PRIVATE_UPLOAD_FORCE_PATH_STYLE', label: 'S3 path-style addresses', options: ['false','true'] },
    { key: 'NEXT_PRIVATE_UPLOAD_ACCESS_KEY_ID', label: 'S3 access key ID', secret: true },
    { key: 'NEXT_PRIVATE_UPLOAD_SECRET_ACCESS_KEY', label: 'S3 secret access key', secret: true },
    { key: 'NEXT_PRIVATE_UPLOAD_DISTRIBUTION_DOMAIN', label: 'CloudFront distribution URL' },
    { key: 'NEXT_PRIVATE_UPLOAD_DISTRIBUTION_KEY_ID', label: 'CloudFront key ID' },
    { key: 'NEXT_PRIVATE_UPLOAD_DISTRIBUTION_KEY_CONTENTS', label: 'CloudFront private key', secret: true },
    { key: 'NEXT_PRIVATE_UPLOAD_AZURE_ACCOUNT_NAME', label: 'Azure account name' },
    { key: 'NEXT_PRIVATE_UPLOAD_AZURE_ACCOUNT_KEY', label: 'Azure account key', secret: true },
    { key: 'NEXT_PRIVATE_UPLOAD_AZURE_CONTAINER', label: 'Azure container' },
    { key: 'NEXT_PRIVATE_UPLOAD_AZURE_ENDPOINT', label: 'Azure endpoint' },
  ] as readonly SettingField[],
};

export type DeploymentGroup = keyof typeof deploymentFields;

export const readDeploymentSettings = (group: DeploymentGroup) =>
  Object.fromEntries(deploymentFields[group].map(({ key }) => [key, process.env[key] ?? '']));

export const parseDeploymentSettings = (group: DeploymentGroup, form: FormData, previous: Record<string, string>) => {
  const settings: Record<string, string> = {};
  for (const { key, options, secret } of deploymentFields[group]) {
    const submitted = form.get(key);
    if (typeof submitted !== 'string' || submitted.length > 8192) {
      return null;
    }

    const value = secret ? submitted : submitted.trim();
    if (options && value && !options.includes(value)) {
      return null;
    }
    settings[key] = secret && form.has(`clear_${key}`) ? '' : value || (secret ? previous[key] ?? '' : '');
  }

  const smtpPort = settings.NEXT_PRIVATE_SMTP_PORT;
  if (smtpPort && (!/^[0-9]+$/.test(smtpPort) || Number(smtpPort) < 1 || Number(smtpPort) > 65535)) {
    return null;
  }
  if (settings.NEXT_PRIVATE_SMTP_TRANSPORT === 'smtp-api' && (!settings.NEXT_PRIVATE_SMTP_HOST || !settings.NEXT_PRIVATE_SMTP_APIKEY)) {
    return null;
  }
  if (settings.NEXT_PRIVATE_SMTP_TRANSPORT === 'resend' && !settings.NEXT_PRIVATE_RESEND_API_KEY) {
    return null;
  }
  if (settings.NEXT_PUBLIC_UPLOAD_TRANSPORT === 's3' && !settings.NEXT_PRIVATE_UPLOAD_BUCKET) {
    return null;
  }
  if (settings.NEXT_PUBLIC_UPLOAD_TRANSPORT === 'azure-blob' && (!settings.NEXT_PRIVATE_UPLOAD_AZURE_ACCOUNT_NAME || !settings.NEXT_PRIVATE_UPLOAD_AZURE_ACCOUNT_KEY || !settings.NEXT_PRIVATE_UPLOAD_AZURE_CONTAINER)) {
    return null;
  }
  return settings;
};
