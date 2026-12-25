import { browserEndpoint } from './url';
import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/shared/types/database';

export function createClient() {
  return createBrowserClient<Database>(
    browserEndpoint()!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
