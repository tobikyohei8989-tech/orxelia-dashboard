const base='https://soqsewhbmvenemviirow.supabase.co'
const apikey='sb_publishable_mg8M08ysU1ooad_O3x7MAQ_hCWxfiOp'
const $=id=>document.getElementById(id)
const statuses=['清掃待ち','清掃中','完了・確認待ち','利用中']
const tasks=['ベッド・寝具','浴室','トイレ','床・ごみ','備品','設備・忘れ物']
const now=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16)
let token,facility,rooms=[],records=[],selected,photoURL,timer,busy=false
function el(tag,text){
  const node=document.createElement(tag)
  node.textContent=text
  return node
}
function button(text,action){
  const b=el('button',text)
  b.onclick=()=>run(action)
  return b
}
async function run(action){
  if(busy)return
  busy=true
  $('message').textContent=''
  try{await action()}catch(e){
    $('message').textContent=e.message
    $('message').scrollIntoView()
  }finally{busy=false}
}
async function api(path,method='GET',data,auth=token){
  const headers={apikey,Prefer:'return=representation'}
  if(auth)headers.Authorization='Bearer '+auth
  const binary=data instanceof File
  headers['Content-Type']=binary?data.type:'application/json'
  if(binary)headers['cache-control']='max-age=0'
  const res=await fetch(base+path,{method,headers,body:binary?data:JSON.stringify(data),
    cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!res.ok){
    if(token && [401,403].includes(res.status))clearSession()
    throw Error('操作できません。ログインと権限をご確認ください。HTTP '+res.status)
  }
  if(res.status===204)return
  return res.headers.get('content-type')?.includes('application/json')?res.json():res.blob()
}
function clearSession(){
  clearInterval(timer)
  token=facility=selected=null
  rooms=[]; records=[]
  if(photoURL)URL.revokeObjectURL(photoURL)
  $('photoDialog').close()
  $('app').hidden=true
  $('app').replaceChildren()
  location.reload()
}
$('logout').onclick=async()=>{
  releaseImages()
  const old=token
  token=null
  $('app').hidden=true
  $('photoDialog').close()
  clearInterval(timer)
  try{await api('/auth/v1/logout?scope=local','POST',undefined,old)}
  catch{alert('サーバー側ログアウトを確認できません。管理者へご確認ください。')}
  finally{clearSession()}
}
const offer=null // replaced only by the approved release builder
let paid=false, checking
function manage(action,body,origin){
  return run(async()=>{
    const {url}=await api('/functions/v1/rr-'+action,'POST',body)
    if(new URL(url).origin!==origin)throw Error('遷移先を確認できません。')
    location.assign(url)
  })
}
$('portal').onclick=()=>manage('billing-portal',{},'https://billing.stripe.com')
$('checkout').onclick=()=>{
  if(!offer || !$('agree').checked || (!facility&&!$('facilityName').value.trim())){
    $('message').textContent='施設名と規約への同意を確認してください。'
    return
  }
  manage('checkout',{action:'checkout',name:$('facilityName').value.trim(),termsVersion:offer.terms_version},'https://checkout.stripe.com')
}
$('signup').hidden=$('signupHelp').hidden=!offer
$('signup').onclick=()=>run(async()=>{
  if(!offer||!$('login').reportValidity())return
  await api('/auth/v1/signup','POST',{email:$('email').value.trim(),password:$('password').value},null)
  $('login').reset()
  $('message').textContent='登録手続き後、メールアドレスを確認してログインしてください。'
})
async function check(){
  if(!checking)checking=checkAccess().finally(()=>{checking=null})
  return checking
}
async function checkAccess(){
  const ctx=await api('/rest/v1/rpc/rr_context','POST',{})
  if(!token)return
  if(facility && facility!==ctx.facility_id){clearSession();return}
  facility=ctx.facility_id
  const wasPaid=paid
  paid=ctx.paid===true
  $('billing').hidden=!!facility&&!ctx.manager
  $('newFacility').hidden=!!facility
  $('portal').hidden=!ctx.manager||!ctx.customer_ready
  $('order').hidden=!offer||paid||!(!ctx.status||['canceled','incomplete_expired'].includes(ctx.status))
  $('contractState').textContent=paid?(ctx.cancel?'解約予約済み。利用期限 '+new Date(ctx.ends).toLocaleString('ja-JP'):'契約中'):
    !offer?'契約受付準備中です。':ctx.status==='past_due'?'決済失敗のため利用停止中です。支払方法をご確認ください。':'未契約または利用停止中です。'
  if(!paid){
    $('business').hidden=true
    $('facility').textContent=facility&&!ctx.manager?'利用停止中です。施設管理者にご確認ください。':'契約のお手続き'
    if(wasPaid){
      releaseImages()
      $('photoDialog').close()
      rooms=[]; records=[]; selected=null
      for(const id of ['roomGrid','history','checkList','reportRoom','historyRoom'])$(id).replaceChildren()
      for(const id of ['reportText','reportPhoto','cleanerName','historyQuery'])$(id).value=''
      $('historyRoom').add(new Option('すべての客室','all'))
    }
    return
  }
  if(!wasPaid){
    const rows=await api('/rest/v1/rr_facilities?select=facility_id,name')
    if(rows.length!==1||rows[0].facility_id!==facility){clearSession();return}
    $('facility').textContent=rows[0].name
    await refresh()
    $('business').hidden=false
  }
}
$('login').onsubmit=e=>{
  e.preventDefault()
  run(async()=>{
    const data={email:$('email').value,password:$('password').value}
    $('login').reset()
    token=(await api('/auth/v1/token?grant_type=password','POST',data,null)).access_token
    await check()
    timer=setInterval(()=>check().catch(clearSession),5000)
    $('login').hidden=true
    $('app').hidden=false
    const target=records.find(r=>r.photo && '#photo='+r.id===location.hash)
    if(target)await showPhoto(target)
  })
}
window.addEventListener('pageshow',e=>{if(e.persisted)clearSession()})
document.addEventListener('visibilitychange',()=>{
  if(!token)return
  $('app').hidden=true
  $('photoDialog').close()
  if(!document.hidden)check().then(()=>{$('app').hidden=false}).catch(clearSession)
})
const table=name=>'/rest/v1/rr_'+name+'?facility_id=eq.'+facility
async function refresh(){
  const [list,lost,defects]=await Promise.all(['rooms','lost','defects'].map(t=>api(table(t))))
  if(!paid||!token)return
  rooms=list.sort((a,b)=>a.label.localeCompare(b.label,'ja',{numeric:true}))
  records=[...lost.map(i=>({...i,type:'lost'})),...defects.map(i=>({...i,type:'defect'})),
    ...rooms.flatMap(r=>r.state.events||[])].sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at))
  $('today').textContent=new Date().toLocaleDateString('ja-JP')
  $('defectCount').textContent=defects.filter(i=>!i.resolved).length
  $('occurredAt').value=now()
  const previous=$('reportRoom').value
  $('roomGrid').replaceChildren()
  $('reportRoom').replaceChildren()
  $('historyRoom').options.length=1
  const counts=[0,0,0,0]
  for(const room of rooms){
    const {label,room_id:id,state}=room
    const stage=state.stage||0
    counts[stage]++
    for(const select of ['reportRoom','historyRoom'])$(select).add(new Option(label,id))
    const card=el('article','')
    card.className='room'
    card.dataset.status=statuses[stage]
    card.append(el('strong',label+'号室'),el('p',statuses[stage]),button(
      ['清掃を開始','チェックを見る','利用開始','利用終了'][stage],async()=>{
        selected=id
        if(stage!==1)await transition(room,(stage+1)%4)
        else checklist()
        $('reportRoom').value=id
      }))
    $('roomGrid').append(card)
  }
  if(rooms.some(r=>r.room_id===previous))$('reportRoom').value=previous
  ;['waitCount','cleanCount','readyCount','inUseCount'].forEach((id,i)=>$(id).textContent=counts[i])
  checklist()
  historyList()
}
async function transition(room,stage,cleaner=''){
  const {room_id,revision,state}=room
  const event={room_id,type:stage===1||stage===2?'clean':'usage',
    occurred_at:new Date().toISOString(),detail:statuses[stage]+' '+cleaner}
  const rows=await api(table('rooms')+'&room_id=eq.'+room_id+'&revision=eq.'+revision,'PATCH',
    {revision:revision+1,state:{stage,events:[...(state.events||[]),event]}})
  await refresh()
  if(!rows.length)throw Error('別の担当者が更新しました。最新の状態をご確認ください。')
}
function checklist(){
  const room=rooms.find(r=>r.room_id===selected&&r.state.stage===1)
  $('checkArea').classList.toggle('hide',!room)
  $('selectedHint').hidden=!!room
  if(!room)return
  $('workRoom').textContent=room.label
  $('checkList').replaceChildren()
  const boxes=tasks.map(task=>{
    const label=el('label',task), box=el('input','')
    box.type='checkbox'
    label.prepend(box)
    $('checkList').append(label)
    return box
  })
  const validate=()=>$('finishCleaning').disabled=!boxes.every(b=>b.checked)||!$('cleanerName').value.trim()
  $('checkList').onchange=$('cleanerName').oninput=validate
  validate()
  $('finishCleaning').onclick=()=>run(()=>transition(room,2,$('cleanerName').value.trim()))
}
$('refresh').onclick=()=>run(refresh)
$('addRoom').onclick=()=>run(async()=>{
  const label=prompt('客室番号')?.trim()
  if(!label||label.length>40)return
  await api('/rest/v1/rr_rooms','POST',{facility_id:facility,label})
  await refresh()
})
async function report(kind){
  const detail=$('reportText').value.trim(), room_id=$('reportRoom').value
  let file=$('reportPhoto').files[0]
  if(file && file.type.startsWith('image/')){
    const img=new Image()
    img.src=URL.createObjectURL(file)
    try{
      await img.decode()
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,1920/Math.max(img.naturalWidth,img.naturalHeight))
      canvas.width=Math.round(img.naturalWidth*scale)
      canvas.height=Math.round(img.naturalHeight*scale)
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
      const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.86))
      if(jpg)file=new File([jpg],'photo.jpg',{type:'image/jpeg'})
    }finally{URL.revokeObjectURL(img.src)}
  }
  const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file?.type]
  if(!detail||!room_id||!ext||file.size>10485760)throw Error('客室・内容・10MB以内のJPEG/PNG/WebP写真を確認してください。')
  const occurred_at=new Date($('occurredAt').value).toISOString()
  const photo=[facility,room_id,$('occurredAt').value.slice(0,10),crypto.randomUUID()+'.'+ext].join('/')
  const storage='/storage/v1/object/room-ready-photos'
  await api(storage+'/'+photo,'POST',file)
  try{
    await api('/rest/v1/rr_'+kind,'POST',{facility_id:facility,room_id,detail,photo,occurred_at})
  }catch(e){
    await api(storage,'DELETE',{prefixes:[photo]})
    throw e
  }
  $('reportText').value=$('reportPhoto').value=''
  $('timelineDetails').open=true
  $('reportStatus').textContent='写真と内容を記録しました。'
  await refresh()
}
$('saveReport').onclick=()=>run(()=>report('lost'))
$('saveDefect').onclick=()=>run(()=>report('defects'))
const previews=new Map()
function releaseImages(){
  for(const u of previews.values())URL.revokeObjectURL(u)
  previews.clear()
  if(photoURL)URL.revokeObjectURL(photoURL)
  $('photoImage').removeAttribute('src')
}
window.addEventListener('pagehide',()=>{
  releaseImages()
  $('app').hidden=true
  $('photoDialog').close()
})
async function previewImage(item,img){
  if(!previews.has(item.photo)){
    const blob=await loadImage(item)
    if(!token||!paid||!img.isConnected)return
    previews.set(item.photo,URL.createObjectURL(blob))
  }
  img.src=previews.get(item.photo)
}
async function loadImage(item){
  const {url}=await api('/functions/v1/rr-photo?path='+encodeURIComponent(item.photo),'POST')
  return api(url)
}
async function showPhoto(item){
  const blob=await loadImage(item)
  if(!token||!paid)return
  $('copyPhoto').textContent='確認用リンクをコピー'
  $('copyPhoto').onclick=async()=>{
    await navigator.clipboard.writeText(new URL('/products/room-ready/app/#photo='+encodeURIComponent(item.id),location.origin).href)
    $('copyPhoto').textContent='コピーしました'
  }
  if(photoURL)URL.revokeObjectURL(photoURL)
  photoURL=URL.createObjectURL(blob)
  $('photoImage').src=photoURL
  $('photoTitle').textContent=item.detail
  $('photoDialog').showModal()
}
function historyList(){
  $('history').replaceChildren()
  const query=$('historyQuery').value.trim().toLowerCase()
  for(const item of records){
    const room=rooms.find(r=>r.room_id===item.room_id)
    if(!room||!['all',room.room_id].includes($('historyRoom').value)||!['all',item.type].includes($('historyType').value))continue
    const label=room.label+'号室 '+({lost:'忘れ物',defect:'設備不良'}[item.type]||'')+' '+item.detail
    if(!(label+' '+item.occurred_at).toLowerCase().includes(query))continue
    const row=el('article','')
    row.className='incident'
    row.append(el('strong',label),el('p',new Date(item.occurred_at).toLocaleString('ja-JP')))
    if(item.photo){
      const open=button('写真を開く',()=>showPhoto(item))
      const img=document.createElement('img')
      img.alt='登録写真'
      img.style='width:88px;height:72px;object-fit:cover;vertical-align:middle;margin-right:8px'
      open.prepend(img)
      row.append(open)
      previewImage(item,img).catch(()=>{img.alt='再読込してください'})
    }
    if(item.type==='defect')row.append(item.resolved?'対応済み':button('対応済みにする',async()=>{
      await api(table('defects')+'&id=eq.'+item.id,'PATCH',{resolved:true})
      await refresh()
    }))
    $('history').append(row)
  }
}
for(const id of ['historyQuery','historyRoom','historyType'])$(id).oninput=()=>{
  $('timelineDetails').open=true
  historyList()
}
