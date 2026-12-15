import { spawn } from 'node:child_process'
import { basename, isAbsolute, join } from 'node:path'
import { lstat, realpath } from 'node:fs/promises'
import type { Usage } from '@earendil-works/pi-ai'

export type Meter = {
  input_tokens: number
  output_tokens: number
  cached_tokens: number
  cache_write_tokens: number
  model_calls: number
  tool_calls: number
  cost_usd: number | null
}
export type Job = {
  cwd: string
  task: string
  session?: string
  signal?: AbortSignal
  binary?: string
  timeoutMs?: number
  onSession: (id: string) => Promise<void>
  progress: (text: string) => void
}
const validId = (s: unknown): s is string =>
  typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{5,127}$/.test(s)

function meter(raw: unknown): Meter {
  if (!raw || typeof raw !== 'object') throw Error('Missing Freehand meter')
  const data = raw as Record<string, unknown>
  function count(key: string) {
    const n = data[key] ?? 0
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw Error('Bad meter field ' + key)
    return n
  }
  const cost = data.cost_usd
  return {
    input_tokens: count('input_tokens'), output_tokens: count('output_tokens'),
    cached_tokens: count('cached_tokens'), cache_write_tokens: count('cache_write_tokens'),
    model_calls: count('model_calls'), tool_calls: count('tool_calls'),
    cost_usd: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null,
  }
}

// Freehand returns the whole session's counters, including earlier messages.
export function difference(now: Meter, old?: Meter): Usage | undefined {
  const delta = (k: Exclude<keyof Meter, 'cost_usd'>) => now[k] - (old?.[k] ?? 0)
  const cacheRead = delta('cached_tokens'), cacheWrite = delta('cache_write_tokens')
  const input = delta('input_tokens') - cacheRead - cacheWrite, output = delta('output_tokens')
  const total = now.cost_usd === null || old?.cost_usd === null
    ? 0 : Math.round((now.cost_usd - (old?.cost_usd ?? 0)) * 1e6) / 1e6
  if (Math.min(input, output, cacheRead, cacheWrite, total) < 0) return undefined
  return { input, output, cacheRead, cacheWrite, totalTokens: input + cacheRead + cacheWrite + output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total } }
}

// Require the child's own Ultimate worktree. This guards against a wrong cwd, not malicious code.
export async function checkWorkspace(root: string, cwd: string, item?: { state?: string; path?: string }) {
  if (!isAbsolute(cwd) || item?.state !== 'ready' || !item.path ||
      await realpath(item.path) !== await realpath(cwd) || await realpath(cwd) === await realpath(root) ||
      !(await lstat(join(cwd, '.git'))).isFile()) {
    throw Error('Freehand requires its own ready Ultimate Git worktree')
  }
}

function environment(): NodeJS.ProcessEnv {
  // Pass a small set of variables. Freehand may still read the user's files.
  const env: NodeJS.ProcessEnv = {}
  for (const k of ['PATH','HOME','USER','LOGNAME','SHELL','LANG','LC_ALL','TMPDIR','TZ',
    'FREEHAND_HOME','OPENAI_API_KEY','ANTHROPIC_API_KEY','HTTPS_PROXY','HTTP_PROXY',
    'NO_PROXY','SSL_CERT_FILE','SSL_CERT_DIR']) {
    if (process.env[k] !== undefined) env[k] = process.env[k]
  }
  for (const k of (process.env.ULTIMATE_FREEHAND_PASS_ENV ?? '').split(',')) {
    if (/^[A-Za-z_][A-Za-z_0-9]*$/.test(k) && process.env[k] !== undefined) env[k] = process.env[k]
  }
  env.PATH = (env.PATH ?? '/usr/bin:/bin').split(':').filter(isAbsolute).join(':') || '/usr/bin:/bin'
  return env
}

async function* lines(stream: NodeJS.ReadableStream) {
  stream.setEncoding('utf8')
  let pending = ''
  for await (const chunk of stream) {
    pending += chunk
    let end: number
    while ((end = pending.indexOf('\n')) >= 0) {
      if (end > 8_388_608) throw Error('Oversized Freehand JSON event')
      const line = pending.slice(0, end).trim()
      pending = pending.slice(end + 1)
      if (line) yield line
    }
    if (pending.length > 8_388_608) throw Error('Oversized Freehand JSON event')
  }
  if (pending.trim()) yield pending
}

