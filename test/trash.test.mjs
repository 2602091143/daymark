import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Store} from '../src/store.mjs'
import {transfer} from '../src/trash.mjs'

for(const disabled of [false,true])test('reversible removal, disabled='+disabled,async t=>{
  const db=new Store(':memory:')
  t.after(()=>db.close())
  const base=await mkdtemp(join(tmpdir(),'daymark-check-'))
  const dir=join(base,'skills','sample')
  const path=join(dir,disabled?'_SKILL.md':'SKILL.md')
  await mkdir(dir,{recursive:true})
  await writeFile(path,'original')
  const row={name:'sample',id:'123',disabled}
  db.set('managed',{sample:row})
  await assert.rejects(transfer(db,base,{...row,id:'wrong'},false))
  await assert.rejects(transfer(db,base,{...row,name:'../sample'},false))
  const deleted=await transfer(db,base,row,false)
  assert.deepEqual(db.get('managed'),{})
  await assert.rejects(readFile(path))
  await transfer(db,base,deleted,true)
  assert.equal(await readFile(path,'utf8'),'original')
  assert.deepEqual(db.get('managed').sample,row)
  await assert.rejects(transfer(db,base,deleted,true))
  const second=await transfer(db,base,row,false)
  await mkdir(dir)
  await assert.rejects(transfer(db,base,second,true),/无法覆盖/)
})
