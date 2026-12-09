const json=(res,status,body)=>{res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","strict-origin-when-cross-origin");return res.status(status).json(body);};
const isUuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const config=()=>({url:process.env.SUPABASE_URL||"",publicKey:process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY||"",serviceKey:process.env.SUPABASE_SERVICE_ROLE_KEY||"",admins:(process.env.VEYRA_ADMIN_USER_IDS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean)});
async function auth(req,c){
  const token=req.headers.authorization||"";
  if(!token.startsWith("Bearer "))return null;
  const r=await fetch(new URL("/auth/v1/user",c.url),{headers:{apikey:c.publicKey,authorization:token},signal:AbortSignal.timeout(8000)});
  if(r.status===401||r.status===403)return null;
  if(!r.ok)throw new Error("AUTH_UNAVAILABLE");
  return await r.json();
}
async function db(c,path,options={}){
  const r=await fetch(new URL(path,c.url),{...options,headers:{apikey:c.serviceKey,authorization:"Bearer "+c.serviceKey,"content-type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(8000)});
  const raw=await r.text();let data=null;try{data=raw?JSON.parse(raw):null}catch{}
  if(!r.ok)throw new Error("DATABASE_UNAVAILABLE");
  return data;
}
export default async function handler(req,res){
  if(!["GET","PATCH","DELETE"].includes(req.method)){res.setHeader("Allow","GET, PATCH, DELETE");return json(res,405,{error:"METHOD_NOT_ALLOWED"});}
  if(req.method!=="GET"){
    const origin=req.headers.origin;
    const host=req.headers.host;
    try{
      const parsed=new URL(origin);
      if(typeof host!=="string"||!host||parsed.origin!==origin||parsed.host.toLowerCase()!==host.toLowerCase()){
        return json(res,403,{error:"ORIGIN_NOT_ALLOWED"});
      }
    }catch{return json(res,403,{error:"ORIGIN_NOT_ALLOWED"});}
  }
  const c=config();
  if(!c.url||!c.publicKey||!c.serviceKey||!c.admins.length)return json(res,503,{error:"ADMIN_NOT_CONFIGURED"});
  let user;
  try{user=await auth(req,c)}catch{return json(res,503,{error:"AUTH_UNAVAILABLE"});}
  if(!user?.id)return json(res,401,{error:"UNAUTHORIZED"});
  if(!c.admins.includes(String(user.id).toLowerCase()))return json(res,403,{error:"ADMIN_ACCESS_REQUIRED"});
  try{
    if(req.method==="GET"){
      const archived=new URL(req.url||"/api/admin/inquiries","https://veyra.local").searchParams.get("archived")==="true";
      const q=new URLSearchParams({select:"id,format,name,contact,task,status,consent_at,created_at,deleted_at",order:"created_at.desc",limit:"100",deleted_at:archived?"not.is.null":"is.null"});
      const rows=await db(c,"/rest/v1/veyra_inquiries?"+q);
      return json(res,200,{inquiries:rows||[]});
    }
    const id=typeof req.body?.id==="string"?req.body.id:"";
    if(!isUuid(id))return json(res,400,{error:"INVALID_INQUIRY_ID"});
    if(req.method==="DELETE"&&req.body?.confirmDelete!==true)return json(res,400,{error:"DELETE_CONFIRMATION_REQUIRED"});
    const q=new URLSearchParams({id:"eq."+id,select:"id,status,created_at"});
    if(req.method==="PATCH"){
      if(req.body?.action==="restore"){
        const rows=await db(c,"/rest/v1/veyra_inquiries?"+new URLSearchParams({id:"eq."+id,deleted_at:"not.is.null",select:"id,status,created_at"}),{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({deleted_at:null})});
        return rows?.[0]?json(res,200,{restored:true,inquiry:rows[0]}):json(res,404,{error:"ARCHIVED_INQUIRY_NOT_FOUND"});
      }
      const status=req.body?.status;
      if(!["new","in_progress","done"].includes(status))return json(res,400,{error:"INVALID_STATUS"});
      const activeQuery=new URLSearchParams({id:"eq."+id,deleted_at:"is.null",select:"id,status,created_at"});
      const rows=await db(c,"/rest/v1/veyra_inquiries?"+activeQuery,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status})});
      return rows?.[0]?json(res,200,{inquiry:rows[0]}):json(res,404,{error:"NOT_FOUND"});
    }
    const rows=await db(c,"/rest/v1/veyra_inquiries?"+new URLSearchParams({id:"eq."+id,deleted_at:"is.null",select:"id"}),{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({deleted_at:new Date().toISOString()})});
    return rows?.[0]?json(res,200,{archived:true}):json(res,404,{error:"NOT_FOUND"});
  }catch{return json(res,503,{error:"ADMIN_STORAGE_UNAVAILABLE"});}
}
