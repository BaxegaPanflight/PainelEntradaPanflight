import { useState, type KeyboardEvent } from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { IMPORT_STATUS_LABELS, type ImportStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

export interface ImportStat {
  day: string
  status: ImportStatus
  total: number
}

// De baixo para cima na coluna. A ordem das cores foi conferida para daltonismo.
const SERIES: { status: ImportStatus; color: string }[] = [
  { status: "imported", color: "bg-chart-1" },
  { status: "duplicate", color: "bg-chart-2" },
  { status: "rejected", color: "bg-chart-3" },
  { status: "error", color: "bg-chart-4" },
]

const count = (n: number) => n.toLocaleString("pt-BR")
const shortDay = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`

/** Menor número redondo (1, 2 ou 5 × 10ⁿ), sempre par, que cobre o valor. */
function niceMax(value: number): number {
  for (let unit = 1; ; unit *= 10) {
    for (const step of [2, 4, 10]) if (step * unit >= value) return step * unit
  }
}

/** Arquivos lidos por dia, empilhados por resultado. `days` traz todos os dias do período, inclusive os sem leitura. */
export function ImportsChart({ days, stats }: { days: string[]; stats: ImportStat[] }) {
  const [active, setActive] = useState<number | null>(null)

  const byDay = new Map<string, Partial<Record<ImportStatus, number>>>()
  for (const s of stats) byDay.set(s.day, { ...byDay.get(s.day), [s.status]: s.total })
  const columns = days.map((day) => {
    const values = byDay.get(day) ?? {}
    return { day, values, total: SERIES.reduce((sum, s) => sum + (values[s.status] ?? 0), 0) }
  })
  const max = niceMax(Math.max(...columns.map((c) => c.total)))
  const labelEvery = Math.ceil(days.length / 6)
  const current = active === null ? null : columns[active]

  function onKeyDown(e: KeyboardEvent) {
    const last = columns.length - 1
    const target = { ArrowLeft: Math.max(0, (active ?? last) - 1), ArrowRight: Math.min(last, (active ?? last) + 1), Home: 0, End: last }[e.key]
    if (target === undefined) return
    e.preventDefault()
    setActive(target)
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {SERIES.map(({ status, color }) => (
          <li key={status} className="flex items-center gap-2">
            <span className={cn("size-2.5 rounded-xs", color)} />
            <span className="text-muted-foreground">{IMPORT_STATUS_LABELS[status]}</span>
            <span className="font-medium tabular-nums">{count(columns.reduce((sum, c) => sum + (c.values[status] ?? 0), 0))}</span>
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        <div className="flex h-48 flex-col justify-between text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
          {[max, max / 2, 0].map((tick) => (
            <span key={tick} className="-my-2">{count(tick)}</span>
          ))}
        </div>
        <div
          className="relative h-48 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          tabIndex={0}
          role="group"
          aria-label="Arquivos por dia. Use as setas para percorrer os dias"
          onKeyDown={onKeyDown}
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && setActive(columns.length - 1)}
          onBlur={() => setActive(null)}
          onPointerLeave={() => setActive(null)}
        >
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
            <span className="border-t" />
            <span className="border-t" />
            <span className="border-t border-foreground/25" />
          </div>
          <div className="absolute inset-0 flex" aria-hidden>
            {columns.map((c, i) => (
              <div
                key={c.day}
                data-day={c.day}
                className={cn("flex h-full min-w-0 flex-1 items-end justify-center px-px", active === i && "bg-muted")}
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
              >
                {c.total > 0 && (
                  <div className="flex w-full max-w-6 flex-col-reverse gap-0.5 overflow-hidden rounded-t-sm" style={{ height: `${(c.total / max) * 100}%` }}>
                    {SERIES.map(({ status, color }) => {
                      const value = c.values[status]
                      // Altura mínima: poucos erros não podem sumir ao lado de muitos importados.
                      return value ? <div key={status} className={cn("min-h-0.5 basis-0", color)} style={{ flexGrow: value }} /> : null
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
          {current && (
            <div
              className="pointer-events-none absolute top-0 z-10 rounded-lg border bg-background px-3 py-2 text-xs shadow-md"
              style={active! < days.length / 2 ? { left: `calc(${((active! + 1) / days.length) * 100}% + 8px)` } : { right: `calc(${(1 - active! / days.length) * 100}% + 8px)` }}
              role="status"
            >
              <p className="mb-1 font-medium">{shortDay(current.day)}</p>
              {current.total === 0 ? (
                <p className="whitespace-nowrap text-muted-foreground">Nenhum arquivo</p>
              ) : (
                SERIES.map(({ status, color }) => (
                  <p key={status} className="flex items-center gap-2 whitespace-nowrap">
                    <span className={cn("h-0.5 w-3", color)} />
                    <span className="font-medium tabular-nums">{count(current.values[status] ?? 0)}</span>
                    <span className="text-muted-foreground">{IMPORT_STATUS_LABELS[status]}</span>
                  </p>
                ))
              )}
            </div>
          )}
        </div>
        <div className="relative col-start-2 mt-1.5 h-4 text-xs text-muted-foreground" aria-hidden>
          {days.map((day, i) =>
            // Conta a partir de hoje, para o último dia sempre ter rótulo.
            (days.length - 1 - i) % labelEvery === 0 ? (
              <span key={day} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${((i + 0.5) / days.length) * 100}%` }}>
                {shortDay(day)}
              </span>
            ) : null,
          )}
        </div>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer pointer-coarse:py-2 text-muted-foreground hover:text-foreground">Ver em tabela</summary>
        <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Dia</TableHead>
                {SERIES.map(({ status }) => (
                  <TableHead key={status} className="text-right last:pr-4">{IMPORT_STATUS_LABELS[status]}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {columns.filter((c) => c.total > 0).reverse().map((c) => (
                <TableRow key={c.day}>
                  <TableCell className="pl-4 tabular-nums">{shortDay(c.day)}</TableCell>
                  {SERIES.map(({ status }) => (
                    <TableCell key={status} className="text-right tabular-nums last:pr-4">{count(c.values[status] ?? 0)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </details>
    </div>
  )
}
