import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,createDecipheriv} from 'node:crypto';
import {newSrpClient,fromHex,toHex} from '../src/relay-secure.js';
// Independent Python hashlib/pow SRP server fixture; fixed test-only keys, salt starts with zero.
const vector={"salt":"000102030405060708090a0b0c0d0e0f","A":"bc0e7cf5dc3babf67dcedbb3b140aacc6cac43f4336b43bbd5de48d6ea7c8eda66924e354255225bccad9debe21182e6bb050f3ff3e6cfbb62c229379968c70ca436ad649a0b051373184215eef046f6f1f2256838f958581f6c7b2b85fa4afe326a0e8a951d4489305331aff88a136fd8d108bcc95fceb7e557c889c828bd23fb0702f053e1ca6470fb3c76bce4843fc005c7ea675740f8550212656cfc8919d9db805a434a68229e0d9dfe43fc16dc680a5ce74b77cf374353b05759bc1da3a9dabde30a4209381c87ca83d9483abdf66b86f9b1cbda9ad82c62712b87ce6fb7069b8fc8df344261821a06d0dc5106af76d4245f3f7737a94dbc484b415555dc401842d3011204553ba9f611b02bc38de26eba1a76bf8350205a62c436ba1c3c7c69d59318bd107fd1c1f5d846b3142e85a5d49e522655e020ed1bfe1e186cf923bf328f0b9b4c6a8aa3266ed9125bb98d63827110713be7803122ee4603c54ea31863ce4b10aff31f9073cf63b94733b4f066e72d4ec35687047d5d0db160","B":"01a580197591749ff794554c7398d51df97f22fd7fe6ec9f15394b9550433ad8743018678477b8f6a1c4c2193a2f817246b84a9ff0d02c9ea007312c62e72a43a135b28a9d90194229432a8c9c9712325f31e965131f729cdadd63ef11430c86fc7436573486489c04a8b918cfaa1c91987466c1347097ea93ce5d0c0827ce6c3adcb14ab6693b973990ed7811b85b48671ea8a9106b93f774c215d311c06ec65595f5c822ba6da1dbc821e6261e3a7cc115462ddc72fdfb8cf723a257d5563c132b79c5b5fe18e1910e1bcc5078877d13e3a3720943eac47d72440b9b6bb4a8607ca51297499e567a1b9bb0e3c9ae0a8d34fcb00ace6ace7be29d7d2cb47f938e7a9c318cd985353d4f8882ba93d7bb24cd235615b0d55ef55e4710a316eed8e8a78fc0e9ea3d8044f260b6997bf421e844935ab4ff35f540341d86e9d5092f6d502d18d3fe3fcda9d6bffb83f88588adf758ae30d2a6460d7936056736f482ca056b3c518a1cc68e2bac851fdf6b43ee6979cbfdeac0578c1e3c5079b62654","proof":"987a456a0a24c87a89c85af560c412813acf175d912952c80b381d5840f8ee92c66d57b9291f92e4e3aedc728518f3e3e030abbd7e1d0b096f8d3ca3e6a149c1","server":"433cb0d657df9c5cc9e472c1a73b3a9cbefe3d3d48d45fd44cdddd0661f83c0143bbdbbc8e38a64ce840b505f101f9925290dfd6a660554cc77ca52923790e8d","K":"d2d5f9c3bf3d34568c00c1e15e6d5051f9660491d1acaee6a2931f393de55c4c75af8591c9ba766863ce4978241ddb8fc1fefe34c51ff54052304d4864793150"};
const client=code=>newSrpClient('1CDBD44511B4',code,Uint8Array.from({length:32},(_,i)=>i+1));
test('matches independent SRP server proof and authenticated GCM framing',async()=>{
 const c=client('2345-BCDF');assert.equal(toHex(c.publicBytes),vector.A);
 const challenge=await c.challenge(fromHex(vector.salt),fromHex(vector.B));
 assert.equal(toHex(challenge.proof),vector.proof);
 const session=await challenge.verify(fromHex(vector.server));
 const raw=Buffer.from(await session.encrypt('TRY test'),'hex'),key=Buffer.from(vector.K,'hex');
 const decipher=createDecipheriv('aes-256-gcm',key.subarray(0,32),raw.subarray(0,12));
 decipher.setAAD(Buffer.from('TroutSense relay request v1'));decipher.setAuthTag(raw.subarray(12,28));
 assert.equal(Buffer.concat([decipher.update(raw.subarray(28)),decipher.final()]).toString(),'TRY test');
 const iv=Buffer.alloc(12,7),cipher=createCipheriv('aes-256-gcm',key.subarray(32),iv);
 cipher.setAAD(Buffer.from('TroutSense relay response v1'));
 const encrypted=Buffer.concat([cipher.update('C:test|192.168.1.2'),cipher.final()]);
 const response=Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
 assert.equal(await session.decrypt(response.toString('hex')),'C:test|192.168.1.2');
 response[28]^=1;await assert.rejects(session.decrypt(response.toString('hex')));
});
test('wrong ownership code and invalid public key cannot authenticate',async()=>{
 const c=client('2345-BCDG'),x=await c.challenge(fromHex(vector.salt),fromHex(vector.B));
 assert.notEqual(toHex(x.proof),vector.proof);await assert.rejects(x.verify(fromHex(vector.server)));
 await assert.rejects(c.challenge(fromHex(vector.salt),Uint8Array.of(1)));
});