export async function run(job: Job) {
  if (job.session !== undefined && !validId(job.session)) throw Error('Invalid session ID')
  if (!job.task.trim() || Buffer.byteLength(job.task) > 262144) throw Error('Expected a text task up to 256 KiB')
  const bin = job.binary ?? process.env.ULTIMATE_FREEHAND_BIN ?? 'freehand'
  if (bin !== 'freehand' && !isAbsolute(bin)) throw Error('Use an absolute path for ULTIMATE_FREEHAND_BIN')
  const args = ['-p', '-', '--json']
  if (job.session) args.push('--resume', job.session)
  const timeout = job.timeoutMs ?? Number(process.env.ULTIMATE_FREEHAND_TIMEOUT_MS ?? 0)
  if (!Number.isSafeInteger(timeout) || timeout < 0 || timeout > 2147483647) throw Error('Invalid timeout')
  job.signal?.throwIfAborted()
  const child = spawn(bin, args, { cwd: job.cwd, detached: true, env: environment(), stdio: 'pipe' })
  let error: Error | undefined, killTimer: NodeJS.Timeout | undefined
  function kill(signal: NodeJS.Signals) {
    if (child.pid) {
      try { process.kill(-child.pid, signal) }
      catch { /* group may already have exited */ }
    }
  }
  function stop(e: Error) {
    if (error) return
    error = e
    kill('SIGINT')
    killTimer = setTimeout(() => kill('SIGKILL'), 1500)
  }
  const abort = () => stop(Error('Freehand cancelled'))
  const closed = new Promise<number | null>(resolve => {
    child.once('error', e => stop(Error('Cannot run Freehand: ' + e.message)))
    child.once('close', code => resolve(code))
  })
  child.stderr.resume() // never copy raw diagnostics or model shell output into the parent
  child.stdin.on('error', e => stop(Error('Freehand stdin failed: ' + e.message)))
  job.signal?.addEventListener('abort', abort, { once: true })
  const timer = timeout ? setTimeout(() => stop(Error('Freehand timed out')), timeout) : undefined
  try {
    child.stdin.end(job.task)
    let id = '', calls = 0, edits = 0, tools = 0
    let result: { summary: string; model: string; meter: Meter } | undefined
    for await (const line of lines(child.stdout)) {
      if (error) throw error
      let event
      try { event = JSON.parse(line) } catch { throw Error('Malformed Freehand JSON') }
      if (!event || typeof event.type !== 'string' || result) throw Error('Invalid Freehand event order')
      if (event.type === 'session') {
        if (id || event.schema !== 1 || !validId(event.id) ||
            event.resumed !== Boolean(job.session) || (job.session && job.session !== event.id))
          throw Error('Bad Freehand session or unsupported schema')
        id = event.id
        await job.onSession(id)
        job.progress('Freehand session ' + id + '\n')
      } else if (!id) {
        throw Error('No Freehand session. Check freehand status and login.')
      } else if (event.type === 'result') {
        // Budget limits can exit 0. A resumed submit finishes with "replied".
        if (!['done', 'replied'].includes(event.status) || typeof event.summary !== 'string' || !event.summary.trim())
          throw Error('Freehand did not finish (' + String(event.status).slice(0, 60) + ')')
        if (typeof event.session !== 'string' || basename(event.session) !== id)
          throw Error('Freehand result session mismatch')
        result = { summary: event.summary, model: typeof event.model === 'string' ? event.model : 'unknown',
          meter: meter(event.usage) }
      } else if (event.type === 'model_call') {
        if (++calls <= 5 || calls % 10 === 0) job.progress('Model call ' + calls + '\n')
      } else if (event.type === 'tool_start') tools++
      else if (event.type === 'context_edit') edits++
    }
    const code = await closed
    if (error) throw error
    if (code !== 0 || !result) throw Error('Freehand exit ' + code + ' without a successful result')
    return { ...result, id, calls, tools, edits }
  } catch (e) {
    stop(e instanceof Error ? e : Error('Freehand protocol error'))
    await closed
    throw error
  } finally {
    clearTimeout(timer)
    clearTimeout(killTimer)
    job.signal?.removeEventListener('abort', abort)
  }
}
