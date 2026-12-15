// Runs the clone's Pi scheduler without inference. The worker executable is a local fixture.
import {registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

if (!process.argv[2]) throw Error('Pass the path to your Ultimate clone')
const extensionRoot=pathToFileURL(join(import.meta.dirname,'../freehand')+'/').href
const testURL=import.meta.url
const parentURL=pathToFileURL(resolve(process.argv[2],'package.json')).href
registerHooks({resolve(id,ctx,next){
  const localImport=ctx.parentURL===testURL || ctx.parentURL?.startsWith(extensionRoot)
  return next(id,localImport && id.startsWith('@earendil-works/')?{...ctx,parentURL}:ctx)
}})
const {BACKGROUND_CONTEXT:ctx}=await import('@earendil-works/chord/context')
const {createModels}=await import('@earendil-works/pi-ai')
const {defineDoc,Harness,MemoryStorage,createRegistry,AssistantEntry}=await import('@earendil-works/pi-durable')
const {default:extension,Session}=await import('../freehand/server.ts')
const models=createModels()
const registry=createRegistry()
const document=kind=>defineDoc({kind,scope:'conversation',version:1,history:'latest',
  fork:'initial',initial:()=>({}),checkpointWhen:()=>true})
const profile=document('ultimate.agent-profile'), spaces=document('ultimate.workspaces')
const rootDir=await mkdtemp(join(tmpdir(),'freehand-pi-'))
const projectRoot=join(rootDir,'main'),cwd=join(rootDir,'tree')
process.env.ULTIMATE_FREEHAND_BIN=join(import.meta.dirname,'cli.mjs')
let harness
try {
  const git=(...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',...args],{stdio:'pipe'})
  git('init',projectRoot)
  git('-C',projectRoot,'-c','user.email=test@example.org','-c','user.name=Fixture','commit','--allow-empty','-m','fixture')
  git('-C',projectRoot,'worktree','add','--detach',cwd)
  const ext=extension({
    modelRuntime:{registerNativeProvider:p=>models.setProvider(p)},
    projectRoot,resource:(_,create)=>create(),onClose(){},
    doc:k=>k==='ultimate.agent-profile'?profile:k==='ultimate.workspaces'?spaces:undefined,
  })
  registry.install(ext)
  harness=await Harness.open(new MemoryStorage(),{models,registry},ctx)
  const root=await harness.root(ctx)
  const agent={model:{provider:'freehand-local',modelId:'worker'},tools:ext.tools,modelTools:ext.tools,cwd}
  const child=await harness.createConversation({ownership:{kind:'ownerless'},agent},ctx)
  await root.commit(async tx=>{
    (await tx.doc(profile,child.id)).definition='freehand'
    ;(await tx.doc(spaces,root.id)).items={[child.id]:{state:'ready',path:cwd}}
  },ctx)
  for (const content of ['first','second']) {
    const input=await child.submit({type:'input',content},ctx)
    const done=await input.wait(ctx)
    assert.equal(done.status,'done',JSON.stringify(done))
    const answer=await child.commit(tx=>tx.entry(AssistantEntry,done.answer),ctx)
    assert.ok(answer.model[0].content[0].text.endsWith(content),JSON.stringify(answer))
    const doc=await harness.snapshot(Session,child.id,ctx)
    assert.equal(doc.pending,undefined)
    assert.equal(doc.meter.input_tokens,content==='first'?100:200)
  }
  console.log('Pi Durable completed two turns in a temporary Git worktree with the fixture CLI.')
} finally {
  await harness?.close(ctx)
  await rm(rootDir,{recursive:true,force:true})
}
