// Optional browser regression smoke test, requires Chromium and Playwright.
const {chromium}=require('playwright');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve('dist');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.txt':'text/plain'};
const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(!pathname.startsWith('/aeroway/')) {res.writeHead(404);res.end();return;}
  let file=path.join(root,pathname.slice('/aeroway/'.length)||'index.html');
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)) {res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'allow'});
    await context.route('https://api.open-meteo.com/**',route=>route.fulfill({status:200, contentType:'application/json',body:JSON.stringify({current:{temperature_2m:29,is_day:1,precipitation:0,rain:0,weather_code:0,cloud_cover:15,wind_speed_10m:8,wind_direction_10m:280}})}));
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto('http://127.0.0.1:'+server.address().port+'/aeroway/');
    await page.getByRole('heading',{name:'AEROWAY',exact:true}).waitFor({timeout:30000});
    const canvas=page.locator('canvas');
    await canvas.waitFor({timeout:30000});
    assert.equal(await canvas.evaluate(c=>!!c.getContext('webgl2')),true);
    await page.getByText(/29°/).waitFor();
    await page.screenshot({path:'/tmp/aeroway-title.png'});
    await page.getByRole('button',{name:'New story'}).click();
    await page.getByRole('button',{name:'Continue'}).click();
    await page.getByRole('button',{name:'Continue'}).click();
    await page.getByRole('button',{name:'Open the hangar'}).click();
    await page.getByRole('button',{name:/Phone 1 new request/}).click();
    await page.getByRole('button',{name:/Messages/}).click();
    await page.getByRole('button',{name:/Forward to Flight List/}).click();
    await page.getByRole('button',{name:'Begin flight'}).click();
    await page.getByLabel('Flight instruments').waitFor();
    await page.getByRole('button',{name:'Toggle vector city'}).click();
    await page.getByRole('button',{name:'Tools'}).click();
    await page.getByRole('button',{name:/Camera/}).click();
    await page.getByRole('button',{name:'Capture'}).click();
    await page.getByText(/Latest frame/).waitFor();
    await page.screenshot({path:'/tmp/aeroway-flight.png'});
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'AEROWAY',exact:true}).waitFor();
    await page.getByRole('button',{name:/Continue · .*flights/}).waitFor();
    assert.equal(await page.locator('canvas').count(),1);
    assert.deepEqual(errors,[]);
    console.log('Mobile WebGL rendering, live-weather response handling, story/mission flow, vector mode, photo capture, save reload and offline reload passed');
  } finally {if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
