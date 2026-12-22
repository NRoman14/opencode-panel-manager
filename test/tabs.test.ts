import test from 'node:test';
import assert from 'node:assert/strict';
import { activePanelID } from '../tabs.ts';
test('tabs preserve a visible choice and recover when it is hidden or removed',()=>{
const items=[{id:'projects'},{id:'files'}];assert.equal(activePanelID(items,'files'),'files');assert.equal(activePanelID(items.slice(0,1),'files'),'projects');assert.equal(activePanelID([], 'files'),undefined);assert.equal(activePanelID(items),'projects');assert.equal(items.length,2);
});
