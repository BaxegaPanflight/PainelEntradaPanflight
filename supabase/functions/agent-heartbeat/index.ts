// agent-heartbeat — sinal de vida do agente; devolve a configuração da varredura (docs/FUNCTIONS.md).
import { serveAgent } from "../_shared/agent.ts"
import { errorResponse, json } from "../_shared/http.ts"

const text = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 255) || null : null)

serveAgent(async ({ agentId, db, body }) => {
  const now = new Date().toISOString()
  const { error } = await db
    .from("local_agents")
    .update({ last_heartbeat_at: now, hostname: text(body.hostname), agent_version: text(body.agent_version) })
    .eq("id", agentId)
  if (error) throw error

  const { data: settings, error: settingsError } = await db
    .from("company_settings")
    .select("watched_folder_path, agent_poll_interval_seconds, company_cnpj")
    .maybeSingle()
  if (settingsError) throw settingsError
  if (!settings) return errorResponse(503, "settings_missing", "Cadastre os dados da empresa no painel")

  return json({ agent_id: agentId, ...settings, server_time: now })
})
