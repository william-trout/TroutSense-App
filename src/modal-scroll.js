// Native dialog modality blocks interaction, but some browsers still let a
// wheel over the backdrop scroll the document. Keep the scroll on the modal.
export function installModalScrollLock(doc=document){
 const activeDialog=()=>{
  const focused=doc.activeElement?.closest?.('dialog[open]');
  return focused??[...doc.querySelectorAll('dialog[open]')].at(-1)??null;
 };
 // Focus a static heading rather than an editable field on opening. This
 // avoids mobile keyboards and keeps an offscreen input from pulling the
 // modal back to its original position on the first mouse click.
 const dialogs=[...doc.querySelectorAll('dialog')];
 for(const dialog of dialogs){
  if(!dialog.querySelector('[autofocus]')){
   const heading=dialog.querySelector('h2');
   if(heading){heading.tabIndex=-1;heading.setAttribute('autofocus','');}
  }
 }
 const opened=new Set();
 const sync=()=>{
  for(const dialog of dialogs){
   if(dialog.open&&!opened.has(dialog)){opened.add(dialog);dialog.scrollTop=0;}
   else if(!dialog.open)opened.delete(dialog);
  }
  doc.documentElement.classList.toggle('modal-open',opened.size>0);
 };
 const observer=new MutationObserver(sync);
 for(const dialog of dialogs)observer.observe(dialog,{attributes:true,attributeFilter:['open']});
 sync();
 // Mouse focus should not reposition a scrolled modal. Focus the intended
 // control without scrolling, but do not cancel the click, caret placement,
 // checkbox toggle, select menu or native keyboard/touch behaviour.
 doc.addEventListener('mousedown',event=>{
  const dialog=activeDialog(),target=event.target;
  if(!dialog||event.button!==0||!(target instanceof Element)||!dialog.contains(target))return;
  const control=target.closest('button,input,select,textarea,a[href],summary,[tabindex]')??target.closest('label')?.control;
  if(control&&dialog.contains(control)&&!control.disabled&&control!==doc.activeElement)control.focus({preventScroll:true});
 },{capture:true});
 const axisCanScroll=(node,axis,delta)=>{
  const position=axis==='y'?'scrollTop':'scrollLeft',size=axis==='y'?'scrollHeight':'scrollWidth',viewport=axis==='y'?'clientHeight':'clientWidth';
  if(!delta||node[size]<=node[viewport]+1)return false;
  const overflow=axis==='y'?getComputedStyle(node).overflowY:getComputedStyle(node).overflowX;
  return /^(auto|scroll|overlay)$/.test(overflow)&&(delta>0?node[position]<node[size]-node[viewport]-1:node[position]>0);
 };
 const routeWheel=(dialog,target,axis,delta)=>{
  if(!delta)return;
  const position=axis==='y'?'scrollTop':'scrollLeft';
  let node=target instanceof Element&&dialog.contains(target)?target:dialog;
  // Let a genuinely scrollable nested control move first, then the dialog.
  for(;node&&node!==dialog;node=node.parentElement){
   if(axisCanScroll(node,axis,delta)){node[position]+=delta;return;}
  }
  dialog[position]+=delta;
 };
 doc.addEventListener('wheel',event=>{
  const dialog=activeDialog();
  if(!dialog||event.ctrlKey||!event.cancelable)return; // preserve pinch/browser zoom
  // Prefer native scrolling inside the modal (including trackpads, nested
  // controls and browser focus bookkeeping). Only reroute backdrop wheel
  // events and numeric-input wheels, which could change calibration values.
  const target=event.target;
  const inside=target instanceof Element&&target!==dialog&&dialog.contains(target);
  const focusedNumber=inside&&target.closest('input[type="number"]')===doc.activeElement;
  if(inside&&!focusedNumber)return;
  // Backdrop wheel events are still confined to the modal, never the page.
  event.preventDefault();
  const mode=event.deltaMode;
  routeWheel(dialog,event.target,'y',event.deltaY*(mode===1?16:mode===2?dialog.clientHeight:1));
  routeWheel(dialog,event.target,'x',event.deltaX*(mode===1?16:mode===2?dialog.clientWidth:1));
 },{capture:true,passive:false});
 // Touch can scroll the panel natively; never allow a drag on the background.
 doc.addEventListener('touchmove',event=>{
  const dialog=activeDialog();
  if(dialog&&event.touches.length===1&&!dialog.contains(event.target)&&event.cancelable)event.preventDefault();
 },{capture:true,passive:false});
}
