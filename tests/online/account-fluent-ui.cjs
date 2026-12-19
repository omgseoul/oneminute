const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), {chromium} = require('playwright');
const source = fs.readFileSync('tests/notification-bot-ui.cjs', 'utf8');
// Reuse the existing synthetic account/RPC fixture without needing its legacy image.
const fixture = vm.runInNewContext(source.slice(0, source.indexOf('(async()=>'))
  .replace(/const legacyButler=.*?;\n/, "const legacyButler='';\n") + 'fixture;', {require, process, __dirname: path.resolve('tests')});
const extra = `
__config.employees.forEach((e,i)=>{e.display_name=['변지훈','정준하','신옥재','니완','가꾸꾸','전체목록직원'][i];e.login_id='employee'+i;e.job_title=i===0?'평일 오전':i===4?'놀기':'';e.profile_image=['avatar-animal-bear.webp','avatar-animal-shiba.webp','avatar-animal-rabbit.webp','avatar-animal-otter.webp','avatar-animal-penguin.webp','avatar-animal-bear.webp'][i];});
__config.administrators[0].login_id='admin';__bots[0].display_name='매니저';
window.omgPropertySelector.mountPropertySingle=async o=>{o.host.innerHTML='<div class="property-picker"><button type="button" class="property-picker-button">One Minute ⌄</button></div>';window.changeTestProperty=o.onChange;return {properties:[{property_id:pid},{property_id:pid2}],setItems(){}};};
window.omgWorkConfig.load=async(token,property)=>{__calls.push({name:'loadConfig',property});return __config;};
window.omgWorkConfig.saveEmployees=async(token,rows,property)=>{__calls.push({name:'saveEmployees',rows,property});__config.employees=rows.map((r,i)=>({...r,employee_id:r.employee_id||'new'+i}));return __config;};
window.omgWorkConfig.saveAdministrators=async(token,rows,property)=>{__calls.push({name:'saveAdministrators',rows,property});__config.administrators=rows.map(r=>({...r,is_current:true}));return __config;};
window.omgWorkConfig.saveEmployeeAttendanceSettings=async()=>({settings:[]});
window.omgWorkConfig.saveAttendanceWarnings=async()=>({rules:[]});
window.omgWorkConfig.deleteEmployee=async(token,id)=>{__calls.push({name:'deleteEmployee',id});return __config;};
const baseRpc=omgSupabase.rpc;omgSupabase.rpc=async(name,args)=>{if(name==='employee_cleaning_config')return {data:{ok:true,properties:[]}};return baseRpc(name,args);};
`;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const width of [320,390,768]){
   const page=await browser.newPage({viewport:{width,height:844}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(url.pathname.includes('/functions/v1/bot-briefing'))return route.fulfill({json:{ok:true,settings:{enabled:false,start_kind:'time',end_kind:'time',start_time:'19:00',end_time:'09:00',notify_kind:'time',notify_time:'09:00',notify_targets:[],prompt:'업무 요약'},employees:[],properties:[],shared_owners:[],provider_ready:false}});
    if(url.origin!=='https://account.test')return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    if(file==='supabase-client.js')return route.fulfill({contentType:'application/javascript',body:fixture+extra});
    if(['guest-support-client.js','property-selector.js','work-config.js','warning-targets.js'].includes(file))return route.fulfill({contentType:'application/javascript',body:''});
    if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
    return route.fulfill({status:204,body:''});
   });
   await page.goto('https://account.test/staff-management.html');
   await page.locator('#staffForm:not([inert])').waitFor();await page.locator('.bot-settings-card').waitFor();
   const cards=page.locator('.employee-account:visible,.bot-settings-card:visible');
   assert.equal(await cards.count(),6,'five employees and bot occupy six tiles');
   const boxes=await cards.evaluateAll(xs=>xs.map(e=>e.getBoundingClientRect().toJSON()));
   for(let i=0;i<6;i+=2){assert.equal(boxes[i].y,boxes[i+1].y);assert(boxes[i].right<=boxes[i+1].x);}
   assert.equal(await page.locator('.property-header').evaluate(e=>e.getBoundingClientRect().height),49.5);
   assert.equal(await page.locator('.property-bottom a').count(),4);assert.equal(await page.locator('.property-bottom button').count(),1);
   assert(await page.locator('#adminAccountPanel').isHidden());
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(width===390)await page.screenshot({path:'/tmp/oms-account-profile-grid.png',fullPage:true});
   const first=page.locator('.employee-account').first();
   const nameBox=await first.locator('.employee-summary-name').boundingBox();await page.mouse.click(nameBox.x+nameBox.width/2,nameBox.y+nameBox.height/2);assert(await first.locator('.employee-fields').isVisible());
   assert.equal(Math.round((await first.boundingBox()).width),Math.round(await page.locator('.employee-list-shell').evaluate(e=>e.getBoundingClientRect().width)),'expanded editor spans both columns');
   await first.locator('.profile-change').click();assert(await page.locator('#profileModal').isVisible());
   await page.locator('#profileClose').click();await page.waitForFunction(()=>document.getElementById('profileModal').hidden);
   await first.locator('.account-name').fill('변지훈 수정');await first.locator('.employee-save').click();
   await page.waitForFunction(()=>document.getElementById('message').textContent.includes('저장했습니다'));
   assert.equal(await page.evaluate(()=>__calls.find(c=>c.name==='saveEmployees').rows[0].display_name),'변지훈 수정');
   await page.locator('#employeeSearchToggle').click();await page.locator('#employeeSearchInput').fill('전체목록직원');
   assert.equal(await page.locator('.employee-account:visible').count(),1,'search includes employees beyond first five');assert(await page.locator('#botSettingsHost').isHidden());
   await page.locator('#employeeSearchInput').fill('매니저');assert.equal(await page.locator('.employee-account:visible').count(),0);assert(await page.locator('.bot-settings-card').isVisible());
   await page.locator('#employeeSearchInput').fill('없는이름');assert(await page.locator('#employeeSearchEmpty').isVisible());
   await page.locator('#employeeSearchToggle').click();assert.equal(await cards.count(),6);
   await page.locator('.bot-settings-card .employee-toggle').click();assert(await page.locator('.bot-settings-fields').isVisible());
   await page.locator('.bot-name').fill('매니저 수정');await page.locator('.bot-save').click();await page.waitForFunction(()=>document.querySelector('.bot-settings-actions [role=status]').textContent.includes('저장했습니다'));
   assert.equal(await page.evaluate(()=>__calls.filter(c=>c.name==='notification_bot_settings'&&c.args.p_action==='save').at(-1).args.p_data.display_name),'매니저 수정');
   await page.locator('.bot-settings-card .employee-toggle').click();
   await page.getByRole('button',{name:'관리자 계정 펼치기',exact:true}).click();assert(await page.locator('#adminAccounts').isVisible());
   await page.locator('.admin-name').fill('관리자 수정');await page.locator('#saveButton').click();await page.waitForFunction(()=>__calls.some(c=>c.name==='saveAdministrators'));
   assert.equal(await page.evaluate(()=>__calls.find(c=>c.name==='saveAdministrators').rows[0].display_name),'관리자 수정');
   await page.getByRole('button',{name:'관리자 계정 접기',exact:true}).click();
   await page.locator('#addEmployee').click();const added=page.locator('.employee-account').last();assert(await added.locator('.employee-fields').isVisible());
   await added.locator('.employee-menu-toggle').click();await added.locator('.employee-delete').click();assert.equal(await page.locator('.employee-account').count(),6);
   await page.locator('#propertyMoreButton').click();assert(await page.locator('#propertyMore').isVisible());assert.equal(await page.locator('#propertyMore a[aria-current]').getAttribute('href'),'staff-management.html');await page.locator('#propertyMoreClose').click();
   await page.evaluate(()=>changeTestProperty('22222222-2222-4222-8222-222222222222'));await page.locator('.bot-settings-card').waitFor();
   assert.match(await page.locator('#employeeMore').getAttribute('href'),/property=22222222/);
   await page.locator('#employeeMore').click();await page.locator('#staffForm:not([inert])').waitFor();
   assert.equal(await page.locator('.employee-account:visible').count(),6);assert(await page.locator('.account-management').isHidden());
   const avatarSize=e=>[e.getBoundingClientRect().width,e.getBoundingClientRect().height];
   assert.deepEqual(await page.locator('.bot-settings-card .profile-preview').evaluate(avatarSize),await page.locator('.employee-account .profile-preview').first().evaluate(avatarSize),'bot and employee avatars share dimensions in the full list');
   await page.evaluate(()=>{document.documentElement.classList.add('oms-native');for(const e of document.querySelectorAll('.employee-summary-name'))e.style.fontSize='18px';});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'large text and native safe areas do not overflow');
   assert.deepEqual(errors,[]);console.log('PASS account profile grid',width,'expand, profile, employee/admin/bot saves, search, add/cancel, navigation and property context');await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
