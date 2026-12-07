import { app } from 'electron'
import { createConnection } from 'net'
import { release } from 'os'
import { request as httpsRequest } from 'https'
import { getZapretStatus } from './zapret'
import { getWarpStatus } from './warp'
import { getTgwsStatus } from './tgws'
import { appLog } from '../utils/app-logger'

/**
 * Main-process helpers for the community section.
 *
 * Everything here treats community content as untrusted input: strategy names
 * must exist in the local Zapret bundle, endpoints and domains are validated,
 * and only a fixed set of actions can be triggered. No payload is ever
 * evaluated as a command.
 */

export interface AccessProbeResult {
  id: string
  label: string
  host: string
  ok: boolean
  ms: number
  status?: number
  error?: string
}

export interface HostProbeResult {
  host: string
  port: number
  ok: boolean
  ms: number
  error?: string
}

export interface CommunityDiagnostics {
  version: string
  os: string
  platform: string
  arch: string
  activeModule: string
  modules: Record<string, string>
}

const PROBE_TIMEOUT_MS = 2_600

const SERVICES: Array<{ id: string; label: string; host: string; path: string }> = [
  { id: 'youtube', label: 'YouTube', host: 'www.youtube.com', path: '/generate_204' },
  { id: 'discord', label: 'Discord', host: 'discord.com', path: '/api/v9/gateway' },
  { id: 'telegram', label: 'Telegram', host: 'api.telegram.org', path: '/' },
  { id: 'steam', label: 'Steam', host: 'store.steampowered.com', path: '/' },
  { id: 'chatgpt', label: 'ChatGPT', host: 'chatgpt.com', path: '/' }
]

function probeHttps(host: string, path: string): Promise<{ ok: boolean; ms: number; status?: number; error?: string }> {
  return new Promise((resolve) => {
    const started = Date.now()
    let settled = false
    const finish = (value: { ok: boolean; ms: number; status?: number; error?: string }): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      const req = httpsRequest(
        {
          host,
          port: 443,
          path,
          method: 'HEAD',
          headers: {
            'User-Agent': 'Netlyfly-AccessCheck/1.0',
            'Cache-Control': 'no-cache'
          }
        },
        (res) => {
          res.resume()
          // Any HTTP answer means TLS + routing worked. Even 403/404 is a
          // reachable service for the purpose of this check.
          finish({ ok: true, ms: Date.now() - started, status: res.statusCode ?? 0 })
        }
      )
      req.setTimeout(PROBE_TIMEOUT_MS, () => {
        req.destroy()
        finish({ ok: false, ms: Date.now() - started, error: 'timeout' })
      })
      req.on('error', (error) => {
        finish({ ok: false, ms: Date.now() - started, error: error.message })
      })
      req.end()
    } catch (error) {
      finish({
        ok: false,
        ms: Date.now() - started,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })
}

export function probeAccess(): Promise<AccessProbeResult[]> {
  return Promise.all(
    SERVICES.map(async (service) => {
      const result = await probeHttps(service.host, service.path)
      return {
        id: service.id,
        label: service.label,
        host: service.host,
        ok: result.ok,
        ms: result.ms,
        status: result.status,
        error: result.error
      }
    })
  )
}

const HOST_PATTERN = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i

export function probeHost(host: string, port = 443): Promise<HostProbeResult> {
  const cleanHost = String(host ?? '').trim()
  const cleanPort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 443
  if (!HOST_PATTERN.test(cleanHost) || cleanHost.includes('..')) {
    return Promise.resolve({ host: cleanHost, port: cleanPort, ok: false, ms: 0, error: 'bad host' })
  }
  return new Promise((resolve) => {
    const started = Date.now()
    let settled = false
    const finish = (value: HostProbeResult): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      const socket = createConnection({ host: cleanHost, port: cleanPort })
      socket.setTimeout(PROBE_TIMEOUT_MS, () => {
        socket.destroy()
        finish({ host: cleanHost, port: cleanPort, ok: false, ms: Date.now() - started, error: 'timeout' })
      })
      socket.once('connect', () => {
        const ms = Date.now() - started
        socket.destroy()
        finish({ host: cleanHost, port: cleanPort, ok: true, ms })
      })
      socket.once('error', (error) => {
        finish({
          host: cleanHost,
          port: cleanPort,
          ok: false,
          ms: Date.now() - started,
          error: error.message
        })
      })
    } catch (error) {
      finish({
        host: cleanHost,
        port: cleanPort,
        ok: false,
        ms: Date.now() - started,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })
}

export async function communityDiagnostics(): Promise<CommunityDiagnostics> {
  const modules: Record<string, string> = {
    zapret: getZapretStatus().state,
    warp: getWarpStatus().state,
    telegram: getTgwsStatus().state
  }
  const priority = ['zapret', 'warp', 'telegram']
  const active = priority.find((key) => modules[key] === 'running' || modules[key] === 'starting')
  const version = app.getVersion()
  const platform = process.platform
  const arch = process.arch
  const os = `${platform} ${arch} · ${release()}`.trim()
  appLog('info', `community diagnostics requested (v${version})`)
  return {
    version,
    os,
    platform,
    arch,
    activeModule: active ?? 'none',
    modules
  }
}

/** Exported for the auto-picker: measures a list of endpoints in parallel. */
export async function probeEndpoints(
  hosts: string[],
  port: number
): Promise<HostProbeResult[]> {
  return Promise.all(hosts.map((host) => probeHost(host, port)))
}
