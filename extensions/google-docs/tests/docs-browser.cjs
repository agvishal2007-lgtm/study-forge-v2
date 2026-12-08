const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const fs = require('node:fs/promises');
const p = require('node:path');
const id = 'Browser_test_doc_1';
const home = 'http://localhost:4317';
const hosted = 'https://agvishal2007-lgtm.github.io';
const connect = hosted + '/study-forge-v2/docs-connect/';
const extId = 'abcdefghijklmnopabcdefghijklmnop';
const files = new Set([
  '/panel.html','/panel.mjs','/panel.css','/review.mjs','/docs-panel.mjs','/docs-connect/documents.mjs',
  '/docs-connect/config.mjs','/docs-connect/','/docs-connect/connect.css','/docs-connect/connect.mjs',
]);
const setup = 'export const pickerConfig = {clientId:"mock.apps.googleusercontent.com",apiKey:"mock-key-only-for-tests",projectNumber:"123"};';
const gs = `window.google ??= {}; google.accounts = { oauth2: { initTokenClient(opts) {
  return { requestAccessToken(){ window.requestedScopes = [opts.scope,opts.include_granted_scopes];
    opts.callback({scope:opts.scope,access_token:'synthetic-test-token',expires_in:3600});
  } };
} } };`;
const picker = `window.gapi = {load(_, options){ options.callback(); }};
window.google ??= {}; google.picker = {
  ViewId:{DOCS:'docs'}, DocsViewMode:{LIST:'list'}, Action:{CANCEL:'cancel',PICKED:'picked'},
  DocsView:class { setIncludeFolders(){return this} setMimeTypes(){return this} setMode(){return this} },
  PickerBuilder:class {
    setAppId(){return this} setDeveloperKey(){return this} setOAuthToken(){return this}
    setOrigin(){return this} addView(){return this} setSelectableMimeTypes(){return this} setMaxItems(){return this}
    setCallback(callback){this.callback=callback;return this} build(){return this}
    setVisible(){this.callback({action:'picked',docs:[{id:window.chosenDoc}]});}
  }
};`;
(async () => {
  let browser, panel, helper, reads = 0, sdkRequests = 0;
  const server = createServer(async (req,res) => {
    if (!files.has(req.url)) { res.writeHead(404).end(); return; }
    const name = req.url === '/docs-connect/' ? '/docs-connect/index.html' : req.url;
    const type = name.endsWith('.mjs') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html';
    const data = name === '/docs-connect/config.mjs' ? setup : await fs.readFile(p.join(__dirname, '..', name.slice(1)));
    res.writeHead(200, {'Content-Type':type}).end(data);
  });
  try {
    await new Promise((resolve,reject) => server.once('error',reject).listen(4317,resolve));
    browser = await chromium.launch();
    const context = await browser.newContext();
    const events = [];
    context.on('page', page => page.on('pageerror', e => events.push(e.message)));
    await context.exposeBinding('toPanel', (_source, method, arg) => panel.evaluate(([m,a]) => window.panelEvents[m](a), [method,arg]));
    await context.exposeBinding('toHelper', (_source, method, arg) => helper.evaluate(([m,a]) => window.helperEvents[m](a), [method,arg]));
    await context.exposeBinding('openHelper', async (_source, url) => {
      helper = await context.newPage(); helper.setDefaultTimeout(8000);
      void helper.goto(url);
    });
    await context.addInitScript(({id,connect,extId}) => {
      let incoming, receiving, ended;
      const makeEvent = set => ({addListener:set,removeListener(){}});
      const events = {
        connect(name) {
          const bridge = {
            name, sender:{url:connect,tab:{id:77}},
            onMessage:makeEvent(fn => receiving=fn),
            onDisconnect:makeEvent(fn => ended=fn),
            postMessage:message => { void window.toHelper('message',message); },
            disconnect:() => { void window.toHelper('end'); },
          };
          incoming(bridge);
        },
        message(message) { receiving?.(message); },
        end() { ended?.(); },
      };
      if (location.pathname === '/panel.html') {
        window.panelEvents = events;
        Object.defineProperty(window,'chrome',{value:{
          runtime:{id:extId,onConnectExternal:makeEvent(fn => incoming=fn)},
          tabs:{query:async () => [{url:'https://docs.google.com/document/d/'+id+'/edit'}]},
          windows:{onRemoved:makeEvent(()=>{}),create:async ({url}) => {
            await window.openHelper(url);
            return {id:4,tabs:[{id:77}]};
          }},
        }});
      } else {
        window.chosenDoc = 'deliberately_other_file';
        window.helperEvents = events;
        Object.defineProperty(window,'chrome',{value:{runtime:{connect:(_extension,{name}) => {
          void window.toPanel('connect',name);
          return {onMessage:makeEvent(fn=>receiving=fn),onDisconnect:makeEvent(fn=>ended=fn),
            postMessage:message=>{void window.toPanel('message',message);}};
        }}}});
      }
    },{id,connect,extId});
    await context.route(connect + '**', async route => {
      const part = new URL(route.request().url()).pathname.slice(new URL(connect).pathname.length) || 'index.html';
      const allowed = ['index.html','connect.mjs','connect.css','documents.mjs','config.mjs'];
      if (!allowed.includes(part)) return route.fulfill({status:404});
      const body = part === 'config.mjs' ? setup : await fs.readFile(p.join(__dirname, '..', '..', '..', 'dist', 'docs-connect', part));
      return route.fulfill({body,contentType:part.endsWith('.mjs')?'text/javascript':part.endsWith('.css')?'text/css':'text/html'});
    });
    await context.route('https://accounts.google.com/gsi/client',r=>{sdkRequests++; return r.fulfill({body:gs,contentType:'application/javascript'});});
    await context.route('https://apis.google.com/js/api.js',r=>{sdkRequests++; return r.fulfill({body:picker,contentType:'application/javascript'});});
    await context.route('https://docs.googleapis.com/**',async r=>{
      if (r.request().method() === 'OPTIONS') return r.fulfill({headers:{
        'access-control-allow-origin':hosted,'access-control-allow-headers':'authorization','access-control-allow-methods':'GET'
      }});
      reads++;
      assert.equal(r.request().method(),'GET');
      assert.equal(r.request().headers().authorization,'Bearer synthetic-test-token');
      assert.ok(r.request().url().includes(id+'?includeTabsContent=true'));
      return r.fulfill({headers:{'access-control-allow-origin':hosted},json:{documentId:id,body:{content:[{
        paragraph:{elements:[{textRun:{content:'Synthetic Google draft revision '+reads+'\n'}}]}
      }]}}});
    });
    const unopened = await context.newPage();
    await unopened.goto(connect);
    await unopened.getByText('Open this window from the Study Forge extension.').waitFor();
    assert.equal(sdkRequests,0,'a direct page visit must not load Google authorization');
    await unopened.close();
    panel = await context.newPage();
    panel.setDefaultTimeout(8000);
    await panel.goto(home+'/panel.html');
    assert.match(await panel.getByLabel('Google Doc link').inputValue(), new RegExp(id));
    await panel.getByLabel('Your instructor’s rubric').fill('10 | At least 12 words');
    await panel.getByRole('checkbox',{name:'Review my rubric when I refresh the Doc'}).check();
    await panel.getByRole('button',{name:'Connect this Doc'}).click();
    await panel.getByText('In the connector window, select this same Google Doc.').waitFor();
    await helper.getByRole('button',{name:'Choose in Google Drive'}).click();
    await helper.getByText(/That is not the same Doc/).waitFor();
    assert.equal(reads,0);
    assert.equal(await panel.getByRole('button',{name:'Refresh from Google Docs'}).isEnabled(),false);
    await helper.evaluate(selected=>window.chosenDoc=selected,id);
    await helper.getByRole('button',{name:'Choose in Google Drive'}).click();
    await panel.getByText('Document connected. Click Refresh from Google Docs.').waitFor();
    assert.deepEqual(await helper.evaluate(()=>window.requestedScopes),['https://www.googleapis.com/auth/drive.file',false]);
    assert.equal(reads,0,'connecting should not read the draft');
    assert.equal(sdkRequests,2,'the matching extension session loads only the two first-party Google SDKs');
    for (const version of [1,2]) {
      await panel.getByRole('button',{name:'Refresh from Google Docs'}).click();
      await panel.getByText('Refreshed from Google Docs: saved body text from 1 tab.').waitFor();
      assert.equal(await panel.getByLabel('Draft snapshot').inputValue(),'Synthetic Google draft revision '+version);
      await panel.getByRole('heading',{name:'Rubric evidence'}).waitFor();
      assert.match(await panel.locator('#criteria').innerText(), /Add at least 7 words/);
    }
    await panel.getByRole('button',{name:'Disconnect'}).click();
    assert.equal(await panel.getByLabel('Draft snapshot').inputValue(),'');
    assert.equal(reads,2);
    assert.deepEqual(events,[]);
    console.log('Browser mock: hosted handshake, same-file Picker, explicit refresh, in-panel review, disconnect, no document writes passed.');
  } finally { await browser?.close(); server.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
