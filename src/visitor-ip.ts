function isIpAddress(value: string) {
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) {
    return value.split('.').every((octet) => Number(octet) <= 255 && String(Number(octet)) === octet)
  }
  if (value.length > 45 || !value.includes(':') || !/^[a-f0-9:.]+$/i.test(value)) return false
  try {
    return new URL(`https://[${value}]/`).hostname.startsWith('[')
  } catch {
    return false
  }
}

export async function readVisitorIp(endpoint: string, signal: AbortSignal) {
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' || url.username || url.password) return
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
    })
    if (!response.ok) return
    const body: unknown = await response.json()
    const ip = (body as { ip?: unknown } | null)?.ip
    if (typeof ip === 'string' && isIpAddress(ip)) return ip
  } catch {
    // A lookup failure cannot block access to the document.
  }
}
