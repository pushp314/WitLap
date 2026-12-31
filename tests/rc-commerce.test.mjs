import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHmac} from 'node:crypto'
import {mockStore} from '../tools/rc-commerce.mjs'
const mac=(key,msg)=>createHmac("sha256",key).update(msg).digest("hex")
function fixture(){
 const orderSecret=randomBytes(32),webhookSecret=randomBytes(32)
 const item={slug:"sim-01",paise:4500,currency:"INR",sealed:true,fixture:true}
 const s=mockStore({catalogue:[item,{...item,slug:"sim-02",sealed:false}],orderSecret,webhookSecret})
 const a="SIM-A",b="SIM-B",input={slug:item.slug,request:"request-0001"}
 const o=s.order(a,input),pid="pay_TEST01",sig=mac(orderSecret,o.id+"|"+pid)
 const confirm={razorpay_order_id:o.id,razorpay_payment_id:pid,razorpay_signature:sig}
 const cap={event:"payment.captured",payload:{payment:{entity:{order_id:o.id,id:pid,amount:item.paise,currency:"INR",status:"captured"}}}}
 const refund={event:"refund.processed",payload:{refund:{entity:{payment_id:pid,id:"rfnd_abc",amount:item.paise,status:"processed",currency:"INR"}}}}
 const deliver=(event,id)=>{const msg=Buffer.from(JSON.stringify(event));return s.webhook(msg,mac(webhookSecret,msg),id)}
 return {s,a,b,input,o,cap,refund,confirm,deliver,webhookSecret}
}
test("orders use sealed catalogue amounts and actor-bound retry keys",()=>{
 const {s,a,b,input,o}=fixture()
 assert.deepEqual(s.order(a,input),o)
 for(const v of [{amount:1},{buyer:b},{currency:"USD"},{slug:"sim-02"},{request:"request-0002"}])assert.throws(()=>s.order(a,{...input,...v}))
 assert.throws(()=>s.access(b,o.id));assert.notEqual(s.order(b,input).id,o.id)
})
test("hosted checkout proof alone never grants the title",()=>{
 const {s,a,b,o,confirm}=fixture()
 assert.throws(()=>s.verify(b,o.id,confirm))
 for(const v of [{razorpay_payment_id:"pay_wrong"},{razorpay_order_id:"order_forged"},{razorpay_signature:"bad"},{razorpay_signature:"a".repeat(64)}])assert.throws(()=>s.verify(a,o.id,{...confirm,...v}))
 assert.deepEqual(s.verify(a,o.id,confirm),{verified:true,fulfilled:false})
 assert.equal(s.access(a,o.id),false)
})
test("raw webhook, amount, currency, payload collision, duplicate delivery and full refund",()=>{
 const {s,a,o,cap,refund,deliver,webhookSecret}=fixture()
 const msg=Buffer.from(JSON.stringify(cap))
 assert.throws(()=>s.webhook(Buffer.concat([msg,Buffer.from(" ")]),mac(webhookSecret,msg),"1"))
 for(const bad of [{amount:1},{currency:"USD"},{status:"authorized"}]){const c=structuredClone(cap);Object.assign(c.payload.payment.entity,bad);assert.throws(()=>deliver(c,"1"))}
 assert.equal(deliver(cap,"1"),"captured");assert.equal(deliver(cap,"1"),"duplicate")
 assert.throws(()=>deliver(refund,"1"));assert.equal(s.access(a,o.id),true)
 assert.equal(deliver(refund,"2"),"refunded");assert.equal(deliver(cap,"3"),"refunded");assert.equal(s.access(a,o.id),false)
})
test("out-of-order unknown refunds stay unresolved, later capture cannot resurrect refunded order",()=>{
 const {s,a,o,cap,refund,deliver,confirm}=fixture()
 assert.throws(()=>deliver(refund,"1"));s.verify(a,o.id,confirm)
 assert.equal(deliver(refund,"1"),"refunded");assert.equal(deliver(cap,"2"),"refunded")
})
