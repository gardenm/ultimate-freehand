#!/usr/bin/env node
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const task = readFileSync(0,'utf8')
const args = process.argv.slice(2)
assert.deepEqual(args.slice(0,3), ['-p','-','--json'])
assert.equal(process.env.NO_LEAK_FIXTURE, undefined)
const resumed = args[3] === '--resume'
const id = '20261214-123456-abcdef'
if(resumed) assert.equal(args[4],task==='resume'?'other_session':id)
const emit = obj => console.log(JSON.stringify(obj))
if(task.endsWith('hang')) {
  process.on('SIGINT',()=>{})
  setInterval(()=>{},1000)
} else {
  emit({type:'session',schema:task==='schema'?2:1,id,resumed})
  if (task === 'broken') console.log('non-json')
  emit({type:'future_event'})
  emit({type:'tool_start',args:'SENSITIVE'})
  emit({type:'context_edit'})
  emit({type:'model_call'})
  emit({type:'reasoning',delta:'SENSITIVE'})
  if (task === 'missing') process.exit(0)
  const status = task==='limit'?'stopped_max_cost':resumed?'replied':'done'
  const usage = {input_tokens:resumed?200:100,output_tokens:20,cached_tokens:20,cache_write_tokens:10,cost_usd:resumed ? .25 : .2}
  const result = {type:'result',session:task==='mismatch'?'wrong':('/sessions/'+id),status,summary:task,usage,model:'test'}
  emit(result)
  if (task==='duplicate') emit(result)
  if (task==='nonzero') process.exitCode = 1
}
