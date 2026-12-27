import { Component, useState, type ReactNode } from "react"
import { Loader2Icon } from "lucide-react"
import { useAuth } from "@/auth/AuthProvider"
import { AppBrand } from "@/components/AppBrand"
import { Button } from "@/components/ui/button"

function FullPageMessage({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <div className="grid w-full max-w-sm justify-items-center gap-6 text-center" role="alert">
        <AppBrand />
        <div className="grid gap-1">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{text}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">{children}</div>
      </div>
    </div>
  )
}

/** A sessão existe, mas o perfil não carregou (em geral, falta de conexão). */
export function ProfileError() {
  const { refreshProfile, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  async function retry() {
    setBusy(true)
    await refreshProfile()
    setBusy(false)
  }
  return (
    <FullPageMessage title="Não foi possível conectar" text="Confira a internet e tente novamente.">
      <Button disabled={busy} onClick={() => void retry()}>
        {busy && <Loader2Icon className="animate-spin" />}
        Tentar novamente
      </Button>
      <Button variant="outline" onClick={() => void signOut()}>
        Sair
      </Button>
    </FullPageMessage>
  )
}

/** Evita a tela em branco quando algo inesperado quebra uma página. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <FullPageMessage title="Algo deu errado" text="Recarregue a página. Se continuar, avise o TI.">
        <Button onClick={() => window.location.reload()}>Recarregar</Button>
      </FullPageMessage>
    )
  }
}
