import { createClient } from "@supabase/supabase-js";

export const supabaseAdminUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

export const supabaseAdmin = supabaseAdminUrl && supabaseServiceRoleKey
  ? createClient(supabaseAdminUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    })
  : null;
