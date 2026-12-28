// Presentation estimates only. These do not change the actual transport timeouts.
export const PHASE_LABELS=Object.freeze(['Connecting','Performing action','Finishing']);
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export function operationEstimate({operation='',device='sensor',throughRelay=false,connectionSeconds=null,count=1,curve=false,firmwareMode='check'}={}){
 const relay=device==='relay';
 // Fixed 500 ms advertising uses a short single-sample target rather than
 // the old configurable multi-second advertising-window budget. This is a
 // display estimate only; the relay still reports actual phase progress.
 if(!relay&&operation==='capture'&&count===1&&!curve&&connectionSeconds!==null&&connectionSeconds<=0.5)return throughRelay?[4,5,2]:[2,5,1];
 // Budget a full broadcast cycle, plus connection, service discovery, and authorization.
 const connection=relay?25:clamp((connectionSeconds??35)+(throughRelay?20:12),throughRelay?20:15,throughRelay?210:180);
 let action=throughRelay?25:15,post=throughRelay?15:8;
 switch(operation){
  case 'capture': action=Math.min(throughRelay?300:180,Math.max(25,count*(curve?(throughRelay?40:22):(throughRelay?30:15))));break;
  case 'readDetector':case 'readPowerSettings':case 'geometry': action=throughRelay?30:20;break;
  case 'applyDetector':case 'applyTankRange':case 'restoreSensor': action=throughRelay?115:100;break;
  case 'claimSensor':action=throughRelay?55:45;break;
  case 'releaseSensor':action=throughRelay?70:55;post=connection+30;break;
  case 'relayWifiConnect':action=120;post=80;break;
  case 'relayWifiVerify':case 'relayWifiScan':action=60;break;
  case 'relayRestart':action=30;post=45;break;
  case 'firmwareSession':
   if(firmwareMode==='install'){action=throughRelay?900:600;post=throughRelay?360:300;}
   else if(firmwareMode==='verify'){action=throughRelay?120:90;post=throughRelay?300:240;}
   else {action=throughRelay?45:35;post=throughRelay?15:10;}
   break;
 }
 return [Math.ceil(connection),action,post];
}
export function createOperationProgress(estimate,{now=Date.now,startedAt=now()}={}){
 let durations=estimate.slice(),phase=0,phaseAt=startedAt,fraction=null,finished=false,value=0,stopped=null,measurement=null;
 const total=()=>durations.reduce((sum,n)=>sum+n,0);
 const before=()=>durations.slice(0,phase).reduce((sum,n)=>sum+n,0);
 const setPhase=(next)=>{if(finished||stopped||next<=phase)return;phase=clamp(next,0,2);phaseAt=now();fraction=null;measurement=null;};
 return {
  phase:setPhase,
  // Use measured progress where available, never imply completion before the
  // real phase changes. Estimates hold just short of the phase boundary.
  fraction(f){if(!finished&&!stopped&&Number.isFinite(f))fraction=clamp(f,0,1);},
  // Firmware transfers expose a real percentage, independent of the
  // estimated connection/action/finishing budget. A new transfer resets it.
  measure(label,f){if(!finished&&!stopped&&Number.isFinite(f)){setPhase(1);const percent=100*clamp(f,0,1);measurement={label,value:measurement?.label===label?Math.max(measurement.value,percent):percent};}},
  endMeasurement(){measurement=null;},
  complete(){if(!stopped){finished=true;phase=2;value=100;measurement=null;}},
  stop(label='Failed'){if(!finished&&!stopped){const p=this.snapshot();stopped={...p,phaseLabel:label,terminal:true};}},
  snapshot(){
   if(stopped)return {...stopped};
   const elapsed=Math.max(0,Math.floor((now()-startedAt)/1000));
   const guessed=clamp((now()-phaseAt)/1000/durations[phase],0,.95);
   const portion=fraction===null?guessed:Math.min(.95,Math.max(guessed,fraction*.95));
   value=finished?100:Math.min(99,Math.max(value,100*(before()+durations[phase]*portion)/total()));
   if(measurement&&!finished)return {phase,terminal:false,phaseLabel:measurement.label,value:measurement.value,measured:true,elapsed,expected:total(),boundaries:[100,100]};
   return {phase,terminal:finished,phaseLabel:finished?'Complete':PHASE_LABELS[phase],value,elapsed,expected:total(),boundaries:[100*durations[0]/total(),100*(durations[0]+durations[1])/total()]};
  }
 };
}
export function paintOperationProgress(root,model){
 if(!root||!model)return;
 const p=model.snapshot(),bar=root.querySelector('progress');
 bar.value=p.value;bar.setAttribute('aria-label',p.measured?'Firmware transfer progress':'Estimated operation progress');bar.setAttribute('aria-valuetext',p.phaseLabel+' · '+Math.round(p.value)+'%'+(p.measured?'':' estimated'));
 const track=root.querySelector('.operation-track');track.style.setProperty('--phase-one',p.boundaries[0]+'%');track.style.setProperty('--phase-two',p.boundaries[1]+'%');
 root.querySelector('.operation-phase').textContent=p.phaseLabel;
 root.querySelector('.operation-time').textContent='Expected time required: '+p.expected+' seconds';
 root.querySelector('.operation-elapsed').textContent='Elapsed: '+p.elapsed+' second'+(p.elapsed===1?'':'s')+(p.elapsed>p.expected&&!p.terminal?' · taking longer than expected':'');
}
