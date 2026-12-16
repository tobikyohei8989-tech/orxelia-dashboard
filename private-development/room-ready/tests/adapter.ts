// Staging-only, short-lived. Inject generated fixture values in memory at deploy.
import {endpoint} from '../handler.ts'
const run='__RUN__', users=['__A__','__B__'], secret='__SECRET__'
const price={id:'price_'+run,product:'prod_'+run,unit_amount:4980,currency:'jpy',livemode:false,tax_behavior:'inclusive',recurring:{interval:'month',interval_count:1}}
const offer={price_yen:4980,currency:'JPY',interval:'month',terms_version:'qa',stripe_price_id:price.id,stripe_product_id:price.product,
 public_url:'https://phenomenal-basbousa-1200eb.netlify.app/products/room-ready/'}
Deno.serve(async req=>{
 if(req.headers.get('x-rr-run')!==secret||Date.now()>Number('__UNTIL__'))return new Response(null,{status:403})
 const action=req.headers.get('x-rr-action')||''
 const latest=JSON.parse(req.headers.get('x-rr-latest')||'null')
 const api=async(path:string,body?:URLSearchParams,id?:string)=>{
  if(path.startsWith('prices/'))return {...price,active:true,product:{id:price.product,active:true,metadata:{proposal_id:'151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0'}}}
  if(path==='customers'&&id)return {id:'cus_'+body!.get('metadata[facility_id]')!.replaceAll('-',''),livemode:false}
  if(path.startsWith('subscriptions?'))return {data:[],has_more:false}
  if(path==='checkout/sessions'&&id)return {livemode:false,status:'open',url:'https://checkout.stripe.com/#'+id}
  if(path==='billing_portal/sessions')return {url:'https://billing.stripe.com/#simulated'}
  if(path.startsWith('subscriptions/')&&latest?.customer==='cus_'+latest?.metadata?.facility_id.replaceAll('-','')){
   return {...latest,items:{has_more:false,data:[{quantity:1,price:{...price,id:latest.price||price.id}}]}}
  }
  throw Error('unexpected offline request')
 }
 return endpoint(action,{api,users,secret,offer,portal:'bpc_simulated'})(req)
})
