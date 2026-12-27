import { useState, type ReactNode } from "react"
import { ChevronLeftIcon, ChevronRightIcon, Loader2Icon, SearchIcon } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { STATUS_LABELS } from "@/lib/types"
import type { RealtimeStatus } from "@/lib/useTableChanges"
import type { PendingInvoicesList } from "@/lib/usePendingInvoices"
import { cn } from "@/lib/utils"

export function RealtimeIndicator({ status }: { status: RealtimeStatus }) {
  if (status === "connecting") return null
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
      <span className={cn("size-2 rounded-full", status === "live" ? "bg-green-600" : "bg-amber-500")} />
      {status === "live" ? "Atualização automática" : "Atualização automática pausada"}
    </p>
  )
}

export function SearchInput({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={label} className="pl-8" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  )
}

type FilterProps = { list: PendingInvoicesList }

export function SupplierFilter({ list }: FilterProps) {
  return (
    <FilterField id="f-supplier" label="Fornecedor">
      <NativeSelect id="f-supplier" value={list.params.get("fornecedor") ?? ""} onChange={(e) => list.setFilters({ fornecedor: e.target.value })}>
        <option value="">Todos</option>
        {list.suppliers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.legal_name}
          </option>
        ))}
      </NativeSelect>
    </FilterField>
  )
}

export function DateFilter({ list, param, label, min, max }: FilterProps & { param: string; label: string; min?: string | null; max?: string | null }) {
  return (
    <FilterField id={`f-${param}`} label={label}>
      <Input
        id={`f-${param}`}
        type="date"
        value={list.params.get(param) ?? ""}
        min={min ?? undefined}
        max={max ?? undefined}
        onChange={(e) => list.setFilters({ [param]: e.target.value })}
      />
    </FilterField>
  )
}

export function PeriodFilters({ list }: FilterProps) {
  return (
    <>
      <DateFilter list={list} param="de" label="Emitida de" max={list.params.get("ate")} />
      <DateFilter list={list} param="ate" label="até" min={list.params.get("de")} />
    </>
  )
}

export function StatusFilter({ list, param, label }: FilterProps & { param: string; label: string }) {
  return (
    <FilterField id={`f-${param}`} label={label}>
      <NativeSelect id={`f-${param}`} value={list.params.get(param) ?? ""} onChange={(e) => list.setFilters({ [param]: e.target.value })}>
        <option value="">Todos</option>
        {Object.entries(STATUS_LABELS).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </NativeSelect>
    </FilterField>
  )
}

export function ClearFiltersButton({ list }: FilterProps) {
  if (!list.hasFilters) return null
  return (
    <Button variant="outline" size="sm" className="justify-self-start" onClick={list.clearFilters}>
      Limpar filtros
    </Button>
  )
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => unknown }) {
  const [busy, setBusy] = useState(false)
  async function retry() {
    setBusy(true)
    await onRetry()
    setBusy(false)
  }
  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        {message}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void retry()}>
          {busy && <Loader2Icon className="animate-spin" />}
          Tentar novamente
        </Button>
      </AlertDescription>
    </Alert>
  )
}

export function EmptyInvoices({ list, message }: FilterProps & { message: string }) {
  return (
    <div className={cn("grid justify-items-center gap-3 rounded-xl border bg-background p-8 text-center text-sm text-muted-foreground", list.loading && "opacity-60")}>
      {list.beyondEnd ? (
        <>
          <p>Esta página não tem mais notas.</p>
          <Button variant="outline" size="sm" onClick={() => list.goToPage(1)}>
            Ir para a primeira página
          </Button>
        </>
      ) : (
        <p>{list.hasFilters ? "Nenhuma nota encontrada para esses filtros." : message}</p>
      )}
    </div>
  )
}

export function Pagination({ list }: FilterProps) {
  const { page, lastPage, loading, goToPage } = list
  if (lastPage <= 1) return null
  return (
    <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
      <span>
        Página {page} de {lastPage}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => goToPage(page - 1)}>
          <ChevronLeftIcon />
          Anterior
        </Button>
        <Button variant="outline" size="sm" disabled={page >= lastPage || loading} onClick={() => goToPage(page + 1)}>
          Próxima
          <ChevronRightIcon />
        </Button>
      </div>
    </div>
  )
}

/** "120 notas pendentes" ou "3 notas encontradas" quando há filtro. */
export function InvoiceCount({ list, fallback }: FilterProps & { fallback: string }) {
  const { rows, beyondEnd, total, hasFilters } = list
  const one = total === 1
  const suffix = hasFilters ? (one ? "encontrada" : "encontradas") : one ? "pendente" : "pendentes"
  return (
    <p className="text-sm text-muted-foreground" aria-live="polite">
      {rows && !beyondEnd ? `${total.toLocaleString("pt-BR")} ${one ? "nota" : "notas"} ${suffix}` : fallback}
    </p>
  )
}
