"use strict";
const base = "https://yzlxcfncdtojajlhihap.supabase.co";
const key = "sb_publishable_T9287hFW7tudpePLIu9c_w_9xsxTujp";
const bucket = "/storage/v1/object/";
const sessionKey = "orxelia-photo-nuke-navi-live";
const $ = id => document.getElementById(id);
let token = sessionStorage.getItem(sessionKey);
let stream, activeItem, imageUrl;
let busy = false;
function message(value) { $("message").textContent = value; }
async function api(path, method = "GET", body, contentType = "application/json") {
  const headers = { apikey: key, "Content-Type": contentType };
  if (token) headers.Authorization = "Bearer " + token;
  if (path.startsWith(bucket) && method === "POST") headers["Cache-Control"] = "max-age=0, no-store";
  if (path.startsWith(bucket) && ["GET","HEAD"].includes(method)) path += "?qa=" + crypto.randomUUID();
  const response = await fetch(base + path, { method, headers, body, cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.message || payload.error_description || payload.error || ("HTTP " + response.status));
    error.status = response.status;
    error.state = payload.state;
    throw error;
  }
  return response;
}
const objectPath = row => row.site_id + "/" + row.id + ".jpg";
function closePhoto() {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = null;
  $("image").removeAttribute("src");
  $("view").hidden = true;
}
function stopCamera() {
  stream?.getTracks().forEach(track => track.stop());
  stream = activeItem = null;
  $("video").srcObject = null;
  $("camera").hidden = true;
}
function signOut() {
  stopCamera();
  closePhoto();
  token = null;
  sessionStorage.removeItem(sessionKey);
  $("workspace").hidden = true;
  $("cancel-confirmation").hidden = true;
  $("billing-message").textContent = "";
  $("login").hidden = false;
  $("sites").replaceChildren();
  $("items").replaceChildren();
  $("progress").textContent = "";
}
async function run(task) {
  if (busy) return;
  busy = true;
  document.body.setAttribute("aria-busy", "true");
  const billingControls = ["subscribe", "sync", "cancel-plan", "confirm-cancel"].map($).filter(Boolean);
  billingControls.forEach(button => { button.disabled = true; });
  message("");
  try { await task(); }
  catch (error) {
    if (error.status === 401) signOut();
    message(error.message);
  } finally {
    busy = false;
    document.body.removeAttribute("aria-busy");
    billingControls.forEach(button => { button.disabled = false; });
  }
}
async function refresh(complete = false) {
  const site = $("sites").value;
  if (!site) return;
  const [stateResponse, itemsResponse] = await Promise.all([
    api("/rest/v1/rpc/photoqa5_status", "POST", JSON.stringify({ p_site: site, p_complete: complete })),
    api("/rest/v1/photoqa5_items?select=id,site_id,title&site_id=eq." + encodeURIComponent(site) + "&order=title"),
  ]);
  const state = await stateResponse.json();
  const items = await itemsResponse.json();
  $("progress").textContent = state.complete ? "確認完了" :
    "必要な写真 " + state.uploaded + " / " + state.required + " 枚";
  $("finish").disabled = state.complete;
  const results = await Promise.all(items.map(async row => {
    const path = objectPath(row);
    const response = await api(bucket + "authenticated/photoqa5-private/" + path, "HEAD").catch(error => {
      if ([400,403,404].includes(error.status)) return null;
      throw error;
    });
    return { row, path, saved: Boolean(response) };
  }));
  $("items").replaceChildren();
  for (const {row,path,saved} of results) {
    const card = document.createElement("article");
    card.className = "card";
    const title = document.createElement("h2");
    title.textContent = row.title;
    const status = document.createElement("p");
    status.textContent = saved ? "撮影済み" : "未撮影";
    card.append(title,status);
    const button = (label, task, secondary = false) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      if (secondary) btn.className = "secondary";
      btn.onclick = () => run(task);
      card.append(btn);
    };
    if (saved) {
      button("写真を開く", () => viewPhoto(path));
      button("削除", async () => {
        if (!confirm("この写真を削除しますか？")) return;
        await api(bucket + "photoqa5-private", "DELETE", JSON.stringify({ prefixes: [path] }));
        closePhoto();
        await refresh();
        try {
          await api(bucket + "authenticated/photoqa5-private/" + path);
          message("写真が残っています。");
        } catch (error) {
          if (![400,403,404].includes(error.status)) throw error;
          message("削除済み。写真は再取得できません。");
        }
      }, true);
    } else {
      button("カメラで撮影", async () => {
        stopCamera();
        closePhoto();
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
          activeItem = row;
          $("cameraTitle").textContent = row.title;
          $("video").srcObject = stream;
          $("camera").hidden = false;
          await $("video").play();
          $("camera").scrollIntoView({block:"start"});
        } catch {
          stopCamera();
          message("カメラ映像を取得できません。写真は未撮影のままです。");
        }
      });
    }
    $("items").append(card);
  }
}
async function viewPhoto(path) {
  closePhoto();
  try {
    const response = await api(bucket + "authenticated/photoqa5-private/" + path);
    imageUrl = URL.createObjectURL(await response.blob());
    $("image").src = imageUrl;
    $("view").hidden = false;
  } catch (error) {
    if (![400,403,404].includes(error.status)) throw error;
    message("この写真は閲覧できません。削除済みか、閲覧権限がありません。");
  }
}
async function enter() {
  const sites = await (await api("/rest/v1/photoqa5_sites?select=id,name&order=name")).json();
  $("sites").replaceChildren(...sites.map(site => new Option(site.name,site.id)));
  $("workspace").hidden = false;
  $("login").hidden = true;
  if (sites.length) await refresh();
  else message("担当現場がありません。");
  const path = new URL(location.href).searchParams.get("photo");
  if (path && /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.jpg$/.test(path)) await viewPhoto(path);
}
const signupMode = new URL(location.href).searchParams.get("mode") === "signup" && !checkoutReturn();
if (signupMode) {
  $("heading").textContent = "新規申込";
  $("guide").hidden = false;
  $("hint").textContent = "確認メールを受け取れるアドレスを入力し、今後のログインに使うパスワードを設定してください。";
  $("password-label").textContent = "新しいパスワードを設定";
  $("login").elements.password.autocomplete = "new-password";
  $("continue").textContent = "確認メールを送る";
  $("switch-mode").href = "./";
  $("switch-mode").textContent = "登録済みの方はログイン";
}
$("login").addEventListener("submit", event => {
  event.preventDefault();
  run(async () => {
    const input = Object.fromEntries(new FormData(event.currentTarget));
    if (signupMode) {
      await api("/auth/v1/signup", "POST", JSON.stringify(input));
      $("login").reset();
      $("heading").textContent = "確認メールをご確認ください";
      $("guide").hidden = true;
      $("hint").textContent = "メール内のリンクを開いたら、この画面に戻り、設定したパスワードでログインしてください。ログイン後に提供条件を確認し、お支払いに進みます。";
      $("login").querySelectorAll("label,button").forEach(el => el.hidden = true);
      $("switch-mode").textContent = "メール確認後、ログインへ →";
      return;
    }
    const auth = await (await api("/auth/v1/token?grant_type=password", "POST", JSON.stringify(input))).json();
    token = auth.access_token;
    sessionStorage.setItem(sessionKey,token);
    $("login").reset();
    await enter();
    if (checkoutReturn()) await waitForProvisioning();
  });
});
$("sites").onchange = () => run(async () => { stopCamera(); closePhoto(); await refresh(); });
$("finish").onclick = () => run(() => refresh(true));
$("logout").onclick = () => run(async () => {
  try { await api("/auth/v1/logout?scope=local", "POST"); } finally { signOut(); }
});
$("cancel").onclick = stopCamera;
$("close").onclick = closePhoto;
$("shutter").onclick = () => run(async () => {
  const video = $("video");
  if (!activeItem || !stream?.getVideoTracks().some(track => track.readyState === "live" && !track.muted) ||
      video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    message("有効なカメラ映像がありません。写真は未撮影のままです。");
    return;
  }
  const path = objectPath(activeItem);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);
  const jpeg = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",0.82));
  if (!jpeg?.size) throw new Error("写真を作成できませんでした。");
  await api(bucket + "photoqa5-private/" + path,"POST",jpeg,"image/jpeg");
  stopCamera();
  await refresh();
  message("写真を保存しました。");
});
window.addEventListener("pagehide",() => { stopCamera(); closePhoto(); });


