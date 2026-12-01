import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.106.1';
import { HttpError } from './auth.ts';

/** Call with the subject returned by authenticate(), never with request data. */
export async function consumeEdgeQuota(userId: string, kind: 'ai' | 'zatca', admin?: SupabaseClient) {
  if (!admin) {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) throw new HttpError(503, 'Integration quota is not configured.');
    admin = createClient(url, key, { auth: { persistSession: false } });
  }
  const { error } = await admin.rpc('consume_edge_integration_quota', { p_actor: userId, p_kind: kind });
  if (!error) return;
  if (error.code === '42501') throw new HttpError(403, 'Integration access is unavailable.');
  if (error.code === 'PT429') throw new HttpError(429, 'Integration request limit reached. Retry later.');
  throw new HttpError(503, 'Integration quota is unavailable.');
}
