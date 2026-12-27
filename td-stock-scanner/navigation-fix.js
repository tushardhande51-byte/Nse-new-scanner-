(function(){
 "use strict";
 function activate(button){
  const tab=button.getAttribute("data-tab"),page=button.getAttribute("data-page");
  try{
   if(tab){
    if(typeof window.openModule==="function"){window.openModule(tab);return true;}
   }
   if(page){
    if(typeof window.showPage==="function"){window.showPage(page,button);return true;}
   }
   if(button.id==="back"&&typeof window.showPage==="function"){window.showPage("dashboard",document.querySelector('nav [data-page="dashboard"]'));return true;}
  }catch(error){console.error("TD navigation error:",error);}
  return false;
 }
 document.addEventListener("click",function(event){
  const button=event.target&&event.target.closest?event.target.closest("button[data-tab],button[data-page],button#back"):null;
  if(!button)return;
  event.preventDefault();
  event.stopPropagation();
  activate(button);
 },true);
 document.addEventListener("keydown",function(event){
  if(event.key!=="Enter"&&event.key!==" ")return;
  const button=event.target&&event.target.closest?event.target.closest("button[data-tab],button[data-page],button#back"):null;
  if(!button)return;
  event.preventDefault();
  activate(button);
 },true);
 window.addEventListener("error",function(event){
  if(!event.message)return;
  console.error("TD app runtime error:",event.message,event.filename,event.lineno);
 });
})();