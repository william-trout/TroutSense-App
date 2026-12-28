import test from 'node:test';
import assert from 'node:assert/strict';
import {createDialogHistory,createDialogRestore} from '../src/dialog-history.js';
const view={id:'editor',target:'tank-id',owner:'account-id',remote:true,interruptedRemoval:true};
function fixture(context='staging:live'){
 const state=new Map(),storage={getItem:k=>state.get(k),setItem:(k,v)=>state.set(k,v)};
 const history={state:{other:'preserve'},replaceState(v){this.state=v;}};
 return {history,storage,context};
}
test('dialog identity survives reload of the same history entry without secrets or new navigation entries',()=>{
 const f=fixture();const first=createDialogHistory(f);first.write(view);
 assert.equal(f.history.state.other,'preserve');
 assert.deepEqual(createDialogHistory(f).read(),view);
 first.write(null);assert.equal(createDialogHistory(f).read(),null);
});
test('per-tab fallback restores when history state is lost and never crosses modes',()=>{
 const f=fixture();createDialogHistory(f).write(view);f.history.state=null;
 assert.deepEqual(createDialogHistory(f).read(),view);
 assert.equal(createDialogHistory({...f,context:'staging:demo'}).read(),null);
});
test('restoration waits for loaded account, never opens over another dialog or repeats',async()=>{
 let occupied=true,loaded=false,calls=0;
 const r=createDialogRestore({saved:view,occupied:()=>occupied,open:async v=>{calls++;assert.deepEqual(v,view);return loaded?'opened':'pending';}});
 assert.equal(await r.restore(),false);assert.equal(calls,0);
 occupied=false;assert.equal(await r.restore(),false);assert.equal(r.pending,true);loaded=true;
 assert.equal(await r.restore(),true);assert.equal(r.pending,false);
 assert.equal(await r.restore(),false);assert.equal(calls,2);
});
test('user navigation supersedes pending restore',async()=>{
 const r=createDialogRestore({saved:view,occupied:()=>false,open:()=>assert.fail('should not open stale view')});
 r.supersede();assert.equal(await r.restore(),false);
});
test('real dashboard mirrors can use atomic Cloud removal and Cloud-only recovery',async()=>{
 const {readFileSync}=await import('node:fs');const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function cloudTankRemovalEdit('),source.indexOf('async function finishRemoteTankRemoval'));
 const cloudView={owner:'owner',revision:12,tanks:[{id:'tank'}]};
 const context={realAccountMode:true,demoCloud:{active:'owner',signedIn:true},relayMode:()=>true,cloudView,cloudEditSnapshot:id=>({id,revision:12})};
 const get=runInNewContext(code+';cloudTankRemovalEdit',context);
 assert.equal(get('tank').id,'tank');assert.equal(get('other'),null);
 context.demoCloud.active='another';assert.equal(get('tank'),null);
});
