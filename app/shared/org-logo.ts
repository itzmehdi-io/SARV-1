/** Client-side org logo compression and server-side validation limits. */
export const ORG_LOGO_MAX_DATA_URL = 500_000;
export const ORG_LOGO_MAX_DIMENSION = 512;
export const ORG_LOGO_INPUT_MAX_BYTES = 20 * 1024 * 1024;

export const ORG_LOGO_ACCEPTED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/svg+xml",
  "image/webp",
] as const;

export function isOrgLogoDataUrl(value: string): boolean {
  return (
    value.length <= ORG_LOGO_MAX_DATA_URL &&
    /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(value)
  );
}
