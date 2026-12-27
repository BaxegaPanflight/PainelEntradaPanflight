import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import type { Session } from "@supabase/supabase-js"
import { supabase } from "@/lib/supabase"
import type { Profile } from "@/lib/types"

interface AuthState {
  session: Session | null
  profile: Profile | null
  /** true enquanto a sessão ou o perfil ainda estão carregando */
  loading: boolean
  /** true quando há sessão, mas o perfil não pôde ser carregado */
  profileFailed: boolean
  /** true quando o usuário foi deslogado por estar com is_active = false */
  deactivated: boolean
  /** true quando o usuário chegou por um link de recuperação de senha */
  passwordRecovery: boolean
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
  clearDeactivated: () => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionReady, setSessionReady] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileFailed, setProfileFailed] = useState(false)
  const [deactivated, setDeactivated] = useState(false)
  const [passwordRecovery, setPasswordRecovery] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionReady(true)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      // Não chamar o Supabase de forma síncrona aqui (recomendação do supabase-js).
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true)
      setSession(newSession)
      setSessionReady(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id

  const loadProfile = useCallback(async (uid: string) => {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, email, department, role, is_active")
      .eq("id", uid)
      .maybeSingle()
    setProfileFailed(!!error)
    if (!error && (!data || !data.is_active)) {
      // Sem perfil ou perfil inativo: desloga e mostra o aviso.
      setDeactivated(true)
      setProfile(null)
      await supabase.auth.signOut()
    } else if (data) {
      setProfile(data as Profile)
    }
  }, [])

  useEffect(() => {
    if (!userId) {
      setProfile(null)
      setProfileFailed(false)
      return
    }
    void loadProfile(userId)
  }, [userId, loadProfile])

  const value: AuthState = {
    session,
    profile,
    loading: !sessionReady || (!!userId && !profile && !deactivated && !profileFailed),
    profileFailed: !!userId && !profile && profileFailed,
    deactivated,
    passwordRecovery,
    refreshProfile: async () => {
      if (userId) await loadProfile(userId)
    },
    signOut: async () => {
      setPasswordRecovery(false)
      await supabase.auth.signOut()
    },
    clearDeactivated: () => setDeactivated(false),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider")
  return ctx
}
