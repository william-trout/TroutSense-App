// Native installations and standalone PWAs do not need another installer.
export function setupPwaInstall({native=false,demo=false,win=window,doc=document}={}){
 const button=doc.getElementById('installPwa'),help=doc.getElementById('pwaInstallHelp');
 const standalone=()=>win.matchMedia?.('(display-mode: standalone)')?.matches||win.navigator?.standalone===true;
 if(native||demo||standalone())return;
 let deferred=null;
 button.hidden=false;
 const dismiss=()=>{button.hidden=true;help.hidden=true;deferred=null;};
 const instructions=()=>{
  const ios=/iPhone|iPad|iPod/i.test(win.navigator?.userAgent??'')||(win.navigator?.platform==='MacIntel'&&win.navigator?.maxTouchPoints>1);
  help.textContent=ios?'In Safari, open the Share menu, choose Add to Home Screen, then Add.':'Open your browser menu and choose Install app or Add to Home screen, if available. You can also use Tank Monitor directly in your browser.';
  help.hidden=false;button.setAttribute('aria-expanded','true');
 };
 win.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferred=event;button.hidden=false;});
 win.addEventListener('appinstalled',dismiss);
 button.addEventListener('click',async()=>{
  if(!deferred){if(!help.hidden){help.hidden=true;button.setAttribute('aria-expanded','false');}else instructions();return;}
  const event=deferred;deferred=null;
  try{await event.prompt();const choice=await event.userChoice;if(choice?.outcome==='accepted')dismiss();else instructions();}
  catch{instructions();}
 });
}
