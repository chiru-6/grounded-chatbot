export function parseKnowledge(value){
 const data=typeof value==='string'?JSON.parse(value):value;
 const docs=Array.isArray(data)?data:data?.documents;
 if(!Array.isArray(docs)||docs.length>20)throw Error('Import must contain at most 20 documents.');
 let total=0;
 const result=docs.map(d=>{
  if(!d||typeof d.title!=='string'||!d.title.trim()||d.title.length>160||typeof d.text!=='string'||!d.text.trim()||d.text.length>80000)throw Error('Each document needs a title (1–160 characters) and text (1–80,000 characters).');
  total+=d.text.length;return {title:d.title.trim(),text:d.text.trim()};
 });
 if(total>200000)throw Error('Knowledge exceeds the 200,000-character limit.');
 return result;
}
export function parseCases(value){
 const data=typeof value==='string'?JSON.parse(value):value;
 const tests=Array.isArray(data)?data:data?.tests;
 if(!Array.isArray(tests)||tests.length>20)throw Error('Import must contain at most 20 test questions.');
 return tests.map(t=>{
  if(!t||typeof t.question!=='string'||!t.question.trim()||t.question.length>4000||typeof t.expected!=='string'||!t.expected.trim()||t.expected.length>4000)throw Error('Each test needs a question and expected answer, each under 4,000 characters.');
  return {question:t.question.trim(),expected:t.expected.trim()};
 });
}
