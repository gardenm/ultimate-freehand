import { randomUUID } from 'node:crypto'
import type { AssistantMessage, AssistantMessageEventStream, Message, ToolCall } from '@earendil-works/pi-ai'

export const provider = 'freehand-local'
export const modelId = 'worker'
export const toolName = 'freehand_run'

// This provider is pure dispatch. A generation can be retried without starting a subprocess.
// Only Pi's committed, replay-unsafe tool is allowed to start Freehand.
export function route(messages: readonly Message[]): string | ToolCall {
  const visible = messages.filter(m => m.role !== 'system')
  const last = visible.at(-1)
  if (last?.role === 'toolResult' && last.toolName === toolName) {
    const text = last.content.map(b => b.type === 'text' ? b.text : '').join('\n').trim()
    if (last.isError) return 'BLOCKED. Inspect the Freehand child before retrying. ' + text
    return text || 'BLOCKED. Empty worker result.'
  }
  const parts: string[] = []
  for (let i = visible.length - 1; i >= 0; i--) {
    const m = visible[i]
    if (m.role !== 'user') break
    if (typeof m.content === 'string') parts.unshift(m.content)
    else {
      if (m.content.some(b => b.type !== 'text')) return 'BLOCKED. Freehand worker accepts text only.'
      parts.unshift(m.content.map(b => b.type === 'text' ? b.text : '').join('\n'))
    }
  }
  const task = parts.join('\n\n').trim()
  if (!task) return 'BLOCKED. No worker input.'
  return { type: 'toolCall', id: 'fh_' + randomUUID().replaceAll('-', ''), name: toolName, arguments: { task } }
}

export function respond(out: AssistantMessageEventStream, messages: readonly Message[]) {
  const msg: AssistantMessage = {
    role: 'assistant', api: provider, provider, model: modelId, timestamp: Date.now(),
    stopReason: 'pending', content: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  }
  out.push({ type: 'start', partial: msg })
  const next = route(messages)
  const at = { contentIndex: 0, partial: msg }
  if (typeof next === 'string') {
    const block = { type: 'text' as const, text: '' }
    msg.content.push(block)
    out.push({ type: 'text_start', ...at })
    block.text = next
    out.push({ type: 'text_delta', ...at, delta: next })
    out.push({ type: 'text_end', ...at, content: next })
    msg.stopReason = 'stop'
  } else {
    msg.content.push({ ...next, arguments: {} })
    out.push({ type: 'toolcall_start', ...at })
    msg.content[0] = next
    out.push({ type: 'toolcall_delta', ...at, delta: JSON.stringify(next.arguments) })
    out.push({ type: 'toolcall_end', ...at, toolCall: next })
    msg.stopReason = 'toolUse'
  }
  out.push({ type: 'done', reason: msg.stopReason, message: msg })
  out.end()
  return out
}
