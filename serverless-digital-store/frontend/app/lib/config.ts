// Next.js only inlines NEXT_PUBLIC_ variables when they are written out in full like this.
function trimSlash(value: string | undefined): string {
  return (value ?? "").replace(/\/+$/, "");
}

export const API_URL = trimSlash(process.env.NEXT_PUBLIC_API_URL);
export const COGNITO_AUTHORITY = trimSlash(process.env.NEXT_PUBLIC_COGNITO_AUTHORITY);
export const COGNITO_CLIENT_ID = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? "";
export const COGNITO_DOMAIN = trimSlash(process.env.NEXT_PUBLIC_COGNITO_DOMAIN);
export const IMAGE_BASE = trimSlash(process.env.NEXT_PUBLIC_IMAGE_BASE);
