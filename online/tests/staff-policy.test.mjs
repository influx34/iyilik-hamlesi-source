import test from 'node:test';
import assert from 'node:assert/strict';
import {visibleStaffRoles} from '../staff-policy.mjs';
test('room badges tolerate only a missing role schema, not provider failures',async()=>{
 const db={prepare(){return {all:async()=>{throw Error('D1_ERROR: no such table: account_admins: SQLITE_ERROR');}};}};
 assert.equal((await visibleStaffRoles(db)).size,0);
 const outage={prepare(){return {all:async()=>{throw Error('D1 temporarily unavailable');}};}};
 await assert.rejects(visibleStaffRoles(outage),/temporarily unavailable/);
 const valid={prepare(){return {all:async()=>({results:[{account_id:'founder-id',role:'founder'},{account_id:'mod-id',role:'moderator'}]})};}};
 assert.deepEqual([...await visibleStaffRoles(valid)],[['founder-id','founder'],['mod-id','moderator']]);
});
