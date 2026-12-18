/**
 * The site's public address, for links in emails sent outside a page request
 * (webhooks). SITE_URL wins; on Vercel, the production domain; locally, port 3000.
 */
export function publicSiteUrl(): string {
  const env = process.env;
  if (env.SITE_URL) return env.SITE_URL.replace(/\/+$/, "");
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return `http://localhost:${env.PORT || 3000}`;
}
