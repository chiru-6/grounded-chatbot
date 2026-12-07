import test from 'node:test';
import assert from 'node:assert/strict';
import {parseKnowledge,parseCases} from '../lib/imports.mjs';
import {retrieve} from '../lib/grounding.mjs';
test('knowledge export can be reimported without trusting IDs',()=>{assert.deepEqual(parseKnowledge(JSON.stringify([{id:'old-id',title:' Guide ',text:' Useful facts '}])),[{title:'Guide',text:'Useful facts'}]);});
test('malformed and oversized imports are rejected',()=>{for(const value of ['{bad}',JSON.stringify([{title:2,text:'fact'}]),JSON.stringify([{title:'Guide',text:''}]),JSON.stringify(Array(21).fill({title:'Guide',text:'fact'}))])assert.throws(()=>parseKnowledge(value));assert.throws(()=>parseKnowledge([{title:'Guide',text:'a'.repeat(80001)}]));});
test('test suite imports preserve expected answers and reject invalid types',()=>{assert.deepEqual(parseCases({tests:[{question:'When?',expected:'Tomorrow'}]}),[{question:'When?',expected:'Tomorrow'}]);assert.throws(()=>parseCases([{question:'When?',expected:4}]));});
test('retrieval matches singular/plural variants in larger libraries',()=>{const docs=Array.from({length:10},(_,i)=>({title:'Other '+i,text:'Unrelated instructions for routine maintenance.'}));docs.push({title:'Coverage',text:'Product warranties cover manufacturing defects for 24 months.'});assert.equal(retrieve(docs,'warranty')[0].title,'Coverage');});
test('out-of-domain search does not invent excerpts',()=>{const docs=Array.from({length:10},(_,i)=>({title:'Other '+i,text:'Routine maintenance instructions.'}));assert.deepEqual(retrieve(docs,'astronomy'),[]);});
