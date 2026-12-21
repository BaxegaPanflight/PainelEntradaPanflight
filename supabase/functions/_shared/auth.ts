import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2"

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export interface CallerProfile {
  id: string
  role: "viewer" | "receiving" | "admin" | "entry_approver"
  is_active: boolean
}

/**
 * Valida o JWT do usuário (header Authorization) e devolve o perfil.
 * Retorna null se não autenticado ou sem perfil ativo.
 */
export async function getCaller(req: Request, admin: SupabaseClient): Promise<CallerProfile | null> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "")
  if (!token) return null
  const { data: userData, error } = await admin.auth.getUser(token)
  if (error || !userData.user) return null
  const { data: profile } = await admin
    .from("profiles")
    .select("id, role, is_active")
    .eq("id", userData.user.id)
    .maybeSingle()
  if (!profile || !profile.is_active) return null
  return profile as CallerProfile
}
