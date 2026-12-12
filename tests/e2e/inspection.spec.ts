import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
test('inspect the release with a synthetic collection', async ({ page, browserName, isMobile }) => {
  test.setTimeout(90000);
  if(!isMobile) {
    try { console.log(execFileSync('npm',['audit','--json','--fetch-retries=0'],{timeout:15000}).toString().slice(0,2400)) }
    catch (e:any){console.log('dependency audit', e.stdout?.toString().slice(-5000))}
    for(const url of ['https://api.tvmaze.com/shows/44933?embed[]=episodes&embed[]=seasons', 'https://en.wikipedia.org/w/api.php?action=query&titles=Arrival_(film)&format=json&origin=*','https://www.wikidata.org/w/api.php?action=wbgetentities&ids=Q109228991&props=labels&languages=en&format=json&origin=*']) {
      try{const r=await fetch(url,{signal:AbortSignal.timeout(8000),headers:{'User-Agent':'Parde/1.1 release smoke test (https://github.com/ethan-ghoreishi/parde)'}}); const data=await r.json(); console.log('lookup',url,r.status,data.name,data._embedded?.episodes?.length,Object.keys(data))}
      catch {console.log('lookup unavailable',url)}
    }
  }
  await page.route(/^https:/,r=>r.abort());
  await page.goto('./');
  await page.getByText('Welcome to Parde').waitFor();
  await page.evaluate(async () => {
    const db=await new Promise<IDBDatabase>(ok=>{const req=indexedDB.open('parde');req.onsuccess=()=>ok(req.result)});
    const tx=db.transaction(['titles','settings','episodes','links'],'readwrite');
    const date=new Date().toISOString();
    for (const [i,name] of ['Arrival','Dune: Part Two','Blade Runner 2049','Parasite','The Matrix','Severance','Incendies'].entries()){
      const show=i===5;
      const id=show?'tvm:44933':'wd:Q'+(i+1000);
      tx.objectStore('titles').put({id,kind:show?'show':'film',name,year:[2016,2024,2017,2019,1999,2022,2010][i],imdb:['tt2543164','tt15239678','tt1856101','tt6751668','tt0133093','tt11280740','tt1255953'][i],addedAt:date,updatedAt:date,enrichedAt:date,genres:['Drama'],people:[0,1,2,6].includes(i)?[{name:'Denis Villeneuve',role:'director',qid:'Q548823'}]:[],countries:[],subjects:[],languages:[],critics:[{source:'Rotten Tomatoes',score:87,value:'87%'}],status:i===5?'watching':i===6?'want':'watched',rating:[10,5,9,8,6][i],runtime:115});
      if(show){
        tx.objectStore('episodes').put({id:100,titleId:id,season:1,number:1,name:'Good News About Hell',airdate:'2022-02-18',airtime:''});
        tx.objectStore('links').put({id:'link',titleId:id,url:'https://example.org/s{s}/e{e}',addedAt:date})
      }
    }
    tx.objectStore('settings').put({key:'lastBackupAt',value:date});
    await new Promise(ok=>tx.oncomplete=ok);
    db.close();
  });
  await page.reload();
  await page.locator('.pick').waitFor();
  await page.emulateMedia({colorScheme:isMobile?'dark':'light'});
  for(const route of ['/', '/taste','/after']){
    await page.goto('./#'+route);
    await page.waitForTimeout(500);
    const jpeg=await page.screenshot({type:'jpeg',quality:62,scale:'css'});
    const id=browserName+route;
    const data=jpeg.toString('base64').match(/.{1,5000}/g)!;
    data.forEach((s,i)=>console.log('JPEG '+id+' '+i+' '+s+' END'));
  }
});