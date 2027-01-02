"use strict";
const HANDLERS=Object.freeze({
 authorize:require("../../lib/ai-repair/authorize"),
 contract:require("../../lib/ai-repair/contract"),
 execute:require("../../lib/ai-repair/execute"),
 status:require("../../lib/ai-repair/status")
});
module.exports=async function(req,res){
 const action=String(req.query&&req.query.action||"").toLowerCase();
 const handler=HANDLERS[action];
 if(!handler){res.setHeader("Cache-Control","no-store");return res.status(404).json({error:"Unknown AI repair API action"});}
 return handler(req,res);
};