const billingEndpoint = "/functions/v1/photo-nuke-navi-billing?product=photo-check-v5";
const billingMessage = text => { $("billing-message").textContent = text; };



async function billing(action) {
  const response = await api(billingEndpoint, "POST", JSON.stringify({
    action,
    termsVersion: "photo-nuke-v1",
  }));
  return response.json();
}

$("subscribe").onclick = () => run(async () => {
  if (!$("terms").checked) {
    billingMessage("提供条件と解約条件を確認してください。");
    return;
  }
  const session = await billing("checkout");
  const checkout = new URL(session.url);
  if (checkout.origin !== "https://checkout.stripe.com" || !checkout.pathname.includes("cs_live_")) {
    throw new Error("決済ページを確認できません。");
  }
  location.assign(checkout.href);
});

function checkoutReturn() {
  return new URL(location.href).searchParams.get("checkout") === "success";
}

async function waitForProvisioning(requireStarter = true) {
  const deadline = Date.now() + 90000;
  do {
    billingMessage("決済と現場の準備を確認しています。");
    try {
      const contract = await billing("sync");
      if (contract.state === "active" || contract.state === "cancels_at_period_end") {
        const sites = await (await api("/rest/v1/photoqa5_sites?select=id,name&name=eq." + encodeURIComponent("サンプル現場"))).json();
        if (!requireStarter || sites.length) {
          await enter();
          if (checkoutReturn()) {
            const appUrl = new URL(location.href);
            appUrl.searchParams.delete("checkout");
            history.replaceState(null, "", appUrl);
          }
          billingMessage("契約を確認しました。写真チェックを利用できます。");
          return;
        }
      } else if (contract.state !== "pending") {
        billingMessage("有効な契約を確認できませんでした。");
        return;
      }
    } catch (error) {
      const transient = error.state === "pending" || error.status === 429 ||
        error.status >= 500 || ["TimeoutError", "TypeError"].includes(error.name);
      if (!transient) throw error;
    }
    if (Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 3000));
  } while (Date.now() < deadline);
  billingMessage("準備に時間がかかっています。「契約状態を確認」からもう一度お試しください。");
}

$("sync").onclick = () => run(() => waitForProvisioning(checkoutReturn()));

if (token) {
  run(async () => {
    await enter();
    if (checkoutReturn()) await waitForProvisioning();
  });
}

$("cancel-plan").onclick = () => {
  $("cancel-confirmation").hidden = false;
  $("confirm-cancel").focus();
};

$("dismiss-cancel").onclick = () => {
  $("cancel-confirmation").hidden = true;
  $("cancel-plan").focus();
};

$("confirm-cancel").onclick = () => run(async () => {
  const result = await billing("cancel");
  if (result.cancelAtPeriodEnd !== true) {
    billingMessage("契約状態をご確認ください。");
    return;
  }
  $("cancel-confirmation").hidden = true;
  billingMessage("次回更新停止済み。支払済み期間の末日まで利用できます。");
});

