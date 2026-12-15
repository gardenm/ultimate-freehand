import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {cp,mkdir,readFile,writeFile,realpath,mkdtemp,rm,rename,lstat} from 'node:fs/promises'
import {join,resolve} from 'node:path'

const [project,ultimate,flag,...extra]=process.argv.slice(2)
if(!project || !ultimate || extra.length || (flag && !['--default-worker','--check'].includes(flag))) {
  console.error('Usage: node install.mjs PROJECT ULTIMATE_CLONE [--check | --default-worker]')
  process.exit(2)
}
const source=join(import.meta.dirname,'freehand')
const projectRoot=await realpath(resolve(project))
const clone=await realpath(resolve(ultimate))
const dir=join(projectRoot,'.ultimate')
const ext=join(dir,'extensions','freehand')
const worker=join(dir,'agents','worker.md')
const top=execFileSync('git',['-C',projectRoot,'rev-parse','--show-toplevel'],{encoding:'utf8'}).trim()
if(await realpath(top)!==projectRoot) throw Error('Choose the root of a Git working tree')
execFileSync('git',['-C',projectRoot,'rev-parse','--verify','HEAD'],{stdio:'pipe'})
for (const path of [dir,join(dir,'extensions'),join(dir,'agents'),ext,worker]) {
  const stat=await lstat(path).catch(e=>{if(e.code!=='ENOENT') throw e})
  if(stat?.isSymbolicLink()) throw Error('Refusing symlink '+path)
}
const override=flag==='--default-worker'
if (flag!=='--check' && (existsSync(ext) || (override && existsSync(worker))))
  throw Error('Destination already exists. Review your existing extension or worker first.')
const info=JSON.parse(await readFile(join(clone,'package.json'),'utf8'))
console.log('Checking against Ultimate',info.version,'Pi Durable',info.dependencies?.['@earendil-works/pi-durable'])
execFileSync(process.execPath,[join(clone,'scripts','check-extension.ts'),source],{cwd:clone,stdio:'inherit'})
execFileSync(process.env.ULTIMATE_FREEHAND_BIN || 'freehand',['--version'],{stdio:'inherit'})
if(flag==='--check') process.exit(0)
await mkdir(join(dir,'extensions'),{recursive:true})
if(override) await mkdir(join(dir,'agents'),{recursive:true})
const tmp=await mkdtemp(join(dir,'stage-'))
try {
  const stage=join(tmp,'freehand')
  await cp(source,stage,{recursive:true,errorOnExist:true,force:false})
  await rename(stage,ext)
  console.log('Installed',ext)
  if(override) {
    const definition=await readFile(join(source,'agents','freehand.md'),'utf8')
    await writeFile(worker,definition.replace('name: freehand','name: worker')
      .replace('Opt-in text task','Default implementation task'),{flag:'wx'})
    console.log('Installed worker override',worker)
  }
} finally {
  await rm(tmp,{recursive:true,force:true})
}
