// admin-invite-user — convida um colaborador para o painel (docs/FUNCTIONS.md).
// Autenticação: usuário logado com role = 'admin' e ativo.
// Input:  { email, full_name, department?, role }
// Output: { user_id, invited: true }
import { getCaller, serviceClient } from "../_shared/auth.ts"
import { corsHeaders, errorResponse, json } from "../_shared/http.ts"

const ROLES = ["viewer", "receiving", "admin", "entry_approver"] as const
type Role = (typeof ROLES)[number]
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  if (req.method !== "POST") return errorResponse(405, "method_not_allowed")

  const admin = serviceClient()

  const caller = await getCaller(req, admin)
  if (!caller) return errorResponse(401, "unauthorized")
  if (caller.role !== "admin") return errorResponse(403, "forbidden")

  let body: { email?: unknown; full_name?: unknown; department?: unknown; role?: unknown }
  try {
    body = await req.json()
  } catch {
    return errorResponse(400, "invalid_json")
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : ""
  const department = typeof body.department === "string" ? body.department.trim() || null : null
  const role = body.role as Role

  if (!EMAIL_RE.test(email)) return errorResponse(400, "invalid_email", "E-mail inválido")
  if (!fullName) return errorResponse(400, "invalid_full_name", "Informe o nome")
  if (!ROLES.includes(role)) return errorResponse(400, "invalid_role", "Papel inválido")

  // 409 se o e-mail já existir.
  const { data: existing } = await admin.from("profiles").select("id").eq("email", email).maybeSingle()
  if (existing) return errorResponse(409, "email_exists", "Já existe um usuário com este e-mail")

  const siteUrl = Deno.env.get("PANEL_SITE_URL") ?? req.headers.get("origin") ?? ""
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName, department },
    redirectTo: siteUrl ? `${siteUrl.replace(/\/$/, "")}/aceitar-convite` : undefined,
  })
  if (inviteError || !invited.user) {
    if (inviteError?.code === "email_exists" || inviteError?.status === 422) {
      return errorResponse(409, "email_exists", "Já existe um usuário com este e-mail")
    }
    console.error("inviteUserByEmail failed", inviteError)
    return errorResponse(500, "invite_failed", "Não foi possível enviar o convite")
  }

  const userId = invited.user.id

  // O trigger handle_new_user já criou o profile (viewer, inativo).
  // Aqui definimos nome, departamento e papel, e ativamos o acesso.
  const { error: profileError } = await admin
    .from("profiles")
    .update({ full_name: fullName, department, role, is_active: true })
    .eq("id", userId)
  if (profileError) {
    console.error("profile update failed", profileError)
    return errorResponse(500, "profile_update_failed", "Convite enviado, mas o perfil não foi atualizado")
  }

  await admin.from("audit_logs").insert({
    actor_id: caller.id,
    action: "user_invited",
    entity: "profiles",
    entity_id: userId,
    payload: { email, role, department },
  })

  return json({ user_id: userId, invited: true })
})
