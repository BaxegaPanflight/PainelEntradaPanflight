// agent-wait-scan — o agente avisa o fim da leitura e espera um pedido de "Atualizar agora" (docs/FUNCTIONS.md).
import { serveAgent } from "../_shared/agent.ts"
import { errorResponse, json } from "../_shared/http.ts"

/** Abaixo do limite de tempo das Edge Functions e do tempo de espera do agente (90 s). */
const MAX_WAIT_SECONDS = 60
const CHECK_EVERY_MS = 3000

serveAgent(async ({ agentId, db, body }) => {
  const { wait_seconds: wait, scan_ok: scanOk } = body
  if (!Number.isInteger(wait) || (wait as number) < 0 || (wait as number) > MAX_WAIT_SECONDS) return errorResponse(400, "invalid_wait_seconds")
  if (scanOk !== undefined && typeof scanOk !== "boolean") return errorResponse(400, "invalid_scan_ok")

  if (scanOk !== undefined) {
    const { error } = await db.rpc("report_agent_scan", { p_agent_id: agentId, p_ok: scanOk })
    if (error) throw error
  }
  // Com intervalos longos, é esta chamada que mantém o agente online.
  const { error: beatError } = await db.from("local_agents").update({ last_heartbeat_at: new Date().toISOString() }).eq("id", agentId)
  if (beatError) throw beatError

  const deadline = Date.now() + (wait as number) * 1000
  while (Date.now() < deadline) {
    const { data, error } = await db.rpc("take_scan_request", { p_agent_id: agentId })
    if (error) throw error
    if (data) return json({ scan_requested: true })
    await new Promise((resolve) => setTimeout(resolve, Math.min(CHECK_EVERY_MS, Math.max(0, deadline - Date.now()))))
  }
  return json({ scan_requested: false })
})
