import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('relay setup has just one Provision action; account verification is not a prerequisite',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const panel=html.slice(html.indexOf('<details id="relayCloudDetails"'),html.indexOf('</details>',html.indexOf('<details id="relayCloudDetails"')));
 const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
 assert.doesNotMatch(panel,/relayAccountSignIn|relayAccountCreate|verifyRelayEmail|data-account-signout|data-recovery-links/);
 assert.match(html,/<dialog id="registrationNotice" role="alertdialog"/);
 assert.match(app,/showRegistrationNotice\('Provisioning Complete'/);
 assert.doesNotMatch(app,/verifyRelayRegistration|registrationStore|tap Provision again|emailVerificationNotice/);
 assert.match(app,/await demoCloud\.provision\(selectedCloudUrl,f\.account\.value,f\.password\.value,id,f\.code\.value,f\.email\.value,alerts,liveDemo\)/);
});
