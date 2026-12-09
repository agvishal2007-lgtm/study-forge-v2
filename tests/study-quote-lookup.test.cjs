const assert=require('node:assert/strict');
const {test}=require('node:test');
test('quote lookup returns verified offsets for multiple occurrences and treats punctuation literally',async()=>{
  const {findStudyQuote}=await import('../src/data/multiQuoteLookup.ts');
  const a={id:'one',title:'Presentation',body:'Original: H₂O (liquid).'};
  const b={id:'two',title:'Notes',body:'Also H₂O\n(liquid).'};
  const found=findStudyQuote([a,b],'H₂O (liquid).');
  assert.deepEqual(found.map(({id,offset,quote})=>({id,offset,quote})),
    [{id:'one',offset:10,quote:'H₂O (liquid).'}, {id:'two',offset:5,quote:'H₂O\n(liquid).'}]);
  assert.deepEqual(findStudyQuote([a,b],'.* (.*)'),[]);
});
