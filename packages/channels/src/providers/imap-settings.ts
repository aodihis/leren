import { z } from "zod";

const hostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter the server name")
  .max(253)
  .regex(
    /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/,
    "Enter a server name such as mail.example.com",
  );

export const IMAP_PORTS = [993, 143] as const;

export const SMTP_PORTS = [465, 587] as const;

export const imapSettingsInputSchema = z.object({
  address: z.email("Enter a valid email address").max(320).toLowerCase(),
  username: z.string().trim().max(320).optional(),
  password: z.string().min(1, "Enter the password").max(1024),
  imapHost: hostSchema,
  imapPort: z.literal(IMAP_PORTS, "Choose port 993 or 143"),
  smtpHost: hostSchema,
  smtpPort: z.literal(SMTP_PORTS, "Choose port 465 or 587"),
});

export const imapSettingsSchema = imapSettingsInputSchema.transform(
  ({ username, ...settings }) => ({
    ...settings,
    username: username || settings.address,
  }),
);

export type ImapSettings = z.output<typeof imapSettingsSchema>;

/**
 * Reads the settings that the provider stored as the account's access token. They were valid when
 * they were stored, so a failure means the credentials are corrupt.
 */
export function readStoredSettings(accessToken: string): ImapSettings {
  return imapSettingsSchema.parse(JSON.parse(accessToken));
}
