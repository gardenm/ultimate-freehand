import {registerHooks} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm,mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

// Offline host doubles. Run the separate Pi smoke test against an installed Ultimate for its real scheduler.
const mocks = {
  'pi-schema':'export const obj=x=>x,str=()=>({})',
  'pi-durable':'export const defineDoc=x=>x,defineTool=x=>x,defineExtension=x=>x,ROOT_CONVERSATION_ID=1',
  'pi-ai':'export const createProvider=x=>x,createAssistantMessageEventStream=()=>({})',
}
registerHooks({resolve(id,context,next){
  const code=id.startsWith('@earendil-works/') && mocks[id.split('/')[1]]
  return code?{shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(code)}:next(id,context)
}})
const {default:install,Session} = await import('../freehand/server.ts')
const binary=join(import.meta.dirname,'cli.mjs')
process.env.ULTIMATE_FREEHAND_BIN=binary

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'fh-host-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const cwd=join(root,'tree')
  await mkdir(cwd)
  await writeFile(join(cwd,'.git'),'gitdir: fixture')
  const shared=new Map(),closers=[]
  const models=new Map()
  const host={
    projectRoot:root,doc:kind=>kind,
    resource(key,create){if(!shared.has(key)) shared.set(key,create());return shared.get(key)},
    onClose(cleanup){closers.push(cleanup)},
    modelRuntime:{registerNativeProvider(p){models.set(p.id,p)},unregisterProvider(id){models.delete(id)}}
  }
  const doc=Session.initial()
  const data=new Map([[Session,doc],['ultimate.agent-profile',{definition:'freehand'}],
    ['ultimate.workspaces',{items:{2:{state:'ready',path:cwd}}}]])
  const api={conversationId:2,callId:'a',agent:async()=>({cwd,model:{provider:'freehand-local',modelId:'worker'}}),
    output(){},snapshot:async k=>structuredClone(data.get(k)),commit:async fn=>fn({doc:async k=>data.get(k)})}
  const tool=install(host).tools[0]
  return {tool,doc,api,host,closers,models,data}
}
test('extension fences repeat attempts, preserves a session through reload and charges deltas',async t=>{
  const {tool,doc,api,host,closers,models}=await fixture(t)
  assert.equal(tool.replay,'unsafe')
  assert.equal(tool.deferred,true)
  const result=await tool.execute({task:'first'},api,{})
  assert.match(result.output[0].text,/first$/)
  assert.equal(doc.pending,undefined)
  assert.equal(result.usage.cost.total,.2)
  await assert.rejects(tool.execute({task:'same'},api,{}),/inspection/)
  const again=install(host).tools[0]
  await closers[0]()
  assert.equal(models.size,1)
  const second=await again.execute({task:'second'},{...api,callId:'b'},{})
  assert.equal(second.usage.cost.total,.05)
  assert.equal(second.details.session,result.details.session)
  await closers[1]()
  assert.equal(models.size,0)
})
test('a lost acknowledgement leaves the child fenced against new work',async t=>{
  const {tool,api,doc}=await fixture(t)
  const commit=api.commit
  let n=0
  api.commit=async fn=>{if(++n===3) throw Error('lost ack'); return commit(fn)}
  await assert.rejects(tool.execute({task:'test'},api,{}),/lost ack/)
  assert.equal(doc.pending,'a')
  assert.ok(doc.session)
  await assert.rejects(tool.execute({task:'retry'},{...api,callId:'b'},{}),/inspection/)
})
test('ordinary conversations, arbitrary agents and alternate providers cannot run the tool',async t=>{
  const {tool,api,doc,data}=await fixture(t)
  for (const change of [{conversationId:1},{agent:async()=>({})}])
    await assert.rejects(tool.execute({task:'x'},{...api,...change},{}),/subagent start/)
  data.get('ultimate.agent-profile').definition='scout'
  await assert.rejects(tool.execute({task:'x'},api,{}),/subagent start/)
  assert.deepEqual(doc,{})
})

test('project installer stages the extension, supports the worker override and refuses overwrite',async t=>{
  const {host}=await fixture(t)
  const root=host.projectRoot
  const clone=join(root,'clone')
  await mkdir(join(clone,'scripts'),{recursive:true})
  await writeFile(join(clone,'package.json'),'{}')
  await writeFile(join(clone,'scripts/check-extension.ts'),'')
  await writeFile(join(clone,'version'),'#!/bin/sh\nexit 0\n',{mode:0o755})
  const git=(...args)=>execFileSync('git',['-C',root,'-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',...args],{stdio:'pipe'})
  git('init')
  git('-c','user.email=test@example.org','-c','user.name=Fixture','commit','--allow-empty','-m','test')
  const run=flag=>execFileSync(process.execPath,[join(import.meta.dirname,'../install.mjs'),root,clone,flag],
    {env:{...process.env,ULTIMATE_FREEHAND_BIN:join(clone,'version')},stdio:'pipe'})
  run('--check')
  run('--default-worker')
  assert.match(await readFile(join(root,'.ultimate/agents/worker.md'),'utf8'),/name: worker/)
  assert.match(await readFile(join(root,'.ultimate/extensions/freehand/server.ts'),'utf8'),/freehand_run|toolName/)
  assert.throws(()=>run('--default-worker'),/already exists/)
})
