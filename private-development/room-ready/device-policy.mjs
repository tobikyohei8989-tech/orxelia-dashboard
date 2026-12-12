// Server-side authorization candidate; all actor/member/device data must come from authenticated server records.
export function authorizeDevice({actor,member,device,facilityId,action,entitled,now=Date.now()}){
 if(!actor?.id||!member||member.userId!==actor.id||member.facilityId!==facilityId||member.active!==true)return false;
 if(!device||device.facilityId!==facilityId||device.active!==true||!device.id||!['shared','assigned','byod'].includes(device.mode))return false;
 if(device.mode!=='shared'&&device.assignedUserId!==actor.id)return false;
 if(device.mode==='byod'&&(!member.byodAllowed||!device.consentAt||!Number.isFinite(Date.parse(device.consentAt))||Date.parse(device.consentAt)>now))return false;
 if(!entitled)return false;
 const permissions={manager:['read','record','resolve','manage'],front:['read','record','resolve'],cleaner:['record']};
 return !!permissions[member.role]?.includes(action);
}
export function photoPath({facilityId,roomId,eventId}){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(![facilityId,roomId,eventId].every(x=>typeof x==='string'&&uuid.test(x)))throw Error('invalid identifier');
 return facilityId+'/'+roomId+'/'+eventId+'.jpg';
}
