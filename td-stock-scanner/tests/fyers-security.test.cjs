const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"../../");
const callback=fs.readFileSync(path.join(root,"api/fyers/callback.js"),"utf8");
const appSession=fs.readFileSync(path.join(root,"api/fyers/app-session.js"),"utf8");
const quotes=fs.readFileSync(path.join(root,"api/fyers/quotes.js"),"utf8");

test("FYERS callback never stores a global non-expiring access token",()=>{
 assert.equal(callback.includes('"td:fyers:access_token"'),false);
 assert.match(callback,/td:fyers:session:\$\{sessionId\}.*"EX", 86400/s);
});
test("FYERS app handoff is single-use and expires",()=>{
 assert.match(appSession,/\["GETDEL", `td:fyers:handoff:\$\{code\}`\]/);
 assert.match(appSession,/\["SET", `td:fyers:app_session:\$\{appSession\}`, String\(sessionId\), "EX", 86400\]/);
});
test("FYERS quote endpoint accepts only opaque app-session header and resolves token server-side",()=>{
 assert.match(quotes,/x-td-fyers-session/);
 assert.match(quotes,/td:fyers:app_session:/);
 assert.match(quotes,/td:fyers:session:/);
 assert.equal(quotes.includes('Access-Control-Allow-Origin", "*"'),false);
});

const logout=fs.readFileSync(path.join(root,"api/fyers/logout.js"),"utf8");
test("FYERS logout revokes both opaque app session and server-side access token",()=>{
 assert.match(logout,/x-td-fyers-session/);
 assert.match(logout,/td:fyers:app_session:/);
 assert.match(logout,/\["DEL", `td:fyers:app_session:\$\{appSession\}`\]/);
 assert.match(logout,/\["DEL", `td:fyers:session:\$\{sessionId\}`\]/);
 assert.equal(logout.includes('Access-Control-Allow-Origin", "*"'),false);
});

const indexHtml=fs.readFileSync(path.join(root,"td-stock-scanner/index.html"),"utf8");
test("FYERS disconnect UI distinguishes confirmed server revocation from failure",()=>{
 assert.match(indexHtml,/data\.revoked===true/);
 assert.match(indexHtml,/data\.revoked===false/);
 assert.match(indexHtml,/Server revocation could not be confirmed/);
});

const socketToken=fs.readFileSync(path.join(root,"api/fyers/socket-token.js"),"utf8");
test("FYERS socket token endpoint requires opaque app session and resolves token server-side",()=>{
 assert.match(socketToken,/req\.headers\["x-td-fyers-session"\]/);
 assert.match(socketToken,/td:fyers:app_session:/);
 assert.match(socketToken,/td:fyers:session:/);
 assert.match(socketToken,/access_token: accessToken/);
 assert.match(socketToken,/Cache-Control", "no-store/);
 assert.equal(socketToken.includes('Access-Control-Allow-Origin", "*"'),false);
 assert.equal(socketToken.includes("console.log"),false);
});
