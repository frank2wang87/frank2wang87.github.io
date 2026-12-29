import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
const context={URL};vm.createContext(context);vm.runInContext(fs.readFileSync('records.js','utf8'),context);
vm.runInContext(fs.readFileSync('content.js','utf8'),context);
const profile=fs.existsSync('profile.json')?JSON.parse(fs.readFileSync('profile.json','utf8')):{};
const optionalJson=(f,fallback)=>fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):fallback;
const index=optionalJson('patents/index.json',{files:[]});
const patents=index.files.filter(f=>fs.existsSync(f)).map(f=>JSON.parse(fs.readFileSync(f,'utf8')));
const papers=optionalJson('publications/index.json',{files:[]}).files.filter(f=>fs.existsSync(f)).map(f=>JSON.parse(fs.readFileSync(f,'utf8'))).filter(p=>p.hidden!==true);
context.patents = patents;
context.scholarPatents = profile.originalScholarPatents || [];
const patentRecords = vm.runInContext(
 "patents.filter(patent => patent.status !== 'excluded').flatMap(patent => patentDisplayRecords(patent, scholarPatents))",
 context,
);
const rows = [...papers, ...patentRecords];
context.rows=rows;
const markup=vm.runInContext('rows.sort(dateOrder).map(recordMarkup).join("")',context);
let html=fs.readFileSync('index.html','utf8');
const sectionsData=Object.fromEntries(['contact','site','interests'].map(k=>[k,optionalJson('content/'+k+'.json',null)]));
context.sectionsData=sectionsData;context.basicText=fs.existsSync('content/basic-info.md')?fs.readFileSync('content/basic-info.md','utf8'):'';
const content=vm.runInContext('mergeBasicInfo(sectionsData,basicText)',context);
context.content=content;const fragments=vm.runInContext('contentFragments(content)',context);
const replaceRegion=(tag,id,value)=>{const pattern=new RegExp(`(<${tag}[^>]*id="${id}"[^>]*>)[\\s\\S]*?(</${tag}>)`);html=html.replace(pattern,(_,a,b)=>a+value+b);};
for(const [tag,id,key] of [['header','site-header','header'],['section','about','hero'],['section','experience','experience'],['section','patents','banner'],['section','site-closing','closing'],['footer','site-footer','footer'],['p','research-description','researchDescription']])replaceRegion(tag,id,fragments[key]);
const title=[content.profile?.name,content.profile?.nameEn,'个人主页'].filter(Boolean).join(' · ');html=html.replace(/<title>.*?<\/title>/,'<title>'+title.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))+'</title>');
if(!html.includes('<!-- RECORDS:START -->'))html=html.replace(/<div id="publication-list" class="publication-list">[\s\S]*?<\/div><p class="source-note">/, '<div id="publication-list" class="publication-list"><!-- RECORDS:START --><!-- RECORDS:END --></div><p class="source-note">');
html=html.replace(/<!-- RECORDS:START -->[\s\S]*?<!-- RECORDS:END -->/,'<!-- RECORDS:START -->'+markup+'<!-- RECORDS:END -->');

