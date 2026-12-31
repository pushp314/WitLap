// Offline provider simulator. No HTTP endpoints, merchant credentials or live transport.
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto'
const check=(v,msg="Invalid transaction")=>{if(!v)throw Error(msg)}
const tag=(key,msg)=>createHmac("sha256",key).update(msg).digest()
function signed(key,msg,sig){
 check(typeof sig==="string"&&/^[0-9a-f]{64}$/i.test(sig)&&timingSafeEqual(tag(key,msg),Buffer.from(sig,"hex")),"Invalid signature")
}
export function mockStore({catalogue,orderSecret,webhookSecret}){
 check(orderSecret?.length>=32&&webhookSecret?.length>=32&&orderSecret!==webhookSecret)
 const books=new Map(structuredClone(catalogue).map(b=>[b.slug,b]))
 const orders=new Map(),requests=new Map(),events=new Map(),payments=new Map(),refunds=new Map()
 const copy=structuredClone
 const owned=(actor,id)=>{let o=orders.get(id);check(o&&o.buyer===actor,"Access denied");return o}
 const save=(o,payment)=>{check(!payments.has(payment)||payments.get(payment)===o.id);check(!o.payment||o.payment===payment);payments.set(payment,o.id);o.payment=payment}
 return {
  order(actor,body){
   check(/^SIM-[A-Z0-9]+$/.test(actor)&&Object.keys(body).sort().join()==="request,slug"&&/^[a-z0-9-]{8,64}$/.test(body.request))
   const b=books.get(body.slug),key=actor+"/"+body.request
   check(b?.fixture===true&&b.sealed===true&&Number.isSafeInteger(b.paise)&&b.paise>0&&b.currency==="INR")
   if(requests.has(key)){const prev=owned(actor,requests.get(key));check(prev.slug===b.slug);return copy(prev)}
   check(![...orders.values()].some(o=>o.buyer===actor&&o.slug===b.slug&&o.state!=="refunded"),"Existing order")
   const id="order_"+randomUUID().replaceAll("-",""),o={id,buyer:actor,amount:b.paise,currency:b.currency,slug:b.slug,state:"pending"}
   requests.set(key,id);orders.set(id,o);return copy(o)
  },
  verify(actor,serverOrder,{razorpay_order_id:id,razorpay_payment_id:payment,razorpay_signature:sig}){
   const o=owned(actor,serverOrder);check(id===o.id&&/^pay_[a-zA-Z0-9]{4,64}$/.test(payment))
   signed(orderSecret,o.id+"|"+payment,sig)
   save(o,payment);return {verified:true,fulfilled:o.state==="captured"}
  },
  webhook(bytes,signature,eventId){
   check(Buffer.isBuffer(bytes)&&bytes.length<=32768&&typeof eventId==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(eventId))
   signed(webhookSecret,bytes,signature)
   if(events.has(eventId)){check(events.get(eventId)===signature,"Event mismatch");return "duplicate"}
   const {event,payload}=JSON.parse(bytes.toString("utf8")),p=payload.payment?.entity,r=payload.refund?.entity
   const capture=event==="payment.captured"
   check(capture||event==="refund.processed")
   const pid=capture?p?.id:r?.payment_id
   const o=orders.get(capture?p?.order_id:payments.get(pid))
   check(o&&/^pay_[a-zA-Z0-9]{4,64}$/.test(pid),"Unmatched order, retry after reconciliation")
   if(capture){
     check(p.status==="captured"&&p.amount===o.amount&&p.currency===o.currency)
     save(o,pid)
     if(o.state==="pending")o.state="captured"
   }else{
     check(/^rfnd_[a-zA-Z0-9]{3,64}$/.test(r.id)&&r.status==="processed"&&r.currency===o.currency&&r.amount===o.amount,"Only full fixture refunds")
     check(!refunds.has(r.id)||refunds.get(r.id)===o.id)
     check(!o.refund||o.refund===r.id)
     refunds.set(r.id,o.id);o.refund=r.id;o.state="refunded"
   }
   events.set(eventId,signature)
   return o.state
  },
  access(actor,id){return owned(actor,id).state==="captured"}
 }
}
