// Keep view identity in the tab's history entry, with a per-tab fallback.
// No passwords, ownership codes, auth keys or Bluetooth commands are stored.
const KEY='troutsense.dialog-view.v1';
export function createDialogHistory({history,storage,context,key=KEY}){
 function read(){
  let value;
  try{const state=history.state;if(state&&Object.hasOwn(state,key))value=state[key];else value=JSON.parse(storage.getItem(key)??'null');}catch{}
  return value?.context===context?value.view:null;
 }
 function write(view){
  const value={context,view};
  try{history.replaceState({...history.state,[key]:value},'');}catch{}
  try{storage.setItem(key,JSON.stringify(value));}catch{}
 }
 return {read,write};
}
// Only one restoration attempt may be in flight. A not-yet-loaded account or
// device registry does not consume the saved view.
export function createDialogRestore({saved,open,occupied}){
 let pending=saved,restoring=false;
 return {
  async restore(){
   if(!pending||restoring||occupied())return false;
   restoring=true;
   try{const result=await open(pending);if(result!=='pending')pending=null;return result==='opened';}
   finally{restoring=false;}
  },
  supersede(){if(!restoring)pending=null;},
  get pending(){return !!pending;}
 };
}
