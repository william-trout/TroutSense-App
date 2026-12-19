import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
const functions=app.slice(app.indexOf("const installerKey="),app.indexOf("let accountConfigSync="));
test('resume chooser works with multiple registered relays and keeps the selected MAC',()=>{
 const a='020000123456',b='020000123457';
 const localStorage=new Map(),sessionStorage=new Map(),store=m=>({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)});
 const select={value:'',dataset:{},replaceChildren(...rows){this.rows=rows;this.value=rows[0]?.value??'';}};
 const elements={resumeRelayChoice:select,resumeVirtualRelay:{},resumeRelayLabel:{}};
 const links={active:'account1',account:{relayIds:[a,b]},relayState:id=>({name:'My Relay',tankIds:id===b?['tank']:[],lastSeen:0})};
 const ctx={liveDemo:true,remoteViewer:true,demoCloud:links,localStorage:store(localStorage),sessionStorage:store(sessionStorage),$:id=>elements[id],Option:class{constructor(text,value){this.text=text;this.value=value;}},relayName:id=>id};
 runInNewContext(functions,ctx);
 ctx.updateResumeRelayControls();assert.equal(elements.resumeVirtualRelay.hidden,false);assert.equal(select.rows.length,2);assert.equal(select.value,b);
 select.value=a;ctx.updateResumeRelayControls();assert.equal(select.value,a);
 ctx.rememberInstaller(b);sessionStorage.clear();assert.equal(ctx.installerRelay().id,b);
 ctx.remoteViewer=false;ctx.updateResumeRelayControls();assert.equal(elements.resumeVirtualRelay.hidden,true);
});
