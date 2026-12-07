import React, { useEffect, useId, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import {
  CircleAlert,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  UserPlus,
  UserRound,
  X
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import { LOGIN_PATTERN, normalizeLogin, registerUser, signInUser } from '@renderer/lib/community'

export type AuthMode = 'signin' | 'signup'

/** Fired to open the shared auth modal from anywhere in the renderer. */
export const AUTH_DIALOG_EVENT = 'nf:open-auth'

export function openAuthDialog(mode: AuthMode = 'signin'): void {
  try {
    window.dispatchEvent(new CustomEvent(AUTH_DIALOG_EVENT, { detail: { mode } }))
  } catch {
    /* noop */
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const Field: React.FC<{
  id: string
  label: string
  hint?: string
  children: React.ReactNode
}> = ({ id, label, hint, children }) => (
  <div>
    <label
      htmlFor={id}
      className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
    >
      {label}
    </label>
    {children}
    {hint && <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground/80">{hint}</p>}
  </div>
)

const PasswordInput: React.FC<{
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  autoComplete: string
  visible: boolean
  onToggle: () => void
}> = ({ id, value, onChange, placeholder, autoComplete, visible, onToggle }) => (
  <div className="relative">
    <Input
      id={id}
      type={visible ? 'text' : 'password'}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      autoComplete={autoComplete}
      spellCheck={false}
      className="h-10 pr-10"
    />
    <button
      type="button"
      aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
      aria-pressed={visible}
      onClick={onToggle}
      className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  </div>
)

/**
 * One global auth modal for the whole app. It replaces the old inline form so
 * signing in never pushes the page content around.
 */
export const AuthDialogHost: React.FC = () => {
  const uid = useId()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<AuthMode>('signin')
  const [nickname, setNickname] = useState('')
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loginRef = useRef<HTMLInputElement>(null)

  const reset = (next: AuthMode): void => {
    setMode(next)
    setNickname('')
    setLogin('')
    setPassword('')
    setConfirm('')
    setShowPassword(false)
    setShowConfirm(false)
    setBusy(false)
    setError(null)
  }

  useEffect(() => {
    const handleOpen = (event: Event): void => {
      const detail = (event as CustomEvent<{ mode?: AuthMode }>).detail
      reset(detail?.mode === 'signup' ? 'signup' : 'signin')
      setOpen(true)
    }

    const handleKey = (event: KeyboardEvent): void => {
      const modifier = event.ctrlKey || event.metaKey
      if (!modifier || !event.shiftKey || event.key.toLowerCase() !== 'l') return
      event.preventDefault()
      reset('signin')
      setOpen(true)
    }

    window.addEventListener(AUTH_DIALOG_EVENT, handleOpen)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener(AUTH_DIALOG_EVENT, handleOpen)
      window.removeEventListener('keydown', handleKey)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => loginRef.current?.focus(), 80)
    return () => window.clearTimeout(timer)
  }, [open, mode])

  const switchMode = (next: AuthMode): void => {
    setMode(next)
    setPassword('')
    setConfirm('')
    setShowPassword(false)
    setShowConfirm(false)
    setError(null)
  }

  const validate = (): string | null => {
    if (mode === 'signup') {
      const nick = nickname.trim()
      if (nick.length < 2 || nick.length > 24) {
        return 'Никнейм должен быть от 2 до 24 символов'
      }
      if (/[/\\<>]/.test(nick)) {
        return 'Никнейм содержит недопустимые символы'
      }
    }

    const value = normalizeLogin(login)
    if (!value) return 'Введите логин'
    if (value.includes('@')) {
      if (mode === 'signup') return 'В логине нельзя использовать @'
      if (!EMAIL_PATTERN.test(value)) return 'Введите корректный логин'
    } else if (!LOGIN_PATTERN.test(value)) {
      return 'Логин: 3–24 символа, латиница, цифры, точка, дефис или подчёркивание'
    }

    if (password.length < 6) return 'Пароль должен быть не короче 6 символов'
    if (mode === 'signup' && password !== confirm) return 'Пароли не совпадают'
    return null
  }

  const submit = async (): Promise<void> => {
    if (busy) return
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }

    setBusy(true)
    setError(null)
    try {
      if (mode === 'signup') {
        const profile = await registerUser({
          nickname: nickname.trim(),
          login: normalizeLogin(login),
          password
        })
        toast.success('Аккаунт создан', {
          description: `Добро пожаловать, ${profile.nickname}!`
        })
      } else {
        const profile = await signInUser(normalizeLogin(login), password)
        toast.success(`С возвращением, ${profile.nickname}`)
      }
      setOpen(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        setOpen(next)
        if (!next) setError(null)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[310] bg-black/55 backdrop-blur-[3px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content
          data-nf-auth-dialog
          className="fixed left-1/2 top-1/2 z-[320] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[28px] border border-border/70 bg-background/95 shadow-[0_36px_100px_-30px_rgba(0,0,0,0.7)] outline-none backdrop-blur-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95"
        >
          <div className="relative overflow-hidden border-b border-border/60 px-6 pb-5 pt-6">
            <div className="pointer-events-none absolute -right-12 -top-16 size-44 rounded-full bg-foreground/15 blur-3xl" />
            <div className="pointer-events-none absolute -left-16 bottom-0 size-32 rounded-full bg-foreground/10 blur-3xl" />
            <div className="relative flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-foreground/30 bg-foreground/10 text-foreground">
                  {mode === 'signup' ? (
                    <UserPlus className="size-5" />
                  ) : (
                    <LogIn className="size-5" />
                  )}
                </span>
                <div className="min-w-0">
                  <Dialog.Title className="text-[17px] font-semibold tracking-tight">
                    {mode === 'signup' ? 'Создать аккаунт' : 'Вход в аккаунт'}
                  </Dialog.Title>
                  <Dialog.Description className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                    {mode === 'signup'
                      ? 'Никнейм, логин и пароль — почта не нужна.'
                      : 'Введите логин и пароль, чтобы продолжить.'}
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close asChild>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="shrink-0 rounded-full text-muted-foreground"
                >
                  <X className="size-4" />
                  <span className="sr-only">Закрыть</span>
                </Button>
              </Dialog.Close>
            </div>
          </div>

          <div className="px-6 pb-6 pt-4">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-border/60 bg-foreground/[0.03] p-1">
              {(['signin', 'signup'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => switchMode(item)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors',
                    mode === item
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {item === 'signin' ? 'Вход' : 'Регистрация'}
                </button>
              ))}
            </div>

            <form
              className="mt-4 space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                void submit()
              }}
            >
              {mode === 'signup' && (
                <Field
                  id={`${uid}-nickname`}
                  label="Никнейм"
                  hint="Так вас увидят в темах и ответах. От 2 до 24 символов."
                >
                  <Input
                    id={`${uid}-nickname`}
                    value={nickname}
                    onChange={(event) => setNickname(event.target.value)}
                    autoComplete="nickname"
                    maxLength={24}
                    placeholder="Например, Neon"
                    className="h-10"
                    autoFocus={mode === 'signup'}
                  />
                </Field>
              )}

              <Field
                id={`${uid}-login`}
                label="Логин"
                hint={
                  mode === 'signup'
                    ? '3–24 символа: латиница, цифры, точка, дефис или подчёркивание.'
                    : undefined
                }
              >
                <Input
                  ref={loginRef}
                  id={`${uid}-login`}
                  value={login}
                  onChange={(event) => setLogin(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={64}
                  placeholder="Ваш логин"
                  className="h-10"
                  autoFocus={mode === 'signin'}
                />
              </Field>

              <Field id={`${uid}-password`} label="Пароль">
                <PasswordInput
                  id={`${uid}-password`}
                  value={password}
                  onChange={setPassword}
                  placeholder="Минимум 6 символов"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  visible={showPassword}
                  onToggle={() => setShowPassword((value) => !value)}
                />
              </Field>

              {mode === 'signup' && (
                <Field id={`${uid}-confirm`} label="Повторите пароль">
                  <PasswordInput
                    id={`${uid}-confirm`}
                    value={confirm}
                    onChange={setConfirm}
                    placeholder="Ещё раз"
                    autoComplete="new-password"
                    visible={showConfirm}
                    onToggle={() => setShowConfirm((value) => !value)}
                  />
                </Field>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-foreground/30 bg-foreground/10 px-3 py-2.5 text-[11px] leading-relaxed text-foreground"
                >
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                  <span className="break-words">{error}</span>
                </div>
              )}

              <Button
                type="submit"
                className="mt-1 h-10 w-full rounded-xl"
                disabled={busy}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : mode === 'signup' ? (
                  <UserPlus className="size-4" />
                ) : (
                  <LogIn className="size-4" />
                )}
                {busy
                  ? 'Подождите…'
                  : mode === 'signup'
                    ? 'Зарегистрироваться'
                    : 'Войти'}
              </Button>
            </form>

            <p className="mt-4 text-center text-[10.5px] leading-relaxed text-muted-foreground">
              {mode === 'signup' ? 'Уже есть аккаунт?' : 'Нет аккаунта?'}{' '}
              <button
                type="button"
                className="font-semibold text-foreground underline-offset-2 hover:underline"
                onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}
              >
                {mode === 'signup' ? 'Войти' : 'Создать'}
              </button>
            </p>

            <p className="mt-2 flex items-center justify-center gap-1.5 text-[9.5px] text-muted-foreground/70">
              <UserRound className="size-3" />
              Ctrl + Shift + L — открыть это окно
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export default AuthDialogHost
