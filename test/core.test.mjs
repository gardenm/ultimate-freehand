import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run,checkWorkspace,difference} from '../freehand/runner.ts'
import {route,respond,toolName} from '../freehand/router.ts'
const id='20261214-123456-abcdef'
const base={binary:join(import.meta.dirname,'cli.mjs'), cwd:import.meta.dirname,
  onSession:async s=>assert.equal(s,id),progress:s=>assert.doesNotMatch(s,/SENSITIVE/)}

test('dispatches only fresh user input, once, and echoes the final summary',()=>{
  const messages=[{role:'user',content:'parent history'},{role:'assistant',content:[]},
    {role:'system',content:'private'}, {role:'user',content:'brief'}, {role:'user',content:[{type:'text',text:'extra'}]}]
  const call=route(messages)
  assert.equal(call.name,toolName)
  assert.deepEqual(call.arguments,{task:'brief\n\nextra'})
  const output={role:'toolResult',toolName,toolCallId:call.id,content:[{type:'text',text:'answer'}]}
  messages.push({role:'assistant',content:[call]},output,{role:'system',content:'note'})
  assert.equal(route(messages),'answer')
  output.isError=true
  assert.match(route(messages),/^BLOCKED/)
  assert.match(route([{role:'user',content:[{type:'image'}]}]),/^BLOCKED/)
  messages.push({role:'user',content:'follow-up'})
  assert.equal(route(messages).arguments.task,'follow-up')
})

test('Pi event sequences contain a tool call then a terminal answer',()=>{
  const events=[]
  const out={push:e=>events.push(e), end:()=>{}}
  respond(out,[{role:'user',content:'brief'}])
  assert.deepEqual(events.map(e=>e.type),['start','toolcall_start','toolcall_delta','toolcall_end','done'])
  assert.equal(events.at(-1).reason,'toolUse')
  events.length=0
  respond(out,[{role:'toolResult',toolName,content:[{type:'text',text:'answer'}]}])
  assert.deepEqual(events.map(e=>e.type),['start','text_start','text_delta','text_end','done'])
  assert.equal(events.at(-1).reason,'stop')
})

test('stdin is literal, telemetry excludes shell data and deltas do not double count',async()=>{
  process.env.NO_LEAK_FIXTURE='secret'
  const task='-p $(echo shell) "x"\n🍁'
  const a=await run({...base,task})
  assert.equal(a.summary,task)
  assert.deepEqual([a.id,a.calls,a.tools,a.edits],[id,1,1,1])
  const u=difference(a.meter)
  assert.deepEqual([u.input,u.cacheRead,u.cacheWrite,u.totalTokens],[70,20,10,120])
  const b=await run({...base,task:'second',session:a.id})
  const d=difference(b.meter,a.meter)
  assert.deepEqual([d.input,d.output,d.cost.total],[100,0,.05])
  assert.equal(difference(a.meter,b.meter),undefined)
})

for (const [task,pat] of Object.entries({schema:/schema/,broken:/Malformed/,limit:/stopped_max_cost/,
  missing:/without a successful/,nonzero:/exit 1/,mismatch:/mismatch/,duplicate:/order/})) {
  test('rejects '+task,()=>assert.rejects(run({...base,task}),pat))
}
test('refuses wrong resume session and invalid IDs',async()=>{
  await assert.rejects(run({...base,task:'resume',session:'other_session'}),/session/)
  await assert.rejects(run({...base,task:'resume',session:'../escape'}),/Invalid session/)
})
test('deadline and cancellation terminate a subprocess',async()=>{
  const ctrl=new AbortController()
  const result=run({...base,task:'hang',signal:ctrl.signal})
  setTimeout(()=>ctrl.abort(),100)
  await assert.rejects(result,/cancelled/)
  await assert.rejects(run({...base,task:'hang',timeoutMs:100}),/timed out/)
})
test('a missing CLI has a clear failure',async()=>{
  await assert.rejects(run({...base,task:'x',binary:'/missing-example/freehand'}),/Cannot run Freehand/)
})
test('work must run in its registered, ready Git worktree',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fh-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const root=join(dir,'root'),cwd=join(dir,'child')
  const git=(...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',...args],{stdio:'pipe'})
  git('init',root)
  git('-C',root,'-c','user.email=test@example.org','-c','user.name=Fixture','commit','--allow-empty','-m','fixture')
  git('-C',root,'worktree','add','--detach',cwd)
  await checkWorkspace(root,cwd,{state:'ready',path:cwd})
  for(const [path,state] of [[root,'ready'],[cwd,'removed']])
    await assert.rejects(checkWorkspace(root,cwd,{path,state}),/worktree/)
  await assert.rejects(checkWorkspace(root,root,{path:root,state:'ready'}),/worktree/)
})
