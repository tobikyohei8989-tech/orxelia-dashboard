self.addEventListener("message",event=>{if(event.data?.type==="ORXELIA_LOCAL_NOTIFICATION_TEST"){event.waitUntil(self.registration.showNotification("ORXELIA 通知表示テスト",{body:"この通知が表示されればiPhoneの受信表示機能は動作しています。",tag:"orxelia-local-test-"+Date.now(),data:{url:"./"}}));}});
function isRejectedPush(payload) {
  return [payload, payload.data, payload.proposal, payload.data?.proposal]
    .some(item => item?.status === "rejected" || item?.decision === "rejected");
}

self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch {}
  if (isRejectedPush(payload)) return;

  const title = String(payload.title || "ORXELIA 重要更新").slice(0, 120);
  const body = String(payload.body || "重要な更新があります").slice(0, 220);
  event.waitUntil(self.registration.showNotification(title, {
    body, icon: "./icon-192.png", badge: "./icon-192.png",
    tag: String(payload.event_key || "orxelia-important"),
    data: {url: "./#notifications"}
  }));
});
self.addEventListener("notificationclick",event=>{event.notification.close();event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(async windows=>{const url=new URL(event.notification.data?.url||"./",self.registration.scope).href;for(const client of windows){if(client.url.startsWith(self.registration.scope)){await client.focus();client.navigate(url);return}}return clients.openWindow(url)}));});