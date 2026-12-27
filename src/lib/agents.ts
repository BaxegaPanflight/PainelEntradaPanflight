import { useEffect, useState } from "react"
import { supabase } from "@/lib/supabase"

export const AGENT_REFRESH_MS = 30_000
/** Mesmo limite de cron_mark_stale_agents (db/schemas.sql). */
export const OFFLINE_AFTER_MS = 15 * 60_000

/** Quantos agentes ativos pararam de dar sinal. Só administradores leem esta tabela. */
export function useOfflineAgentCount(enabled: boolean): number {
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    const load = async () => {
      if (document.hidden) return
      const { count: total, error } = await supabase
        .from("local_agents")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true)
        .lt("last_heartbeat_at", new Date(Date.now() - OFFLINE_AFTER_MS).toISOString())
      // Em caso de falha, mantém o último valor conhecido.
      if (!disposed && !error) setCount(total ?? 0)
    }
    void load()
    const timer = setInterval(() => void load(), AGENT_REFRESH_MS)
    const onVisible = () => void load()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [enabled])

  return enabled ? count : 0
}
