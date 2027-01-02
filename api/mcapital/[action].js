"use strict";
const HANDLERS=Object.freeze({
 company:require("../../lib/mcapital/company"),
 tools:require("../../lib/mcapital/tools")
});
module.exports=async function(req,res){
 const action=String(req.query&&req.query.action||"").toLowerCase();
 const handler=HANDLERS[action];
 if(!handler){res.setHeader("Cache-Control","no-store");return res.status(404).json({error:"Unknown MCapital API action"});}
 return handler(req,res);
};
