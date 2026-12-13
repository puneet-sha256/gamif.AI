import crypto from 'crypto'
import fs from 'fs-extra'
import path from 'path'
import { DATA_DIR } from '../utils/dataOperations'
import { logger } from '../../utils/logger'

// Minimal Web Push (RFC 8030) sender with VAPID (RFC 8292), using only Node's crypto.
// Messages carry no payload, so no message encryption is needed: the service worker
// fetches the text from /api/reminders/message when the push arrives.

const KEY_FILE = path.join(DATA_DIR, 'vapid.json')
const SUBJECT = process.env.VAPID_SUBJECT || 'mailto:feedback@gamif.ai'

interface VapidKeys {
  publicKey: string // base64url, uncompressed P-256 point
  privateJwk: crypto.JsonWebKey
}

let keysPromise: Promise<VapidKeys> | null = null

const base64url = (input: Buffer | string): string => Buffer.from(input).toString('base64url')

async function loadOrCreateKeys(): Promise<VapidKeys> {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_JWK) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(process.env.VAPID_PRIVATE_JWK) }
  }
  if (await fs.pathExists(KEY_FILE)) return fs.readJson(KEY_FILE)
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = publicKey.export({ format: 'jwk' })
  const raw = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(jwk.x as string, 'base64url'),
    Buffer.from(jwk.y as string, 'base64url'),
  ])
  const keys: VapidKeys = { publicKey: base64url(raw), privateJwk: privateKey.export({ format: 'jwk' }) }
  await fs.ensureDir(DATA_DIR)
  await fs.writeJson(KEY_FILE, keys, { spaces: 2 })
  logger.success('Created VAPID keys for push notifications')
  return keys
}

export function getVapidKeys(): Promise<VapidKeys> {
  keysPromise ??= loadOrCreateKeys()
  return keysPromise
}

export async function getVapidPublicKey(): Promise<string> {
  return (await getVapidKeys()).publicKey
}

function vapidJwt(audience: string, keys: VapidKeys): string {
  const header = base64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  const claims = base64url(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: SUBJECT,
  }))
  const key = crypto.createPrivateKey({ key: keys.privateJwk, format: 'jwk' })
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' })
  return `${header}.${claims}.${base64url(signature)}`
}

export interface PushResult {
  ok: boolean
  status: number
  /** The subscription no longer exists and should be removed */
  gone: boolean
  error?: string
}

export async function sendEmptyPush(endpoint: string, ttlSeconds = 3600): Promise<PushResult> {
  try {
    const keys = await getVapidKeys()
    const audience = new URL(endpoint).origin
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        TTL: String(ttlSeconds),
        Urgency: 'normal',
        Authorization: `vapid t=${vapidJwt(audience, keys)}, k=${keys.publicKey}`,
        'Content-Length': '0',
      },
    })
    const gone = response.status === 404 || response.status === 410
    const ok = response.status >= 200 && response.status < 300
    return { ok, status: response.status, gone, error: ok ? undefined : (await response.text()).slice(0, 200) }
  } catch (error) {
    return { ok: false, status: 0, gone: false, error: error instanceof Error ? error.message : String(error) }
  }
}
