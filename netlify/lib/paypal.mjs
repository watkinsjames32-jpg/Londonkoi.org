import { createHmac, timingSafeEqual } from 'node:crypto';
const env = key => Netlify.env.get(key);
export const products = Object.freeze({
  facetime_remix: { name: 'FaceTime Remix', price: '4.99', file: 'FaceTime-Remix.mp3', key: 'FACETIME' },
  ride_the_wave: { name: 'Ride the Wave', price: '9.99', file: 'Ride-the-Wave.mp3', key: 'RIDE_THE_WAVE' },
  be_great: { name: 'Be Great', price: '7.99', file: 'Be-Great.mp3', key: 'BE_GREAT' },
  london_koi_tee: { name: 'Koi Ware T-Shirt', price: '24.99' }
});
export function credential(key) {
  const raw = env(key);
  if (!raw) throw Error('Missing '+key);
  const value = raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw Error('Invalid character in '+key);
  return value;
}
export function base() {
  const mode = (env('PAYPAL_MODE') || 'sandbox').trim().toLowerCase();
  if (!['live','sandbox'].includes(mode)) throw Error('Invalid PAYPAL_MODE');
  return mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}
export async function access() {
  const auth = Buffer.from(credential('PAYPAL_CLIENT_ID')+':'+credential('PAYPAL_CLIENT_SECRET')).toString('base64');
  const r = await fetch(base()+'/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+auth,'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});
  if (!r.ok) throw Error('PayPal authentication failed ('+r.status+')');
  const {access_token} = await r.json();
  if (!access_token) throw Error('Missing access token');
  return access_token;
}
export function asset(product) {
  const value = env('MUSIC_'+product.key+'_URL');
  if (!value) throw Error('Music delivery not configured');
  const url = new URL(value);
  if(url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid music source');
  return url;
}
export function sign(value) {
  const secret = env('MUSIC_DOWNLOAD_SECRET');
  if (!secret || secret.length < 32) throw Error('Download signing not configured');
  return createHmac('sha256',secret).update(value).digest('hex');
}
export function equal(a,b) {
  return typeof a==='string' && typeof b==='string' && a.length===b.length && timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
export function verifiedProduct(order) {
  if(order?.status!=='COMPLETED' || order.purchase_units?.length!==1) return null;
  const unit=order.purchase_units[0];
  let id; try { id=JSON.parse(unit.custom_id).productId; } catch { return null; }
  if(!Object.hasOwn(products,id)) return null;
  const p=products[id], captures=unit.payments?.captures;
  if(captures?.length!==1 || captures[0].status!=='COMPLETED' || captures[0].amount?.currency_code!=='USD' || captures[0].amount?.value!==p.price) return null;
  return id;
}
export const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
