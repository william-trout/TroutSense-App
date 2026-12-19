import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DemoCloud} from '../src/demo-cloud.js';
test('emulated account deletion requires the password and revokes credentials',async()=>{
 const cloud=new DemoCloud();
 const url='https://emulated-api.invalid',name='delete-test',password='test-password';
 await cloud.provision(url,name,password,'123456789ABC','DEMO-0010','delete@example.com');
 await assert.rejects(cloud.deleteAccount('incorrect'));
 assert(cloud.signedIn);assert(cloud.registered('123456789ABC'));
 await cloud.deleteAccount(password);
 assert(!cloud.signedIn);assert(!cloud.registered('123456789ABC'));
 await assert.rejects(cloud.authenticate(url,name,password,false));
 await assert.rejects(cloud.provision(url,'another-test',password,'123456789ABC','DEMO-0010','another@example.com'),error=>error.code==='OWNERSHIP_CODE_USED');
});
