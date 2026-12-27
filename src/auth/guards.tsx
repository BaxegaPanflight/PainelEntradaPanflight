import { Navigate, Outlet, useLocation } from "react-router-dom"
import { Loader2Icon } from "lucide-react"
import { ProfileError } from "@/components/FullPageError"
import { useAuth } from "./AuthProvider"

export function FullPageLoader() {
  return (
    <div className="flex min-h-svh items-center justify-center text-muted-foreground">
      <Loader2Icon className="size-6 animate-spin" aria-label="Carregando" />
    </div>
  )
}

/** Exige sessão + perfil ativo. */
export function RequireAuth() {
  const { session, profile, loading, profileFailed } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageLoader />
  if (profileFailed) return <ProfileError />
  if (!session || !profile) return <Navigate to="/login" replace state={{ from: location }} />
  return <Outlet />
}

/** Exige papel admin (deve ficar dentro de RequireAuth). */
export function RequireAdmin() {
  const { profile } = useAuth()
  if (profile?.role !== "admin") return <Navigate to="/notas-pendentes" replace />
  return <Outlet />
}
