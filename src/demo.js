import {DEFAULT_ALERT,evaluate,alertText,MINUTE} from './model.js';
export const DEMO_INTERVAL=5000;
export const DEMO_MINUTES_PER_STEP=10;
const specs=[
 {id:'demo-fresh',name:'Fresh water',direction:'under',threshold:20,initial:34,step:4,capacity:40,battery:96,temp:23.5},
 {id:'demo-gray',name:'Gray water',direction:'over',threshold:80,initial:64,step:5,capacity:40,battery:83,temp:25.8},
 {id:'demo-black',name:'Black water',direction:'over',threshold:85,initial:60,step:6,capacity:30,battery:71,temp:27.2}
];
export function createDemo(now=Date.now()){
 const tanks=specs.map(s=>({id:s.id,name:s.name,fullMm:30,emptyMm:330,capacityLiters:s.capacity*3.785411784,alert:{...DEFAULT_ALERT,enabled:true,direction:s.direction,threshold:s.threshold}}));
 const d={tanks,readings:{},states:{},events:[],step:0,now,start:now};
 return sample(d);
}
function sample(d){
 for(const s of specs){
  // Triangle wave: keep beyond threshold long enough for initial and repeat alerts,
  // then reverse and clear; each cycle starts moving in the requested direction.
  const span=100,hold=s.step*8,offset=s.direction==='under'?100-s.initial:s.initial;
  const phase=(offset+d.step*s.step)%(2*(span+hold));
  const rising=phase<=span?phase:phase<=span+hold?span:phase<=2*span+hold?2*span+hold-phase:0;
  const percent=s.direction==='under'?100-rising:rising;
  const t=d.tanks.find(t=>t.id===s.id);
  const r={distanceMm:t.emptyMm-(t.emptyMm-t.fullMm)*percent/100,packetId:d.step%256,
   fingerprint:'demo-'+s.id+'-'+d.step,observedAt:d.now,batteryPct:Math.max(5,s.battery-Math.floor(d.step/12)),
   voltageV:Math.max(2.7,3.12-Math.floor(d.step/12)*.005-(100-s.battery)*.002),
   temperatureC:s.temp+Math.sin(d.step/5+s.step)*1.2,source:'Simulated'};
  const prior=d.states[t.id],x=evaluate(t,r,prior,d.now,true);
  d.readings[t.id]=r;d.states[t.id]=x.state;
  if(x.event||prior?.active&&!x.state.active){
   const kind=x.event??'cleared';
   d.events.unshift({kind,tank:t.name,minute:(d.now-d.start)/MINUTE,text:kind==='cleared'?t.name+': alert cleared':alertText(t,x.percent)});
  }
 }
 d.events=d.events.slice(0,30);return d;
}
export function advanceDemo(d){d.step++;d.now+=DEMO_MINUTES_PER_STEP*MINUTE;return sample(d);}
