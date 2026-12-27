import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { supabase } from "@/lib/supabase"

export interface ScanStatus {
  agent_online: boolean
  /** Alguém pediu a leitura e ela ainda não terminou. */
  pending: boolean
  last_scan_at: string | null
  last_scan_failed: boolean
}

const REFRESH_MS = 30_000
const PENDING_REFRESH_MS = 2000

/** Última leitura da pasta pelo agente e o pedido de leitura imediata ("Atualizar agora"). */
export function useFolderScan(onFinished: () => unknown) {
  const [status, setStatus] = useState<ScanStatus | null>(null)
  const [requesting, setRequesting] = useState(false)
  /** last_scan_at de quando esta pessoa clicou; undefined se não há pedido dela em andamento. */
  const requestedFrom = useRef<string | null | undefined>(undefined)
  const finished = useRef(onFinished)
  useEffect(() => {
    finished.current = onFinished
  })

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_scan_status").single<ScanStatus>()
    if (error) return
    setStatus(data)
    if (data.pending || requestedFrom.current === undefined) return
    const before = requestedFrom.current
    requestedFrom.current = undefined
    void finished.current()
    if (data.last_scan_failed) toast.error("O agente não conseguiu concluir a leitura da pasta. Avise o TI")
    else if (data.last_scan_at !== before) toast.success("Pasta lida. A lista está atualizada")
    else toast.error("O agente não respondeu. A leitura automática continua")
  }, [])

  const pending = status?.pending ?? false
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => !document.hidden && void refresh(), pending ? PENDING_REFRESH_MS : REFRESH_MS)
    const onVisible = () => !document.hidden && void refresh()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [refresh, pending])

  async function scanNow() {
    setRequesting(true)
    const { data: accepted, error } = await supabase.rpc("request_scan")
    setRequesting(false)
    if (error) {
      toast.error("Não foi possível pedir a atualização. Tente novamente")
      return
    }
    if (!accepted) {
      void finished.current()
      void refresh()
      toast.error("O agente está offline, então a pasta não pode ser lida agora. Avise o TI")
      return
    }
    requestedFrom.current = status?.last_scan_at ?? null
    setStatus((s) => ({ agent_online: true, last_scan_at: null, last_scan_failed: false, ...s, pending: true }))
  }

  return { status, busy: requesting || pending, scanNow }
}
