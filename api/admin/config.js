const json=(res,status,body)=>{res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");return res.status(status).json(body);};

export default function handler(req,res){
  if(req.method!=="GET"){res.setHeader("Allow","GET");return json(res,405,{error:"METHOD_NOT_ALLOWED"});}
  const url=process.env.SUPABASE_URL||"";
  const publicKey=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY||"";
  if(!url||!publicKey)return json(res,503,{error:"ADMIN_AUTH_NOT_CONFIGURED"});
  return json(res,200,{url,publicKey});
}
