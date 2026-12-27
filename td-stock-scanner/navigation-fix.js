(function(){
 "use strict";
 function show(target,button){
  const dashboard=document.getElementById("dashboard");
  const module=document.getElementById("module");
  if(!dashboard||!module)return false;
  if(target==="dashboard"){
   dashboard.classList.remove("hidden");
   dashboard.style.removeProperty("display");
   module.classList.add("hidden");
   module.style.setProperty("display","none","important");
  }else{
   dashboard.classList.add("hidden");
   dashboard.style.setProperty("display","none","important");
   module.classList.remove("hidden");
   module.style.setProperty("display","block","important");
  }
  document.querySelectorAll("nav button[data-page]").forEach(el=>el.classList.toggle("active",el===button));
  return true;
 }
 function route(button){
  const tab=button.getAttribute("data-tab");
  const page=button.getAttribute("data-page");
  const target=tab||page;
  if(!target)return false;
  try{
   const nav=window.TDNavigation;
   if(target==="dashboard"){
    if(nav&&typeof nav.showPage==="function")nav.showPage("dashboard",button);
    return show("dashboard",button);
   }
   if(nav&&typeof nav.openModule==="function")nav.openModule(target);
   else if(typeof window.openModule==="function")window.openModule(target);
   else return false;
   return show(target,button);
  }catch(error){console.error("TD navigation route error",target,error);return false;}
 }
 document.addEventListener("click",function(event){
  const button=event.target&&event.target.closest?event.target.closest("button[data-tab],button[data-page],button#back"):null;
  if(!button)return;
  if(button.id==="back"){event.preventDefault();event.stopImmediatePropagation();if(window.TDNavigation)window.TDNavigation.showPage("dashboard",document.querySelector('nav [data-page="dashboard"]'));show("dashboard",document.querySelector('nav [data-page="dashboard"]'));return;}
  event.preventDefault();
  event.stopImmediatePropagation();
  route(button);
 },true);
})();