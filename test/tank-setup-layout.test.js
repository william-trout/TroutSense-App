import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
test('calibration instructions are collapsible; both distances remain on the same row',()=>{
 const setup=html.slice(html.indexOf('<dialog id="editor"'),html.indexOf('</dialog>',html.indexOf('<dialog id="editor"')));
 assert.match(setup,/<div class="tank-distance-fields"><label>Full Distance<input[^>]+name="full"[^>]*><\/label><label>Empty Distance \(inches\)<input[^>]+name="empty"/);
 assert.match(setup,/<details id="tankInitialCalibration" open><summary>Initial Calibration<\/summary>[\s\S]*id="captureEmptyDistance"[\s\S]*Drain the tank[\s\S]*?<\/details>/);
 assert.match(setup,/<details id="tankRelaySetup" hidden><summary>Relay Monitoring<\/summary>/);
 assert.match(app,/box\.hidden=!available\.length/);
 assert.doesNotMatch(app,/Device ID: '\+id/);
});
test('relay release completes on the server before discarding local registration',()=>{
 const handler=app.slice(app.indexOf("$('removeRelay').onclick="),app.indexOf('function tankGraphic'));
 assert.match(handler,/const release=await demoCloud\.releaseRelay\(id,prior\.claimedAt\);/);
 assert.ok(handler.indexOf('if(release.pending)')<handler.indexOf('relays=relays.filter'));
 assert.match(handler,/Factory reset pending|factory reset pending/);
 assert.match(handler,/Sign in to the relay’s Cloud account before removing it/);
});

test('authoritative relay refresh removes local cards of released relays without touching another account',()=>{
 const refresh=app.slice(app.indexOf('async function refreshCloudRelayRegistry'),app.indexOf("$('refreshRelayRegistry').onclick"));
 assert.match(refresh,/const knownIds=new Set\(demoCloud.account\?\.relayIds/);
 assert.match(refresh,/ids.has\(r.id\)\|\|!\(r.cloudOwner===owner\|\|knownIds.has\(r.id\)\)/);
 assert.match(refresh,/save\('relays',relays\)/);
});
