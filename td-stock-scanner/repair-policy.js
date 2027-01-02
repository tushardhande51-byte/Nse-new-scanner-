(function(root){
 "use strict";
 const VERSION=1;
 const AUTO_CATEGORIES=new Set(["ui_text_guard","null_guard","safe_selector_guard","error_handling_guard","test_only","diagnostic_logging"]);
 const PROTECTED_PATHS=/(^|\/)(api|auth|broker|background|android|strategy|trading|database|migrations)(\/|$)|(^|\/)(package-lock\.json|capacitor\.config\.json|AndroidManifest\.xml)$/i;
 const PROTECTED_CATEGORIES=new Set(["scanner_logic","broker_api","authentication","storage_schema","background_service","trading_strategy","production_config","dependency_change","secret_handling"]);
 function clean(value,max){return String(value==null?"":value).replace(/[\r\n\t]/g," ").slice(0,max);}
 function assess(change){
  const item=change&&typeof change==="object"?change:{};
  const category=clean(item.category,64).toLowerCase();
  const paths=Array.isArray(item.paths)?item.paths.map(x=>clean(x,240)).filter(Boolean):[];
  const lines=Math.max(0,Number(item.changedLines)||0);
  const tests=Array.isArray(item.requiredTests)?item.requiredTests.map(x=>clean(x,100)).filter(Boolean):[];
  const reasons=[];
  if(!category)reasons.push("Missing change category.");
  if(!paths.length)reasons.push("No changed file paths supplied.");
  if(paths.some(path=>PROTECTED_PATHS.test(path)))reasons.push("A protected application area or configuration file is involved.");
  if(PROTECTED_CATEGORIES.has(category))reasons.push("Change category is approval-gated.");
  if(paths.length>3)reasons.push("Change touches more than 3 files.");
  if(lines>200)reasons.push("Change exceeds the 200-line low-risk limit.");
  if(!tests.length)reasons.push("No automated verification test was declared.");
  const auto= !reasons.length && AUTO_CATEGORIES.has(category) && lines<=200 && paths.length<=3;
  return {version:VERSION,decision:auto?"AUTO_ELIGIBLE":"REQUIRES_APPROVAL",autoApplyAllowed:auto,requiresApproval:!auto,reasons:auto?["Allowlisted low-risk category; limits and test declaration satisfied."]:reasons.length?reasons:["Category is not on the automatic-fix allowlist."],category,paths,changedLines:lines,requiredTests:tests};
 }
 root.TDRepairPolicy={version:VERSION,assess,autoCategories:Array.from(AUTO_CATEGORIES),protectedCategories:Array.from(PROTECTED_CATEGORIES)};
})(typeof window!=="undefined"?window:globalThis);
