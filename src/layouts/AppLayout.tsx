import { useState } from "react"
import { NavLink, Outlet } from "react-router-dom"
import {
  BarChart3Icon,
  Building2Icon,
  FileClockIcon,
  FileTextIcon,
  LogOutIcon,
  MenuIcon,
  PackageCheckIcon,
  ServerIcon,
  SettingsIcon,
  UserCircleIcon,
  UsersIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useAuth } from "@/auth/AuthProvider"
import { AppBrand } from "@/components/AppBrand"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useOfflineAgentCount } from "@/lib/agents"
import { ROLE_LABELS } from "@/lib/types"
import { cn } from "@/lib/utils"

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

// Navegação por papel (docs/PAGINAS.md): os 4 itens principais para todos os papéis ativos.
const MAIN_NAV: NavItem[] = [
  { to: "/notas-pendentes", label: "Notas pendentes", icon: FileTextIcon },
  { to: "/recebimento", label: "Recebimento", icon: PackageCheckIcon },
  { to: "/resumo", label: "Resumo", icon: BarChart3Icon },
  { to: "/fornecedores", label: "Fornecedores", icon: Building2Icon },
]

// Área admin: somente role = 'admin'.
const ADMIN_NAV: NavItem[] = [
  { to: "/admin/importacoes", label: "Importações", icon: FileClockIcon },
  { to: "/admin/usuarios", label: "Usuários", icon: UsersIcon },
  { to: "/admin/agentes", label: "Agentes", icon: ServerIcon },
  { to: "/admin/configuracoes", label: "Configurações", icon: SettingsIcon },
]

interface NavItemsProps {
  items: NavItem[]
  onNavigate: () => void
  highlight?: string
  /** Aviso ao lado do item, por rota. */
  alerts?: Record<string, string | undefined>
}

function NavItems({ items, onNavigate, highlight, alerts }: NavItemsProps) {
  return (
    <ul className="grid gap-0.5">
      {items.map(({ to, label, icon: Icon }) => (
        <li key={to}>
          <NavLink
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-muted-foreground transition-colors pointer-coarse:py-3 hover:bg-muted hover:text-foreground",
                isActive && "bg-muted font-medium text-foreground",
                highlight === to && !isActive && "text-foreground",
              )
            }
          >
            <Icon className="size-4" />
            {label}
            {alerts?.[to] && (
              <Badge variant="destructive" className="ml-auto">
                {alerts[to]}
              </Badge>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

export default function AppLayout() {
  const { profile, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const isAdmin = profile?.role === "admin"
  const offlineAgents = useOfflineAgentCount(isAdmin)
  if (!profile) return null

  const agentAlert = offlineAgents === 0 ? undefined : offlineAgents === 1 ? "Offline" : `${offlineAgents} offline`
  const close = () => setOpen(false)

  const sidebar = (
    <nav className="flex h-full flex-col gap-6 p-3" aria-label="Menu principal">
      <div className="hidden px-1 pt-1 lg:block">
        <AppBrand compact />
      </div>
      <NavItems
        items={MAIN_NAV}
        onNavigate={close}
        highlight={profile.role === "receiving" ? "/recebimento" : undefined}
      />
      {isAdmin && (
        <div className="grid gap-1">
          <p className="px-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Admin</p>
          <NavItems items={ADMIN_NAV} onNavigate={close} alerts={{ "/admin/agentes": agentAlert }} />
        </div>
      )}
      <div className="mt-auto grid gap-1 border-t pt-3">
        <NavLink
          to="/minha-conta"
          onClick={close}
          className={({ isActive }) =>
            cn("flex items-center gap-2 rounded-md px-2.5 py-2 text-sm hover:bg-muted", isActive && "bg-muted")
          }
        >
          <UserCircleIcon className="size-4 shrink-0" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{profile.full_name}</span>
            <span className="block truncate text-xs text-muted-foreground">{ROLE_LABELS[profile.role]}</span>
          </span>
        </NavLink>
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-muted-foreground pointer-coarse:py-3 hover:bg-muted hover:text-foreground"
        >
          <LogOutIcon className="size-4" />
          Sair
        </button>
      </div>
    </nav>
  )

  return (
    <div className="min-h-svh bg-muted/30 lg:grid lg:grid-cols-[240px_1fr]">
      {/* Topo (mobile/tablet) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background px-4 lg:hidden">
        <AppBrand compact />
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={open ? "Fechar menu" : agentAlert ? "Abrir menu. Há agente offline" : "Abrir menu"}
          onClick={() => setOpen(!open)}
        >
          {open ? <XIcon /> : <MenuIcon />}
          {!open && agentAlert && <span className="absolute top-1 right-1 size-2 rounded-full bg-destructive" />}
        </Button>
      </header>

      {/* Menu lateral */}
      <aside
        className={cn(
          "fixed inset-x-0 top-14 bottom-0 z-20 overflow-y-auto border-r bg-background lg:sticky lg:top-0 lg:block lg:h-svh",
          open ? "block" : "hidden",
        )}
      >
        {sidebar}
      </aside>

      <main className="min-w-0 p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
