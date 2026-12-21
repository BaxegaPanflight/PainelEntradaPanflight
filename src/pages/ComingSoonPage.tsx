import { ConstructionIcon } from "lucide-react"

/** Placeholder das rotas que serão construídas na Fase 2 (docs/PLANO.md). */
export default function ComingSoonPage({ title }: { title: string }) {
  return (
    <div className="grid gap-6">
      <h1 className="text-xl font-semibold">{title}</h1>
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-background p-12 text-center">
        <ConstructionIcon className="size-8 text-muted-foreground" />
        <p className="font-medium">Em construção</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Esta tela será entregue na Fase 2, junto com a importação dos XMLs.
        </p>
      </div>
    </div>
  )
}
