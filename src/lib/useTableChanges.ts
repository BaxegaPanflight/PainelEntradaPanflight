import { useEffect, useRef, useState } from "react"
import { supabase } from "@/lib/supabase"

export type RealtimeStatus = "connecting" | "live" | "paused"

const GROUP_MS = 2000
let channelCount = 0

/**
 * Avisa quando linhas da tabela são criadas ou alteradas (Realtime).
 * Mudanças próximas são agrupadas, para um lote grande não gerar uma consulta por linha.
 * Também avisa ao reconectar, porque o que mudou na queda não é reenviado.
 */
export function useTableChanges(table: "invoices" | "xml_import_batches", onChange: (inserted: number) => void): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>("connecting")
  const callback = useRef(onChange)
  useEffect(() => {
    callback.current = onChange
  })

  useEffect(() => {
    let disposed = false
    let dropped = false
    let inserted = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const schedule = () => {
      timer ??= setTimeout(() => {
        const count = inserted
        timer = undefined
        inserted = 0
        callback.current(count)
      }, GROUP_MS)
    }

    const channel = supabase
      .channel(`${table}-${++channelCount}`)
      .on("postgres_changes", { event: "*", schema: "public", table }, (change) => {
        if (change.eventType === "INSERT" && !change.new.is_cancelled) inserted++
        schedule()
      })
      .subscribe((state) => {
        if (disposed) return
        if (state !== "SUBSCRIBED") {
          dropped = true
          setStatus("paused")
          return
        }
        setStatus("live")
        if (dropped) schedule()
        dropped = false
      })

    return () => {
      disposed = true
      clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [table])

  return status
}
