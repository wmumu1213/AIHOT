// Isolated real source -> jobs -> site -> saved idea proof. No DB writes in test code.
// Build @aihot/web first; use a disposable blank 127.0.0.1 *_test cluster + Playwright Chromium.
// node --test-global-setup=tests/databases.ts --import ./tests/databases.ts --test scripts/pc-same-source.ts
// RSS is locally registered through createSource (NOT the PC public-HTTPS-only settings form).
// Provider calls go to a loopback test stub, not a real model. A single publisher does not qualify
// for the hot ranking: the real, same-item handoff is /all -> Saved -> Creative -> original item.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';

test('PC real loopback RSS -> queued analysis -> event and publication -> UI saved item -> personal idea', {timeout: 150000}, async t => {
  const db = new URL(process.env.DATABASE_URL ?? "postgres://unset/unset");
  assert.ok(db.hostname === '127.0.0.1' && !db.search && new RegExp('_f' + process.pid + '_(test|ci)$').test(db.pathname));
  const { pointModels, stub } = await import('../tests/setup.ts');
  const { pollFor } = await import('../tests/poll.ts');
  process.env.SITE_URL = 'http://127.0.0.1:0';
  for (const field of ['FEISHU_CONTENT_PUSH_ENABLED','DINGTALK_CONTENT_PUSH_ENABLED','INDEXNOW_SUBMIT_ENABLED','BAIDU_PUSH_ENABLED']) process.env[field] = 'false';
  for (const key of ['COLLECT_ENABLED','MODEL_CALLS_ENABLED']) assert.equal(process.env[key],'true');
  const marker = randomBytes(6).toString('hex');
  const sourceId = 'rss-proof-' + marker;
  const name = '停车场合成数据 ' + marker;
  const title = '合成试验：充电停车场开始排队计时 ' + marker;
  const summary = '合成试验：高峰等待记录来自测试停车场，开始排队计时。' + marker;
  const dir = '.data/pc-same-source-' + marker;
  mkdirSync(dir, {recursive:true});
  const evidence: Record<string,unknown> = {schema:'pc-same-source/v1', marker, synthetic:true, releaseApproved:false,
    cwdWebHash:createHash('sha256').update(readFileSync('apps/web/build/server/index.js')).digest('hex'),
    title, summary, sourceId, model:'local stubs only', result:'FAIL'};
  t.after(() => { writeFileSync(dir + '/proof.json', JSON.stringify(evidence,null,2) + '\n'); t.diagnostic(dir); });
  const attempted: string[] = [];
  evidence.offOrigin = attempted;
  const localOrigins = new Set<string>();
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], opts?: RequestInit) => {
    const u = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (u.protocol === "data:") return realFetch(input,opts);
    if (!localOrigins.has(u.origin)) {attempted.push(u.protocol+':'+u.origin); throw new Error('Non-fixture fetch blocked');}
    return realFetch(input,opts);
  });
  const seen: string[] = [];
  evidence.requests = seen;
  const server = http.createServer((req,res) => {
    seen.push(req.url!);
    if (req.url === '/source/'+marker) {res.writeHead(200, {'content-type':'text/html; charset=utf-8'});res.end('<html><head><title>'+title+'</title></head><body><article><h1>'+title+'</h1><p>'+summary.repeat(12)+'</p></article></body></html>');return;}
    if (req.url !== '/proof.xml') {res.writeHead(404).end();return;}
    res.writeHead(200, {'content-type':'application/rss+xml; charset=utf-8'});
    res.end('<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>' + name +
      '</title><item><title>' + title + '</title><link>' + url + '</link><guid isPermaLink="false">' + marker + '</guid><pubDate>' + new Date(Date.now()-60000).toUTCString() +
      '</pubDate><description>' + summary + '</description><content:encoded><![CDATA[<p>' + summary.repeat(10) + '</p>]]></content:encoded></item></channel></rss>');
  });
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const base = 'http://127.0.0.1:' + (server.address() as {port:number}).port;
  localOrigins.add(base);
  const url = base + '/source/' + marker;
  evidence.url = url;
  const steps:string[] = [];
  evidence.modelSteps = steps;
  const {analysisStep} = await import('../tests/analysis-steps.ts');
  const provider = await stub((n,req)=>{
    const body = JSON.parse(req.body);
    if(req.url.includes('embedding')) {
      steps.push('embedding');
      return {data:body.input.map((_:string,index:number)=>({index,embedding:Array.from({length:body.dimensions??256},(_,i)=>i===0?1:0)}))};
    }
    let step;
    try {step = analysisStep(req.body);} catch {steps.push('unknown');return {error:'unknown'};}
    const user = JSON.stringify(body.messages.at(-1));
    if (!user.includes(marker)) {steps.push('mismatched-'+step);return {error:'missing source marker'};}
    steps.push(step);
    const outputs:Record<string,unknown> = {
      prefilter:{label:'PASS',reason:'测试'},
      score:{attentionScore:98},
      understand:{itemType:'industry_event',authorRole:'principal',tags:['行业动态'],editorialJudgment:'合成测试',titleZh:title,summaryZh:summary},
      structure:{category:'parking',tags:['行业动态'],subjects:[],scope:'single',fact:{title,subject:'测试停车场',action:'开始',object:'排队计时',occurredAt:null,evidence:summary,conditions:[]}},
    };
    return {id:'stub-'+n,model:'stub',choices:[{message:{content:JSON.stringify(outputs[step])}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}};
  });
  localOrigins.add(provider.url);
  t.after(provider.close);
  pointModels(provider.url);
  const {config} = await import('@aihot/backend/config');
  const previousPrivateFetch = config.allowPrivateNetworkFetch;
  t.after(() => { config.allowPrivateNetworkFetch = previousPrivateFetch; });
  config.allowPrivateNetworkFetch = true; // Same scope as tests/rss-conditional.test.ts, only in isolated test process.
  const {installModules} = await import('@aihot/backend/modules');
  const {SERVER_MODULES} = await import('@aihot/site/modules/server');
  installModules(SERVER_MODULES);
  const {sql,closeDb} = await import('@aihot/backend/db');
  const {getBoss,stopBoss} = await import('@aihot/backend/jobs/queue');
  const {registerSourceJobs} = await import('@aihot/backend/jobs/sources');
  const {registerContentJobs} = await import('@aihot/backend/jobs/content');
  const {registerEventJobs} = await import('@aihot/backend/jobs/events');
  const {scheduleDueSources} = await import('@aihot/backend/sources/collect');
  const {createSource} = await import('@aihot/backend/admin/sources');
  t.after(async () => {await stopBoss();await closeDb();});
  assert.equal((await sql`SELECT 1 FROM sources WHERE enabled LIMIT 1`).length,0,'isolated blank test DB required');
  assert.equal((await sql`SELECT 1 FROM articles LIMIT 1`).length,0);
  const created = await createSource({id:sourceId, name, kind:'rss',config:{feedUrl:base+'/proof.xml'},tier:'T2',enabled:true}, 'local-test');
  assert.ok(created.created);
  const boss = await getBoss();
  await registerSourceJobs(boss);
  await registerContentJobs(boss);
  await registerEventJobs(boss);
  const scheduled = await scheduleDueSources();
  assert.equal(scheduled.enqueued,1);
  evidence.scheduled = scheduled;
  const read = async () => (await sql`SELECT a.id AS article_id,a.source_id,a.url,p.visibility,p.title,p.selected,p.summary,p.story_id,p.fact_id,
    st.public_id AS story_pid FROM articles a JOIN publications p ON a.id=p.article_id JOIN stories st ON p.story_id=st.id WHERE a.source_id=${sourceId}`)[0];
  const item = await pollFor(read,'RSS pipeline',36000);
  evidence.readback = item;
  const jobs = await pollFor(async () => {
    const all = await sql`SELECT name,state,output FROM pgboss.job WHERE name IN ('sources.fetch','content.analyze','events.group')`;
    return all.length === 3 && all.every(row=>row.state==='completed') ? all : false;
  },'three completed jobs',12000);
  assert.ok(jobs);
  evidence.jobs = jobs;
  assert.equal(jobs.find(j=>j.name==='sources.fetch')?.output.created,1);
  assert.equal(jobs.find(j=>j.name==='content.analyze')?.output.state,'pass');
  assert.equal(String(jobs.find(j=>j.name==='events.group')?.output.storyId),String(item.story_id));
  await stopBoss();
  t.diagnostic("pipeline readback: " + item.article_id);
  assert.equal(item.url,url);
  assert.equal(item.source_id,sourceId);
  assert.equal(item.visibility,'public');
  assert.equal(item.title,title);
  assert.ok(item.story_pid && item.fact_id);
  assert.equal(seen.filter(x=>x==='/proof.xml').length,1);assert.ok(seen.every(x=>x==='/proof.xml' || x==='/source/'+marker));
  for(const step of ['prefilter','score','structure','understand']) assert.ok(steps.includes(step),step);
  const {buildApp} = await import('../apps/api/src/app.ts');
  const app = await buildApp({web:true,originCache:true,l0Snapshots:true});
  t.after(async () => { await app.close(); });
  const origin = await app.listen({host:'127.0.0.1',port:0});
  process.env.SITE_URL = origin;
  config.siteUrl = origin;
  localOrigins.add(origin);
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); });
  evidence.browser = browser.version();
  const context = await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',serviceWorkers:'block'});
  await context.route('**/*',route=>{
    const u = new URL(route.request().url());if(u.origin===origin) return route.continue();
    attempted.push(u.origin);return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(13500);
  const {visit} = await import('../apps/web/tests/web-server.ts');
  const exe = (name:string)=>page.getByRole('button',{name,exact:true});
  const link = '/items/' + item.article_id;
  const idea = '从司机和管理员两个视角记录等候 ' + marker;
  const errors:string[] = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400) errors.push(new URL(r.url()).pathname+' '+r.status());});
  evidence.errors = errors;
  try {
    await visit(page, origin+'/all');
    await expect(page.locator('a[href="'+link+'"]').first()).toBeVisible();
    await expect(page.getByText(title,{exact:true}).first()).toBeVisible();
    await exe('收藏').first().click();
    await expect(exe('取消收藏').first()).toBeVisible();
    await page.screenshot({path:dir+'/all.png'});
    await visit(page,origin+'/creative');
    await page.getByText('我的收藏',{exact:true}).first().click();
    const leads = page.locator('#creative-leads');
    await expect(leads.getByRole('link',{name:title})).toHaveAttribute('href',link);
    await leads.getByRole('button',{name:'收集话题'}).click();
    const card = page.getByRole('listitem').filter({has:page.getByRole('heading',{name:title})});
    await card.getByRole('button',{name:'提炼灵感'}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('出处链接')).toHaveValue(link);
    const source = await dialog.getByRole('textbox',{name:/素材依据/}).inputValue();
    assert.ok(source.includes(title) && source.includes(summary));
    const body = dialog.getByLabel('选题角度、关键镜头和验证方法');
    const generated = await body.inputValue();
    assert.ok(['开场提问', '镜头设计', '拍前验证'].every(label => generated.includes(label)));
    await body.fill(idea);
    await exe('保存到本机').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await visit(page,origin+'/creative');
    const persisted = page.getByRole('listitem').filter({hasText:idea});
    await expect(persisted).toHaveCount(1);
    await expect(persisted.getByRole('link',{name:/查看出处/})).toHaveAttribute('href',link);
    await page.screenshot({path:dir+'/creative.png'});
    const [detail] = await Promise.all([context.waitForEvent('page'),persisted.getByRole('link',{name:/查看出处/}).click()]);
    await detail.waitForURL(origin+link);
    const original = detail.getByRole('link',{name:'打开原文',exact:true});
    await expect(original).toBeVisible();
    await expect(original).toHaveAttribute('href',url);
    await detail.screenshot({path:dir+'/origin.png'});
    evidence.persisted = {source,generated,idea,link,origin:url};
    assert.deepEqual(attempted,[]);
    assert.deepEqual(errors,[]);
    evidence.result = 'PASS';
  } catch(e) {
    t.diagnostic('UI route: ' + new URL(page.url()).pathname);
    throw e;
  }
});