const patentTotal = vm.runInContext('new Set(rows.filter(row => row.type === "patent").flatMap(patent => patentApplications(patent).map(application => application.key))).size', context);
const scholarTotal = vm.runInContext('scholarSourceCount(rows)', context);
for (const [id, count] of [
 ['record-count', papers.length + patentTotal],
 ['all-n', papers.length + patentTotal],
 ['paper-n', papers.length],
 ['scholar-n', scholarTotal],
 ['patent-n', patentTotal],
]) {
 html = html.replace(new RegExp(`(id="${id}">)[^<]*`), (_, prefix) => prefix + count);
}
const categorySummaries = vm.runInContext('PATENT_CATEGORIES.map(category => patentRegionSummary(rows.filter(row => row.type === "patent" && row.category === category)))', context);
for (const [i, summary] of categorySummaries.entries()) {
 html = html.replace(new RegExp(`(id="category-count-${i}">)[^<]*`), (_, prefix) => prefix + summary);
}
const resultLabel = vm.runInContext('researchCount(rows)', context);
html = html.replace(/(<p id="result-count"[^>]*>)[^<]*/, (_, prefix) => prefix + resultLabel);
html = html.replace('论文 + 专利同族','论文 + 各地区专利申请');
html = html.replace(/<p class="patent-help">[\s\S]*?<\/p>/g, '');
html = html.replace(/<a\b[^>]*href="patent-review\.html"[^>]*>[\s\S]*?<\/a>/g, '');
html = html.replace(/<p class="source-note">[\s\S]*?<\/p>/g, '<p class="source-note">论文来源：<a href="https://scholar.google.com/citations?user=QIy6O2EAAAAJ&amp;hl=zh-CN" target="_blank" rel="noopener">Google Scholar</a> · 专利来源：<a href="https://patents.google.com/" target="_blank" rel="noopener">Google Patents</a></p>');
// Render metrics into the published HTML as well as the browser view.
for (const [id, value] of [['citation-count', Number(profile.metrics?.citations || 0).toLocaleString('en-US')], ['h-index', profile.metrics?.hIndex ?? '—']]) {
  html = html.replace(new RegExp(`(id="${id}">)[^<]*`), (_, prefix) => prefix + value);
}
html = html.replace(/<div class="metric-note">[\s\S]*?<\/div>/g, '');
const sourceFiles=['records.js','content.js','app.js','style.css','profile.json',...fs.readdirSync('content').sort().map(f=>'content/'+f),...index.files,...optionalJson('publications/index.json',{files:[]}).files].filter(f=>fs.existsSync(f));
const digest=crypto.createHash('sha256');for(const f of sourceFiles){digest.update(f);digest.update(fs.readFileSync(f));}
const siteVersion=digest.digest('hex').slice(0,12);
html=html.replace(/<html\b[^>]*>/,`<html lang="zh-CN" data-site-version="${siteVersion}">`);
for(const asset of ['style.css','records.js','content.js','app.js'])html=html.replace(new RegExp(`((?:src|href)=")${asset.replace('.', '\\.')}[^"\\s]*(")`,'g'),(_,a,b)=>a+asset+'?v='+siteVersion+b);
const analyticsAccount = String(sectionsData.site?.goatCounterAccount ?? '').trim();
if (analyticsAccount && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(analyticsAccount)) {
  throw new Error('goatCounterAccount must be a GoatCounter account name');
}
const analyticsDashboard = analyticsAccount ? `https://${analyticsAccount}.goatcounter.com` : '';
html = html.replace(/<!-- ANALYTICS:START -->[\s\S]*?<!-- ANALYTICS:END -->\r?\n?/g, '');
if (analyticsDashboard) {
  html = html.replace('</body>', `<!-- ANALYTICS:START -->\n<script id="goatcounter-config" data-goatcounter="${analyticsDashboard}/count">\nif (new URLSearchParams(location.search).get('stats') !== '1') {\n  const tracker = document.createElement('script');\n  tracker.src = 'https://gc.zgo.at/count.js';\n  tracker.async = true;\n  tracker.dataset.goatcounter = document.currentScript.dataset.goatcounter;\n  document.body.append(tracker);\n}\n</script>\n<!-- ANALYTICS:END -->\n</body>`);
}
fs.writeFileSync('index.html',html);
fs.writeFileSync('version.json',JSON.stringify({version:siteVersion})+'\n');
console.log('Site version:',siteVersion);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const audit=JSON.parse(fs.readFileSync('patent-audit.json','utf8'));
const retainedFamilyIds=new Set(patents.map(p=>p.id));
const publicAuditRows=audit.inputAudit.filter(row=>retainedFamilyIds.has(row.family));
const publicExcluded=audit.excludedFamilies.filter(p=>retainedFamilyIds.has(p.id));
const tr=a=>`<tr><td>${esc(a.publication)}</td><td>${a.inventorNameMatched?'已确认':'待核实'}</td><td>${esc(a.verifiedStatus)}</td><td>${a.included?'合并保留':'移出默认列表'}</td><td>${esc(a.family)}</td><td><a href="${esc(a.sourceUrl)}" target="_blank" rel="noopener">核验来源 ↗</a></td></tr>`;
const excluded=publicExcluded.map(p=>`<li><strong>${esc(p.title)}</strong> · ${p.members.map(m=>`${esc(m.publication)}：${esc(m.statusLabel)}`).join('；')}</li>`).join('');
fs.writeFileSync('patent-review.html',`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,follow"><title>专利核验与去重记录 · 汪涛</title><link rel="stylesheet" href="style.css"></head><body><main class="review-page"><a href="index.html#research">← 返回个人主页</a><h1>专利核验与去重记录</h1><p>核验日期：${esc(audit.checkedAt)}。当前保留 ${publicAuditRows.length} 条公开 / 授权记录，合并为 ${patents.length} 组，默认展示 ${patents.filter(p=>p.status!=='excluded').length} 组。</p><p>${esc(audit.method)} 发明人仅核对来源姓名，不能单独证明同名人的身份。法律状态可能滞后，以各专利局官方登记为准；Pending 不等同于授权，Ceased 不代表所有国家的同族授权同时失效。</p><h2>已移出默认列表</h2><ul>${excluded}</ul><h2>逐条核验</h2><p><a href="patent-audit.json" download>下载完整核验数据 ↓</a></p><div class="review-table"><table><thead><tr><th>原始公开号</th><th>发明人姓名</th><th>来源状态</th><th>处理结果</th><th>合并组</th><th>证据</th></tr></thead><tbody>${publicAuditRows.map(tr).join('')}</tbody></table></div></main></body></html>`);
console.log(`Rendered ${rows.length} records (${patents.filter(p=>p.status!=='excluded').length} patent families); review has ${publicAuditRows.length} retained input rows.`);
const repo='https://github.com/frank2wang87/frank2wang87.github.io';
const controls=f=>`[✏️ 编辑](${repo}/edit/main/${f}) · [🗑️ 删除](${repo}/delete/main/${f})`;
const managementCell=value=>esc(Array.isArray(value)?value.join('、'):value||'').replace(/\|/g,'&#124;').replace(/\r?\n/g,'<br>');
const authorCell=value=>managementCell(value).replace(/汪涛|\bTao Wang\b|\bWang Tao\b/g,'<strong>$&</strong>');
const inventorNames=p=>[...new Set([...(p.inventors||[]),...(p.members||[]).flatMap(m=>m.inventors||[])])];
const sections=[['基本信息统一模板（个人介绍、工作起止时间和方向、教育起止时间和专业、获奖信息）','content/basic-info.md'],['Research Interests / 研究兴趣（支持添加说明）','content/interests.json'],['联系方式与链接（含 Email）','content/contact.json'],['页面其他文案','content/site.json'],['学术指标与原始导入档案','profile.json']];
const management=`# 主页内容管理\n\n[查看公开主页](https://frank2wang87.github.io/) · [返回仓库首页](${repo})${analyticsDashboard ? ` · [主页访问统计](https://frank2wang87.github.io/?stats=1#visitor-stats) · [访问统计（登录后查看）](${analyticsDashboard})` : ''}\n\n请登录 frank2wang87。下列操作通过 GitHub 编辑器执行，只有拥有本仓库写入权限的账号才能将修改保存到本站。删除按钮会先进入 GitHub 确认页面，不会直接删除。\n\n## 基本信息\n\n请优先使用下面的基本信息统一模板。姓名、自我介绍、工作、教育经历及获奖信息在基本信息统一模板填写。Research Interests 使用独立的 content/interests.json，可新增条目并填写 description 说明；Email 在 content/contact.json 的 email 字段填写。【待填写】字段不会公开展示。\n\n| 内容 | 操作 |\n| --- | --- |\n${sections.map(([name,file])=>`| ${name} | ${controls(file)} |`).join('\n')}\n\n## 论文（${papers.length} 条）\n\n删除前可直接核对作者全名单；汪涛 / Tao Wang / Wang Tao 已加粗，便于定位。\n\n| 论文 | 年份 | 作者列表 | 操作 |\n| --- | --- | --- | --- |\n${papers.map(p=>`| ${managementCell(p.title)} | ${managementCell(p.year||'—')} | ${authorCell(p.authors)} | ${controls('publications/'+p.id+'.json')} |`).join('\n')}\n\n## 专利（${patents.length} 组，含已移出记录）\n\n| 专利及代表公开号 | 发明人列表 | 方向 | 状态 | 操作 |\n| --- | --- | --- | --- | --- |\n${patents.map(p=>`| ${managementCell(p.title)}<br><code>${managementCell(p.publication)}</code> | ${authorCell(inventorNames(p))} | ${managementCell(p.category||'未分类')} | ${managementCell(p.statusLabel)} | ${controls('patents/'+p.id+'.json')} |`).join('\n')}\n\n## 添加获奖信息\n\n打开基本信息统一模板，找到 “## 获奖信息”，复制空白的 “### 获奖信息 2” 区块，填写奖项、获奖时间、颁发单位和说明。只填写奖项与时间也可以；未填写奖项的空白条目及引用中的示例不会公开。删除整个区块即可移除对应奖项。\n\n## 保存与删除\n\n- 修改后点击 **Commit changes… → Commit directly to the main branch → Commit changes**。等待 Pages 部署完成后刷新主页。\n- 删除某篇论文或某组专利，只需删除对应文件；不必再手动清理索引。页面加载时会跳过已删除文件。\n- 基本信息统一模板是中文 Markdown：替换冒号后的占位文字，个人介绍可直接写多段文字；未填写字段不公开。旧的 content/about.md、content/profile.json、content/experience.json 等分散文件已由统一模板接管；研究兴趣由 content/interests.json 独立控制。其他 JSON 文件需保留括号、引号与逗号。\n- 工作、教育经历与获奖信息在统一模板中按 ### 区块填写：可复制区块添加，删除整个区块即可移除该段经历。\n- 每组专利 JSON 的 category 字段可填写：大模型、计算机视觉、计算机体系结构、通用AI。每组使用一个主要分类，修改后网页分类会随之更新。提交历史和专利核验报告保留历史快照；删除展示资料并不清除 Git 历史。\n- 提交 main 后会自动重新生成页面正文与管理清单并发布。请在 Actions 中等待 Refresh portfolio content 和 pages build and deployment 成功，再刷新主页。\n`;
fs.writeFileSync('MANAGE.md',management);
