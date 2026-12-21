import {test} from 'node:test'
import assert from 'node:assert/strict'
import {adjusted,summarize} from './industrialLimits'
const row={product:'p',op:'1',day:'2026-01-01',kg:10}
test('conciliacao exige produto, OP e data sem multiplicar perdas',()=>{
 const s=summarize([row,row],[row,{...row,op:'2'},{...row,day:'2026-01-02'},{...row,product:'q'}])
 assert.deepEqual(s.products.get('p'),{good:20,lost:10,pending:20})
 assert.equal(s.unmatched,3)
})
test('nao atribui turno ausente nem contabiliza pesos invalidos',()=>{
 const s=summarize([row,{...row,shift:'T1',badge:'a'},{...row,kg:null},{...row,kg:-1}],[])
 assert.equal(s.invalid,2)
 assert.equal(s.sum('shift',null),10)
 assert.equal(s.sum('badge','a'),10)
 assert.equal(s.total,20)
})
test('simulacao limita abono ao tempo ocioso',()=>{
 assert.equal(adjusted(60,100,70,20),75)
 assert.equal(adjusted(60,100,70,31),null)
 assert.equal(adjusted(60,100,0,100),null)
 assert.equal(adjusted(NaN,100,70,0),null)
})
