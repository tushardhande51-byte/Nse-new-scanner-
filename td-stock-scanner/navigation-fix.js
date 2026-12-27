(function(){
 "use strict";
 function route(button){
  const nav=window.TDNavigation;
  if(!nav){console.error("TD navigation bridge not ready");return false;}
  const tab=button.getAttribute("data-tab");
  const page=button.getAttribute("data-page");
  try{
   if(tab){nav.openModule(tab);return true;}
   if(page){nav.showPage(page,button);return true;}
   if(button.id==="back"){nav.showPage("dashboard",document.querySelector('nav [data-page="dashboard"]'));return true;}
  }catch(error){console.error("TD navigation failed:",error);}
  return false;
 }
 document.addEventListener("click",function(event){
  const button=event.target&&event.target.closest?event.target.closest("button[data-tab],button[data-page],button#back"):null;
  if(!button)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  route(button);
 },true);
 document.addEventListener("keydown",function(event){
  if(event.key!=="Enter"&&event.key!==" ")return;
  const button=event.target&&event.target.closest?event.target.closest("button[data-tab],button[data-page],button#back"):null;
  if(!button)return;
  event.preventDefault();
  route(button);
 },true);
})();