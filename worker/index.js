import { calculateFare } from '../src/pricing.js';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const validText=(s,max)=>typeof s==='string' && s.trim().length>0 && s.length<=max;
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
 // Explicitly disabled until routing, abuse controls and deployment review are complete.
 if(env.BOOKING_ENABLED!=='true') return json({error:'Booking service not enabled'},503);
 if(req.method!=='POST') return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==url.origin) return json({error:'Invalid origin'},403);
 if(!req.headers.get('Content-Type')?.startsWith('application/json')) return json({error:'JSON required'},415);
 try {
 const raw=await req.text(); if(raw.length>8192)return json({error:'Request too large'},413);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'Invalid request'},400);
 if(url.pathname==='/api/quote'){
 const time=Date.parse(b.pickupTime);
 if(!validText(b.pickup,200)||!validText(b.destination,200)||b.pickup.trim().toLowerCase()===b.destination.trim().toLowerCase()||!Number.isInteger(b.passengers)||b.passengers<1||b.passengers>4||!Number.isFinite(time)||time<=Date.now()||time>Date.now()+90*86400000||!/(Z|[+-]\d{2}:\d{2})$/.test(b.pickupTime))return json({error:'Invalid trip'},400);
 if(!env.ROUTING_URL||!env.ROUTING_TOKEN)return json({error:'Routing unavailable'},503);
 const route=await fetch(env.ROUTING_URL,{method:'POST',headers:{'Authorization':'Bearer '+env.ROUTING_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({pickup:b.pickup,destination:b.destination}),signal:AbortSignal.timeout(8000)});
 if(!route.ok)return json({error:'Routing unavailable'},503);
 const {distanceMiles,durationMinutes}=await route.json();
 if(!Number.isFinite(distanceMiles)||distanceMiles<=0||distanceMiles>300||!Number.isFinite(durationMinutes)||durationMinutes<=0||durationMinutes>720)return json({error:'Route outside supported limits'},422);
 const id=crypto.randomUUID(),expiresAt=Date.now()+10*60000,fareCents=Math.round(calculateFare({distanceMiles,durationMinutes})*100);
 await env.DB.prepare('INSERT INTO quotes VALUES (?,?,?,?,?,?,?,?,?)').bind(id,b.pickup.trim(),b.destination.trim(),new Date(time).toISOString(),b.passengers,distanceMiles,durationMinutes,fareCents,expiresAt).run();
 return json({id,expiresAt,fareCents,distanceMiles,durationMinutes},201);
 }
 if(url.pathname==='/api/bookings'){
 if(!validText(b.quoteId,36)||!validText(b.name,100)||!validText(b.contact,150))return json({error:'Invalid booking'},400);
 const id=crypto.randomUUID(),now=Date.now();
 const result=await env.DB.prepare("INSERT INTO bookings (id,quote_id,customer_name,contact,created_at) SELECT ?,id,?,?,? FROM quotes WHERE id=? AND expires_at>? AND pickup_time>? ON CONFLICT(quote_id) DO NOTHING").bind(id,b.name.trim(),b.contact.trim(),now,b.quoteId,now,new Date(now).toISOString()).run();
 if(result.meta.changes!==1)return json({error:'Quote expired or already used'},409);
 return json({id,status:'requested'},201);
 }
 return json({error:'Not found'},404);
 }catch{return json({error:'Service unavailable'},503)}
}};
