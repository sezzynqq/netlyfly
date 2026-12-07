import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { ThemeProvider as NextThemesProvider } from 'next-themes'
import { init } from '@renderer/utils/init'
import '@renderer/assets/main.css'
import App from '@renderer/App'
import AdminPage from '@renderer/pages/admin'
import AuthDialogHost from '@renderer/components/auth-dialog'
import BaseErrorBoundary from './components/base/base-error-boundary'
import { Toaster } from './components/ui/sonner'
import { AppConfigProvider } from './hooks/use-app-config'

void init()

const isAdminWindow = window.location.hash.startsWith('#/admin')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <NextThemesProvider
      attribute="class"
      enableSystem
      defaultTheme="system"
      forcedTheme={isAdminWindow ? 'dark' : undefined}
    >
      <BaseErrorBoundary>
        <HashRouter>
          <AppConfigProvider>
            {isAdminWindow ? <AdminPage /> : <App />}
            <AuthDialogHost />
            <Toaster richColors position="bottom-right" />
          </AppConfigProvider>
        </HashRouter>
      </BaseErrorBoundary>
    </NextThemesProvider>
  </React.StrictMode>
)
