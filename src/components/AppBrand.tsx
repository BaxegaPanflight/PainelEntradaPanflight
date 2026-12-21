import { FileTextIcon } from "lucide-react"

export function AppBrand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <FileTextIcon className="size-4" />
      </span>
      <span className="font-semibold leading-tight">
        {compact ? "Entrada de NF" : "Painel de Entrada de Notas Fiscais"}
      </span>
    </div>
  )
}
