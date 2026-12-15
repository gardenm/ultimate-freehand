import { createAssistantMessageEventStream, createProvider } from '@earendil-works/pi-ai'
import type { Provider, ProviderStreams } from '@earendil-works/pi-ai'
import { defineDoc, defineExtension, defineTool, ROOT_CONVERSATION_ID } from '@earendil-works/pi-durable'
import type { ConversationDocToken, JsonObject } from '@earendil-works/pi-durable'
import { obj, str } from '@earendil-works/pi-schema'
import { checkWorkspace, difference, run } from './runner.ts'
import type { Meter } from './runner.ts'
import { provider, modelId, respond, toolName } from './router.ts'

// Only the public host members needed by a project extension. No paths into the Ultimate clone.
interface Host {
  projectRoot: string
  modelRuntime: { registerNativeProvider(p: Provider): void; unregisterProvider(id: string): void }
  resource<T>(key: string, create: () => T): T
  onClose(cleanup: () => Promise<void>): void
  doc(kind: string): ConversationDocToken<JsonObject> | undefined
}

type State = {
  session?: string
  cwd?: string
  pending?: string
  last?: string
  model?: string
  meter?: Meter
}
export const Session = defineDoc<State>({
  kind: 'freehand.session', version: 1, scope: 'conversation',
  history: 'latest', fork: 'initial', initial: () => ({}), checkpointWhen: () => true,
})
export const docs = [Session]

export function dispatchProvider(): Provider {
  const stream: ProviderStreams['stream'] = (_model, ctx) =>
    respond(createAssistantMessageEventStream(), ctx.messages)
  return createProvider({
    id: provider,
    auth: { apiKey: { name: 'Local Freehand dispatcher', resolve: async () => ({ auth: {} }) } },
    models: [{
      provider, api: provider, id: modelId, name: 'Freehand (worker only)',
      baseUrl: 'http://localhost:0', input: ['text'], reasoning: false,
      contextWindow: 1000000, maxTokens: 65536, rank: 99999,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }],
    api: { stream, streamSimple: stream },
  })
}

export default function freehand(host: Host) {
  const active = host.resource('freehand.facets', () => new Set<symbol>())
  const facet = Symbol('freehand')
  const tool = defineTool({
    name: toolName, description: 'Run the assigned task in a Freehand worker conversation.',
    parameters: obj({ task: str() }), callers: ['model'], deferred: true, replay: 'unsafe',
    execute: async ({ task }, api, context) => {
      const agent = await api.agent(context)
      const id = api.conversationId
      const profile = host.doc('ultimate.agent-profile')
      const workspaces = host.doc('ultimate.workspaces')
      const name = profile && (await api.snapshot(profile, id, context))?.definition
      if (id === ROOT_CONVERSATION_ID || agent.model?.provider !== provider ||
          agent.model.modelId !== modelId || !profile || !workspaces ||
          (name !== 'freehand' && name !== 'worker'))
        throw Error('Use subagent start with agent freehand and model freehand-local/worker')
      const index = await api.snapshot(workspaces, ROOT_CONVERSATION_ID, context)
      const items = index?.items as Record<string, { path: string; state: string }> | undefined
      const cwd = agent.cwd
      if (!cwd) throw Error('No child working directory')
      await checkWorkspace(host.projectRoot, cwd, items?.[String(id)])
      const previous = await api.snapshot(Session, id, context)
      const start = Date.now()
      if (previous?.session && previous.cwd !== cwd) throw Error('Freehand session belongs to another worktree')
      // A crash in the spawn/ack window leaves a fence. Never guess if edits were made.
      await api.commit(async tx => {
        const state = await tx.doc(Session, id)
        if (state.pending || state.last === api.callId)
          throw Error('Previous Freehand attempt needs inspection. Use a fresh child after reconciliation.')
        if (state.cwd && state.cwd !== cwd) throw Error('Worker directory changed')
        state.cwd = cwd
        state.pending = api.callId
      }, context)
      const result = await run({
        task: [
          'You are an Ultimate worker in your own Git worktree. Work only here. Never push, merge or delegate.',
          'Follow repository instructions. For requested changes, verify and commit only your task files when checks pass.',
          'Report evidence and the commit SHA, or explain blockers. For analysis alone leave the tree unchanged.',
          'Ultimate-Conversation: ' + id, '', task,
        ].join('\n'),
        cwd, signal: context.abortSignal, session: previous?.session,
        progress: chunk => api.output(chunk),
        onSession: session => api.commit(async tx => {
          const state = await tx.doc(Session, id)
          if (state.pending !== api.callId) throw Error('Worker ownership changed')
          state.session = session
        }, context),
      })
      const usage = difference(result.meter, previous?.meter)
      await api.commit(async tx => {
        const state = await tx.doc(Session, id)
        if (state.pending !== api.callId) throw Error('Worker ownership changed')
        state.last = api.callId
        state.model = result.model
        state.meter = result.meter
        delete state.pending
      }, context)
      return {
        output: [{ type: 'text', text: result.summary }],
        details: { session: result.id, model: result.model, elapsedMs: Date.now() - start,
          modelCalls: result.calls, toolCalls: result.tools, contextEdits: result.edits,
          cumulative: result.meter, usageAvailable: Boolean(usage) },
        ...(usage ? { usage } : {}),
      }
    },
  })
  host.modelRuntime.registerNativeProvider(dispatchProvider())
  active.add(facet)
  host.onClose(async () => {
    active.delete(facet)
    if (!active.size) host.modelRuntime.unregisterProvider(provider)
  })
  return defineExtension({ name: 'freehand', tools: [tool] })
}
