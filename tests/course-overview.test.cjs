const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = 4919, base = `http://localhost:${port}/`;
let browser, server;
before(async () => {
  server = spawn('npx',['--no-install','vite','preview','--port',String(port),'--strictPort'],{stdio:'ignore',detached:true});
  for(let i=0;i<100;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
  browser=await chromium.launch();
});
after(async () => {await browser?.close();try{if(server?.pid)process.kill(-server.pid,'SIGTERM');}catch{}});
test('course overview connects upcoming schoolwork and recent material without guessing or tracking',async t=>{
  const context=await browser.newContext({viewport:{width:320,height:830},serviceWorkers:'block'});
  t.after(()=>context.close());
  await returningStudent(context);
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date('2028-03-07T12:00:00'));
  await page.goto(base+'#/courses');
  await page.getByRole('heading',{name:'Courses',exact:true}).waitFor();
  await page.evaluate(async()=>{
    const db = await new Promise((resolve,reject)=>{const req=indexedDB.open('study-forge'); req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);});
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['courses','calendarEvents','plannerItems','notes','materials'],'readwrite');
      tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);
      const common={createdAt:1,updatedAt:1,statusAt:1};
      for(const [id,name] of [['ast','Observational Astronomy'],['art','Other Course']])
        tx.objectStore('courses').put({...common,id,name,code:'',term:'',status:'active',color:'#667788',position:0});
      const event={...common,courseId:'ast',kind:'Class',startTime:'15:00',endTime:'16:20',location:'Lecture room',whatToDo:'',priority:'Normal',completed:false,seriesId:'',plannerItemId:null,source:'local',sourceCalendar:'',hidden:false};
      for(const item of [
        {id:'closed-class',date:'2028-03-07',title:'Do not list this meeting'},
        {id:'holiday',date:'2028-03-07',title:'School closed',kind:'No classes',courseId:null},
        {id:'next-class',date:'2028-03-08',title:'Telescope lab meeting'},
        {id:'other-class',date:'2028-03-07',title:'Other course meeting',courseId:'art'},
      ]) tx.objectStore('calendarEvents').put({...event,...item});
      const todo={...common,courseId:'ast',type:'Assignment',dueTime:'',status:'Not started',priority:'Normal',estimateHours:null,points:null,earnedPoints:null,categoryId:null,details:''};
      for(const item of [
        {id:'past',title:'Old homework',dueDate:'2028-03-04'},
        {id:'soon',title:'Observing log',dueDate:'2028-03-10'},
        {id:'hidden',title:'Hidden deadline',dueDate:'2028-03-07',hiddenFromList:true},
        {id:'other',title:'Other course deadline',dueDate:'2028-03-07',courseId:'art'},
      ]) tx.objectStore('plannerItems').put({...todo,...item});
      tx.objectStore('notes').put({...common,id:'n1',title:'Telescope notes',body:'A useful observation.',courseId:'ast',topicId:null,materialId:null});
      tx.objectStore('notes').put({...common,id:'n2',title:'Timestamped marker',body:'Do not treat as a regular note.',courseId:'ast',topicId:null,materialId:null,lectureMark:'heading',updatedAt:4});
      tx.objectStore('materials').put({...common,id:'m1',name:'Scope overview.mp3',mimeType:'audio/mpeg',size:1,hash:'fixture',courseId:'ast',topicId:null,kind:'upload',url:'',category:'other',status:'active'});
    });
  });
  await page.goto(base+'#/courses/ast');
  const pane=page.getByRole('region',{name:'Up next in this course'});
  await pane.getByRole('link',{name:'Open next meeting: Telescope lab meeting'}).waitFor();
  await pane.getByRole('link',{name:'Open next deadline: Observing log'}).waitFor();
  await pane.getByText('1 overdue item in Planner',{exact:true}).waitFor();
  assert.equal(await pane.getByRole('link',{name:'Open latest note: Telescope notes'}).getAttribute('href'),'#/notes/n1');
  assert.equal(await pane.getByRole('link',{name:'Open latest audio or video: Scope overview.mp3'}).getAttribute('href'),'#/files/m1');
  assert.doesNotMatch(await pane.innerText(),/Other course deadline|Hidden deadline|Do not list this meeting|Timestamped marker/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
});
