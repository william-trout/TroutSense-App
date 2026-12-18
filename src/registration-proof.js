// The email proof is a short-lived, single-use capability. Retain it only in
// this live-demo tab so switching to an email app or reloading the original
// browser tab does not force another email. Never save passwords/claim codes.
const KEY='tankMonitor.liveDemoRegistration';
export function createRegistrationProofStore(storage,url,now=Date.now){
 let current=null;
 const usable=r=>r&&r.url===url&&typeof r.username==='string'&&typeof r.email==='string'&&/^[a-f0-9]{64}$/.test(r.proof)&&typeof r.simulated==='boolean'&&Number.isFinite(r.expires)&&r.expires>now()&&r.expires<=now()+900000;
 const clear=()=>{current=null;try{storage?.removeItem(KEY);}catch{}};
 try{current=JSON.parse(storage?.getItem(KEY)??'null');}catch{}
 if(!usable(current))clear();
 return {
  get(){if(!usable(current))clear();return current;},
  match(username,email){const r=this.get();return r&&r.username.toLowerCase()===username.toLowerCase()&&r.email.toLowerCase()===email.toLowerCase()?r:null;},
  save(result,username,email){
   const r={url,username,email,proof:result.proof,simulated:result.simulated,expires:now()+Math.min(900,Number(result.expiresIn))*1000};
   if(!usable(r))throw Error('Cloud returned an invalid email verification request. Try again.');
   current=r;try{storage?.setItem(KEY,JSON.stringify(r));}catch{}return r;
  },
  clear
 };
}
