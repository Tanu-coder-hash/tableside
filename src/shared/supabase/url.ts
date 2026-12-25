export function browserEndpoint() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || typeof window === 'undefined') return url;
  const parsed = new URL(url);
  if (
    ['localhost', '127.0.0.1'].includes(parsed.hostname) &&
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname)
  )
    return location.origin + '/local-db';
  return parsed.origin;
}
