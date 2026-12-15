import { getStore } from "@netlify/blobs";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

const PRICE = "0.99";
const SKU = "londonkoi-facetime-single-v1";
const FILE = "facetime.mp3";
const CHUNK = 3 * 1024 * 1024;
const MAX_UPLOAD = 12 * 1024 * 1024;
const DAY = 86400;
const env = name => Netlify.env.get(name);
const json = (status, data) => new Response(JSON.stringify(data), {status, headers: {
  "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"
}});
function equal(a,b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x,y);
}
function settings(url) {
  const mode = env("PAYPAL_MODE");
  const key = env("MUSIC_DOWNLOAD_SECRET");
  const host = url.hostname;
  const production = host === "londonkoi.org" || host === "www.londonkoi.org";
  const preview = /^(?:[a-z0-9-]+--)?astonishing-churros-3eeae5\.netlify\.app$/.test(host);
  if (!["sandbox","live"].includes(mode) || url.protocol !== "https:" ||
      (mode === "live" ? !production : !preview) || !key || key.length < 32 ||
      !env("PAYPAL_CLIENT_ID") || !env("PAYPAL_CLIENT_SECRET")) return null;
  return { mode, key, origin:url.origin, base: mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com",
    store: getStore({name: "london-koi-music-"+mode, consistency:"strong"}) };
}
function sign(s, kind, order, expires) {
  const data = kind+"."+s.mode+"."+order+"."+expires;
  return expires+"."+createHmac("sha256",s.key).update(data).digest("base64url");
}
function valid(s, kind, order, token) {
  if (typeof token !== "string" || !/^\d{10}\.[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const expires = Number(token.split(".")[0]);
  return expires > Math.floor(Date.now()/1000) && equal(token,sign(s,kind,order,expires));
}
const issue = (s,kind,order,ttl) => sign(s,kind,order,Math.floor(Date.now()/1000)+ttl);
const orderOK = order => typeof order === "string" && /^[A-Z0-9]{10,40}$/.test(order);

async function paypal(s,path,params={}) {
  const credentials = Buffer.from(env("PAYPAL_CLIENT_ID")+":"+env("PAYPAL_CLIENT_SECRET")).toString("base64");
  const auth = await fetch(s.base+"/v1/oauth2/token",{method:"POST",headers:{
    Authorization:"Basic "+credentials,"Content-Type":"application/x-www-form-urlencoded"
  },body:"grant_type=client_credentials"});
  if(!auth.ok) throw new Error("paypal-auth");
  const {access_token} = await auth.json();
  const response = await fetch(s.base+path,{...params,headers:{
    Authorization:"Bearer "+access_token,"Content-Type":"application/json", ...params.headers
  }});
  return {ok:response.ok,data:await response.json()};
}
function matches(order) {
  const p = order.purchase_units;
  return order.intent === "CAPTURE" && Array.isArray(p) && p.length===1 &&
    p[0].custom_id===SKU && p[0].amount?.currency_code==="USD" && p[0].amount?.value===PRICE;
}
function paid(order) {
  const p=order.purchase_units?.[0], c=p?.payments?.captures;
  return matches(order) && order.status==="COMPLETED" && c?.length===1 &&
    c[0].status==="COMPLETED" && c[0].amount?.currency_code==="USD" &&
    c[0].amount?.value===PRICE && c[0].final_capture===true;
}
async function emailReceipt(s,order,downloadUrl) {
  const apiKey = env("MUSIC_EMAIL_API_KEY"), from = env("MUSIC_EMAIL_FROM");
  const to = order.payer?.email_address || order.payment_source?.paypal?.email_address;
  if(!apiKey || !from || !to || s.mode!=="live") return false;
  try {
    const response = await fetch("https://api.resend.com/emails",{method:"POST",headers:{
      Authorization:"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":"music/"+order.id
    },body:JSON.stringify({from,to:[to],subject:"Your London Koi FaceTime download",
      text:"Thank you for purchasing FaceTime from London Koi for $0.99 USD. Download your MP3 (link expires in 48 hours): "+downloadUrl+"\nPayPal order: "+order.id})});
    return response.ok;
  } catch { return false; }
}

export default async function handler(request) {
  try {
    const url = new URL(request.url), s=settings(url);
    if (!s) return json(503,{error:"Music checkout is not available yet."});
    const action=url.searchParams.get("action");
    if(request.method==="GET" && action==="availability") {
      const file=await s.store.getMetadata(FILE);
      return json(200,{available:!!file,mode:s.mode});
    }
    if(request.method==="GET" && action==="download") {
      const order=url.searchParams.get("order"), ticket=url.searchParams.get("ticket");
      if(!orderOK(order)||!valid(s,"download",order,ticket)) return json(403,{error:"Invalid or expired download link."});
      const details=await paypal(s,"/v2/checkout/orders/"+order);
      if(!details.ok || !paid(details.data)) return json(403,{error:"Payment could not be verified."});
      const stream=await s.store.get(FILE,{type:"stream"});
      if(!stream) return json(503,{error:"File temporarily unavailable. Keep your receipt and contact London Koi."});
      return new Response(stream,{headers:{"Content-Type":"audio/mpeg","Content-Disposition":'attachment; filename="London-Koi-FaceTime.mp3"',
        "Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}});
    }
    if(request.method!=="POST") return json(405,{error:"Method not allowed"});
    if(request.headers.get("origin")!==s.origin) return json(403,{error:"Invalid origin"});
    if(action==="upload" || action==="finish-upload") {
      const admin=env("MUSIC_UPLOAD_SECRET");
      if(!admin || admin.length<32 || !equal(request.headers.get("authorization")||"","Bearer "+admin)) return json(403,{error:"Unauthorized"});
      const id=url.searchParams.get("id"), total=Number(url.searchParams.get("total"));
      if(!/^[a-f0-9-]{36}$/.test(id||"")||!Number.isInteger(total)||total<1||total>4) return json(400,{error:"Invalid upload session."});
      if(await s.store.getMetadata(FILE)) return json(409,{error:"A music file is already stored."});
      const chunkKey = i => "upload-"+id+"-"+i;
      if(action==="upload") {
        const i=Number(url.searchParams.get("index")), len=Number(request.headers.get("content-length"));
        if(!Number.isInteger(i)||i<0||i>=total||len>CHUNK) return json(400,{error:"Invalid upload chunk."});
        const data=await request.arrayBuffer(), bytes=new Uint8Array(data);
        if(!data.byteLength||data.byteLength>CHUNK||(i<total-1&&data.byteLength!==CHUNK)) return json(400,{error:"Invalid chunk size."});
        if(i===0&&!(bytes[0]===73&&bytes[1]===68&&bytes[2]===51||bytes[0]===255&&(bytes[1]&224)===224))return json(400,{error:"Choose a valid MP3."});
        await s.store.set(chunkKey(i),data);
        return json(200,{success:true});
      }
      const chunks=[];let size=0;
      for(let i=0;i<total;i++){
        const chunk=await s.store.get(chunkKey(i),{type:"arrayBuffer"});
        if(!chunk) return json(409,{error:"An upload chunk is missing."});
        chunks.push(chunk); size+=chunk.byteLength;
      }
      if(size<128||size>MAX_UPLOAD)return json(400,{error:"Invalid MP3 size."});
      const file=new Uint8Array(size); let offset=0;
      for(const chunk of chunks){file.set(new Uint8Array(chunk),offset);offset+=chunk.byteLength;}
      const saved=await s.store.set(FILE,file.buffer,{onlyIfNew:true,metadata:{contentType:"audio/mpeg",size}});
      if(!saved.modified)return json(409,{error:"A music file is already stored."});
      for(let i=0;i<total;i++){try{await s.store.delete(chunkKey(i));}catch{}}
      return json(200,{success:true,mode:s.mode});
    }
    if(action==="create") {
      if(!await s.store.getMetadata(FILE)) return json(503,{error:"The music file is not available for purchase yet."});
      const result=await paypal(s,"/v2/checkout/orders",{method:"POST",headers:{"PayPal-Request-ID":randomUUID()},body:JSON.stringify({
        intent:"CAPTURE",purchase_units:[{custom_id:SKU,description:"London Koi - FaceTime (MP3)",
          amount:{currency_code:"USD",value:PRICE,breakdown:{item_total:{currency_code:"USD",value:PRICE}}},
          items:[{name:"London Koi - FaceTime",quantity:"1",category:"DIGITAL_GOODS",unit_amount:{currency_code:"USD",value:PRICE}}]}],
        payment_source:{paypal:{experience_context:{user_action:"PAY_NOW",shipping_preference:"NO_SHIPPING",
          return_url:s.origin+"/music-download.html",cancel_url:s.origin+"/#music"}}}
      })});
      if(!result.ok || !orderOK(result.data.id)) return json(502,{error:"Unable to create PayPal order."});
      const link=result.data.links?.find(l=>l.rel==="payer-action" || l.rel==="approve");
      if(!link?.href) return json(502,{error:"PayPal approval unavailable."});
      const approve=new URL(link.href);
      if(approve.protocol!=="https:" || approve.hostname!==(s.mode==="live"?"www.paypal.com":"www.sandbox.paypal.com")) return json(502,{error:"Invalid PayPal approval link."});
      return json(200,{order:result.data.id,approvalUrl:link.href,state:issue(s,"checkout",result.data.id,DAY)});
    }
    if(action==="capture") {
      const {order,state}=await request.json();
      if(!orderOK(order)||!valid(s,"checkout",order,state)) return json(403,{error:"Invalid checkout session. Do not pay again; contact London Koi with your PayPal receipt."});
      let details=await paypal(s,"/v2/checkout/orders/"+order);
      if(!details.ok || !matches(details.data)) return json(403,{error:"Order could not be verified."});
      if(!paid(details.data)) {
        if(details.data.status!=="APPROVED") return json(409,{error:"Payment is not completed. Please try checking again."});
        if(!await s.store.getMetadata(FILE)) return json(503,{error:"Music temporarily unavailable. Payment has not been captured by this request."});
        await paypal(s,"/v2/checkout/orders/"+order+"/capture",{method:"POST",headers:{"PayPal-Request-ID":"capture-"+order},body:"{}"});
        details=await paypal(s,"/v2/checkout/orders/"+order);
      }
      if(!details.ok||!paid(details.data)) return json(409,{error:"Payment not confirmed yet. Check again instead of purchasing again."});
      const captureTime=Date.parse(details.data.purchase_units[0].payments.captures[0].create_time);
      const expiry=Math.floor(captureTime/1000)+2*DAY;
      if(!Number.isFinite(expiry)||expiry<=Math.floor(Date.now()/1000))return json(409,{error:"Download window expired or capture time unavailable. Contact London Koi with your receipt."});
      const ticket=sign(s,"download",order,expiry);
      const downloadUrl=s.origin+"/api/music-checkout?action=download&order="+encodeURIComponent(order)+"&ticket="+encodeURIComponent(ticket);
      const emailed=await emailReceipt(s,details.data,downloadUrl);
      return json(200,{success:true,downloadUrl,emailed,order,amount:PRICE});
    }
    return json(400,{error:"Unknown action"});
  } catch (error) {
    console.error("Music checkout failed",error?.name);
    return json(503,{error:"Music checkout temporarily unavailable. If you paid, retain your PayPal receipt and retry verification."});
  }
}
export const config = { path: "/api/music-checkout" };
