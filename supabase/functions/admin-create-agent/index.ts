// admin-create-agent — cadastra um agente local e gera a chave dele (docs/FUNCTIONS.md).
// A chave só aparece nesta resposta; o banco guarda apenas o hash SHA-256.
import { sha256Hex } from "../_shared/agent.ts"
import { getCaller, serviceClient } from "../_shared/auth.ts"
import { corsHeaders, errorResponse, json } from "../_shared/http.ts"

function generateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return "nfa_" + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  if (req.method !== "POST") return errorResponse(405, "method_not_allowed")

  const db = serviceClient()
  const caller = await getCaller(req, db)
  if (!caller) return errorResponse(401, "unauthorized")
  if (caller.role !== "admin") return errorResponse(403, "forbidden")

  const body = await req.json().catch(() => null)
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name || name.length > 100) return errorResponse(400, "invalid_name", "Informe um nome de até 100 caracteres")

  const apiKey = generateKey()
  const { data: agent, error } = await db
    .from("local_agents")
    .insert({ name, api_key_hash: await sha256Hex(new TextEncoder().encode(apiKey)) })
    .select("id")
    .single()
  if (error) {
    console.error("agent insert failed", error)
    return errorResponse(500, "create_failed", "Não foi possível cadastrar o agente")
  }

  const { error: auditError } = await db.from("audit_logs").insert({
    actor_id: caller.id,
    action: "agent_created",
    entity: "local_agents",
    entity_id: agent.id,
    payload: { name },
  })
  if (auditError) console.error("audit insert failed", auditError)

  return json({ agent_id: agent.id, api_key: apiKey })
})
