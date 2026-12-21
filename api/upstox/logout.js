module.exports=async function handler(req,res){
 const origin=String(req.headers.origin||"");
 if(["https://localhost","http://localhost","capacitor://localhost"].includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers","X-TD-Upstox-Session");res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");}
 res.setHeader("Cache-Control","no-store");if(req.method==="OPTIONS")return res.status(204).end();
 if(req.method!=="POST"){res.setHeader("Allow","POST, OPTIONS");return res.status(405).json({error:"Method not allowed"});}
 const app=String(req.headers["x-td-upstox-session"]||"");
 if(!/^[a-f0-9]{64}$/.test(app))return res.status(400).json({error:"Invalid Upstox app session"});
 const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;if(!url||!token)return res.status(503).json({error:"Secure session storage unavailable"});
 try{const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(["DEL","td:upstox:app_session:"+app])});if(!r.ok)return res.status(502).json({error:"Could not clear Upstox app session"});return res.status(200).json({ok:true});}
 catch(e){return res.status(502).json({error:"Could not clear Upstox app session"});}
};
