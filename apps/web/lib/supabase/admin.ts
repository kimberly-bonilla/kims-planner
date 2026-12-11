import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/env";

/**
 * Service-role client: bypasses Row Level Security. Only for webhooks and
 * server code that has already checked who it's acting for. The key never
 * reaches the browser ("server-only" makes importing this from a client
 * component a build error). Null when the key isn't set.
 */
export function createAdminClient(): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  const { url } = supabaseEnv();
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
