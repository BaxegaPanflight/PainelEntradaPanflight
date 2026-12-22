import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { STATUS_LABELS, type ValidationStatus } from "@/lib/types"

const STATUS_CLASSES: Record<ValidationStatus, string> = {
  ok: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  not_ok: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  pending: "bg-muted text-muted-foreground",
}

export function StatusBadge({ status, large = false }: { status: ValidationStatus; large?: boolean }) {
  return <Badge className={cn(STATUS_CLASSES[status], large && "h-7 px-3 text-sm")}>{STATUS_LABELS[status]}</Badge>
}
