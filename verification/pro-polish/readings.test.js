const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
// Read the game's actual pronunciation functions rather than a duplicated answer table.
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const start=html.indexOf('const readings='), end=html.indexOf('const species=',start);
assert.ok(start>=0&&end>start);
const sandbox={};
vm.runInNewContext(html.slice(start,end)+'\nthis.phrase=phrase;this.splitPhrase=splitPhrase;',sandbox);
// The prefix list is transcribed independently from the approved printed poster.
const prefixes=[
'いんいち いんに いんさん いんし いんご いんろく いんしち いんはち いんく',
'にいち ににん にさん にし にご にろく にしち にはち にく',
'さんいち さんに さざん さんし さんご さぶろく さんしち さんぱ さんく',
'しいち しに しさん しし しご しろく ししち しは しく',
'ごいち ごに ごさん ごし ごご ごろく ごしち ごは ごっく',
'ろくいち ろくに ろくさん ろくし ろくご ろくろく ろくしち ろくは ろっく',
'しちいち しちに しちさん しちし しちご しちろく しちしち しちは しちく',
'はちいち はちに はちさん はちし はちご はちろく はちしち はっぱ はっく',
'くいち くに くさん くし くご くろく くしち くは くく'
].map(s=>s.split(' '));
const units=['','いち','に','さん','し','ご','ろく','しち','はち','く'];
function result(n){let t=Math.floor(n/10),u=n%10;return (t?(t===1?'じゅう':units[t]+'じゅう'):'')+units[u]}
test('All 81 game readings and fill-in answers match the printed poster',()=>{
  for(let d=1;d<=9;d++)for(let n=1;n<=9;n++){
    const suffix=result(d*n),prefix=prefixes[d-1][n-1]+(d*n<10?'が':'');
    assert.equal(sandbox.phrase(d,n),prefix+suffix,`${d}×${n} reading`);
    assert.deepEqual(Array.from(sandbox.splitPhrase(d,n)),[prefix,suffix],`${d}×${n} fill-in`);
  }
});
test('Individual and group speech use the same pronunciation function',()=>{
  const learned=html.slice(html.indexOf('function renderLearn()'),html.indexOf('const rigAssets='));
  const uttered=[],elements=new Map();
  function element(){return {children:[],append(...nodes){this.children.push(...nodes)},setAttribute(){}}}
  const voiceSandbox={dan:8,KukuRules:{factors:Array.from({length:9},(_,i)=>i+1)},state:{points:0},phrase:sandbox.phrase,speechActive:false,speechAll:false,document:{createElement:element},$:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)},speak:s=>uttered.push(s),playSpeech:items=>uttered.push(...items)};
  vm.runInNewContext(learned+'\nrenderLearn();speakGroup();',voiceSandbox);
  const row=elements.get('lines').children[3];assert.equal(row.children[0].children[0].textContent,'はちしさんじゅうに');
  row.children[1].onclick();
  assert.equal(uttered[3],'はちしさんじゅうに');
  assert.equal(uttered[9],'はちしさんじゅうに');
});
