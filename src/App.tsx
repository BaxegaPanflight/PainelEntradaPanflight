import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom"
import { AuthProvider } from "@/auth/AuthProvider"
import { RequireAdmin, RequireAuth } from "@/auth/guards"
import { ErrorBoundary } from "@/components/FullPageError"
import { Toaster } from "@/components/ui/sonner"
import AppLayout from "@/layouts/AppLayout"
import AcceptInvitePage from "@/pages/AcceptInvitePage"
import LoginPage from "@/pages/LoginPage"
import MyAccountPage from "@/pages/MyAccountPage"
import DashboardPage from "@/pages/DashboardPage"
import InvoiceDetailPage from "@/pages/InvoiceDetailPage"
import PendingInvoicesPage from "@/pages/PendingInvoicesPage"
import ReceivingPage from "@/pages/ReceivingPage"
import SuppliersPage from "@/pages/SuppliersPage"
import AgentsPage from "@/pages/admin/AgentsPage"
import ImportsPage from "@/pages/admin/ImportsPage"
import SettingsPage from "@/pages/admin/SettingsPage"
import UsersPage from "@/pages/admin/UsersPage"

// Convites enviados pelo painel do Supabase voltam para a Site URL (raiz),
// não para /aceitar-convite. Se o link trouxe um convite (ou erro de link),
// leva a pessoa para criar a senha, mantendo o hash para o Supabase ler.
function FallbackRedirect() {
  const { hash } = useLocation()
  const params = new URLSearchParams(hash.replace(/^#/, ""))
  if (params.get("type") === "invite" || params.has("error")) {
    return <Navigate to={{ pathname: "/aceitar-convite", hash }} replace />
  }
  return <Navigate to="/notas-pendentes" replace />
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/aceitar-convite" element={<AcceptInvitePage />} />

            <Route element={<RequireAuth />}>
              <Route element={<AppLayout />}>
                <Route path="/notas-pendentes" element={<PendingInvoicesPage />} />
                <Route path="/notas-pendentes/:id" element={<InvoiceDetailPage />} />
                <Route path="/recebimento" element={<ReceivingPage />} />
                <Route path="/resumo" element={<DashboardPage />} />
                <Route path="/fornecedores" element={<SuppliersPage />} />
                <Route path="/minha-conta" element={<MyAccountPage />} />

                <Route element={<RequireAdmin />}>
                  <Route path="/admin/importacoes" element={<ImportsPage />} />
                  <Route path="/admin/usuarios" element={<UsersPage />} />
                  <Route path="/admin/agentes" element={<AgentsPage />} />
                  <Route path="/admin/configuracoes" element={<SettingsPage />} />
                </Route>
              </Route>
            </Route>

            <Route path="*" element={<FallbackRedirect />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="bottom-center" richColors />
      </AuthProvider>
    </ErrorBoundary>
  )
}
