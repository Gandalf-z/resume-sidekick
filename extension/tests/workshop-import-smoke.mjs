import assert from 'node:assert/strict';
import { mergeSidecarItems, parseSidecarImport, workshopResumeToSidecarItems } from '../workshop-import.mjs';
import { sidecarBackup } from '../../web/export.mjs';

const resume = {
  id: 'resume-001',
  title: 'Java 后端工程师 · Agent 方向',
  profile: {
    name: '张三', role: 'Java / Agent 工程师', phone: '13912345678', email: 'demo@example.com',
    location: '杭州', experience: '7 年', educationLevel: '本科', age: '29', birthday: '1997-03-09',
    gender: '男', photo: 'data:image/png;base64,private-photo', details: 'Java、Spring Boot、Agent',
  },
  sections: [
    { id: 'summary', type: 'summary', title: '个人优势', visible: true, records: [
      { id: 'summary-1', title: '', subtitle: '', period: '', body: '具备 Java 后端与 Agent 应用工程经验。\n\n能够独立完成业务系统交付。' },
    ] },
    { id: 'work', type: 'work', title: '工作经历', visible: true, records: [
      { id: 'work-1', title: '示例科技', subtitle: 'Java 工程师', period: '2022.01–2026.12', body: '负责核心服务开发。' },
    ] },
    { id: 'projects', type: 'projects', title: 'AI Agent 项目', visible: true, records: [
      { id: 'project-1', title: '智能排播 Agent', subtitle: '核心开发', period: '2026', body: '', bodyBlocks: [{ runs: [{ text: '自然语言编排节目。' }] }] },
    ] },
    { id: 'hidden', type: 'projects', title: '隐藏项目', visible: false, records: [
      { id: 'hidden-1', title: '不应导入', body: '隐藏内容' },
    ] },
  ],
};

const items = workshopResumeToSidecarItems(resume);
assert.equal(items.length, 11);
const profileItem = label => items.find(item => item.group === 'basic' && item.title === label);
assert.equal(profileItem('姓名').fields['值'], '张三');
assert.equal(profileItem('姓名').fields['字段'], '姓名');
assert.equal(profileItem('工作年限').short, '7 年');
assert.equal(profileItem('手机号').short, '13912345678');
assert.equal(profileItem('所在城市').short, '杭州');
assert.equal(profileItem('年龄'), undefined);
assert.equal(profileItem('出生日期'), undefined);
assert.equal(profileItem('性别'), undefined);
assert.equal(profileItem('照片'), undefined);
const summaryItem = items.find(item => item.source?.sectionId === 'summary');
assert.equal(summaryItem.group, 'custom');
assert.equal(summaryItem.long, '具备 Java 后端与 Agent 应用工程经验。\n\n能够独立完成业务系统交付。');
const workItem = items.find(item => item.group === 'work');
assert.equal(workItem.fields['公司名称'], '示例科技');
assert.equal(workItem.fields['工作内容'], '负责核心服务开发。');
const aiItem = items.find(item => item.group === 'ai');
assert.equal(aiItem.long, '自然语言编排节目。');
assert.equal(aiItem.id, workshopResumeToSidecarItems(resume).find(item => item.group === 'ai').id, 'imports must have stable IDs');

const single = parseSidecarImport({ version: 1, resume });
assert.equal(single.sourceType, 'workshop');
assert.deepEqual(single.workshopResumeIds, ['resume-001']);
assert.equal(single.items.length, 11);

const existing = [
  { id: single.items[0].id, title: '旧版基本信息', favorite: true, source: { type: 'resume-workshop', resumeId: 'resume-001' } },
  { id: 'workshop:resume-001:profile:removed', title: '已删除资料', source: { type: 'resume-workshop', resumeId: 'resume-001' } },
  { id: 'workshop:resume-999:profile:name', title: '另一份简历', source: { type: 'resume-workshop', resumeId: 'resume-999' } },
  { id: 'manual-1', title: '手工资料' },
];
const merged = mergeSidecarItems(existing, single);
assert.equal(merged.added, 10);
assert.equal(merged.updated, 1);
assert.equal(merged.removed, 1);
assert.equal(merged.items.length, 13);
assert.equal(merged.items.find(item => item.id === single.items[0].id).favorite, true, 'favorites must survive updates');
assert(merged.items.some(item => item.id === 'workshop:resume-999:profile:name'), 'other resumes must remain');
assert(merged.items.some(item => item.id === 'manual-1'), 'manual cards must remain');
assert.equal(merged.items.some(item => item.id === 'workshop:resume-001:profile:removed'), false, 'stale cards from this resume must be removed');
const repeated = mergeSidecarItems(merged.items, single);
assert.equal(repeated.added, 0, 're-import must not create duplicates');
assert.equal(repeated.updated, 11);
assert.equal(repeated.removed, 0);
assert.equal(repeated.items.length, 13);

const multi = parseSidecarImport({ version: 1, active: 'resume-001', resumes: [resume, { ...resume, id: 'resume-002', title: '第二份简历' }] });
assert.equal(multi.items.length, 22);
assert.deepEqual(multi.workshopResumeIds, ['resume-001', 'resume-002']);

const native = parseSidecarImport({ resumeSidecarItems: [{ id: 'old-1', title: '旧插件资料' }], resumeSidecarLastUsed: { 'old-1': '2026-12-11' } });
assert.equal(native.sourceType, 'sidecar');
assert.equal(native.items[0].title, '旧插件资料');
assert.equal(native.lastUsed['old-1'], '2026-12-11');
assert.deepEqual(parseSidecarImport([{ id: 'array-1' }]).items, [{ id: 'array-1' }]);
const directExport = sidecarBackup(resume);
assert.equal(directExport.format, 'resume-sidekick-workshop');
assert.equal(directExport.resume.profile.photo, '');
assert.equal(directExport.resume.source, null);
assert.equal(parseSidecarImport(directExport).items.length, 11, 'web export must import directly into the sidebar');

assert.throws(() => parseSidecarImport({ version: 1, resume: { id: 'broken' } }), /No Resume Workshop resume found/);
assert.throws(() => workshopResumeToSidecarItems({ id: 'broken' }), /Invalid Resume Workshop resume/);
console.log('PASS: Resume Workshop to browser sidebar import and safe merge (45 assertions)');
