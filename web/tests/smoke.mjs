import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { createRecord, createResume, createSection, effectiveDivider, sectionGap, upgradeResume } from '../model.mjs';
import { analyzeResume, deliveryChecks } from '../optimize.mjs';
import { cleanText, pageLines, parsePastedText, parseResume } from '../parse.mjs';
import { replacePaperFragment } from '../preview-edit.mjs';
import { readResumePdf } from '../pdf-import.mjs';
import { ageFromBirthday, profileDemographicEntries, profileHeaderRows, profileJobEntries, profileRows } from '../profile.mjs';
import { recordBlocks, replaceBodyLines, replaceBodyText, runMarkup, sliceRuns, textFromBlocks } from '../rich-text.mjs';

const text = `测试人
13912345678 | demo@example.com | 杭州
Java 开发工程师
专业技能
Spring Boot、Redis
工作经历
示例科技有限公司 2024.04-2026.01
Java 工程师
项目一：检索服务
职责：基于 Redis 搭建查询链路
成果：降低 32% 延迟
技术：Redis
其他：
生产值班
示例数据有限公司 2020年08月 - 2024年03月
后端开发工程师
教育经历
示例大学 2016.09 - 2020.07
本科
AI 项⽬经历
Agent 工作流
AI 应⽤⼯程师
实现工具调用与结构化输出
其他
英语`;
const parsed = parsePastedText(text, '测试.pdf');
assert.equal(parsed.title, '测试');
assert.equal(parsed.profile.name, '测试人');
assert.equal(parsed.profile.role, 'Java 开发工程师');
assert.equal(parsed.profile.location, '杭州');
assert.deepEqual(parsed.sections.map(section => section.type), ['skills', 'work', 'education', 'projects', 'custom']);
assert.equal(parsed.sections[1].records.length, 2);
assert.equal(parsed.sections[1].records[0].period, '2024.04-2026.01');
assert.match(parsed.sections[1].records[0].body, /生产值班/);
assert.equal(parsed.sections[3].records[0].subtitle, 'AI 应用工程师');
assert.equal(cleanText('⻓⻔⻜⻚ ⼯作'), '长门飞页 工作');
assert.equal(cleanText('核⼼抽象'), '核心抽象');

const spans = [
  { str: '工作经历', transform: [1, 0, 0, 1, 20, 660], height: 11, width: 44 },
  { str: '示例科技有限公司', transform: [1, 0, 0, 1, 20, 645], height: 10, width: 80 },
  { str: '2024.04-202', transform: [1, 0, 0, 1, 430, 647], height: 10, width: 56 },
  { str: '6.01', transform: [1, 0, 0, 1, 486, 647], height: 10, width: 17 },
  { str: '高级Java开发工程师', transform: [1, 0, 0, 1, 20, 627], height: 10, width: 106 },
  { str: '贵阳', transform: [1, 0, 0, 1, 480, 631], height: 10, width: 20 },
  { str: '测试人', transform: [1, 0, 0, 1, 20, 800], height: 15, width: 45 },
];
const lines = pageLines(spans, { convertToViewportPoint: (x, y) => [x, 842 - y], width: 595, height: 842, scale: 1 }, 1);
const positioned = parseResume(lines);
assert.equal(positioned.profile.name, '测试人');
assert.equal(positioned.sections[0].records[0].subtitle, '高级Java开发工程师 · 贵阳');
assert.equal(positioned.sections[0].records[0].period, '2024.04-2026.01');

parsed.jobDescription = '熟悉 SpringBoot、Redis、RAG、K8s';
const review = analyzeResume(parsed);
assert.deepEqual(review.matched, ['Spring Boot', 'Redis']);
assert.deepEqual(review.missing, ['Kubernetes', 'RAG']);
const reordered = review.edits.find(edit => edit.key === 'results-first');
assert.match(reordered.after, /项目一：检索服务\n成果：降低 32% 延迟\n职责/);
assert.deepEqual(reordered.after.split('\n').sort(), reordered.before.split('\n').sort());

// PDF work entries and continuing projects can start on a fresh source page.
const pagedLines = [
  ['示例人', 'Java 工程师', '8 年 Java 研发经验 / 贵阳 / github.com/example / 本科 / 示例大学', '专业技能', 'Redis'],
  ['工作经历', '甲公司 2024.01 – 2026.12', 'Java 工程师', '项目一：检索', '职责：开发接口'],
  ['项目二：排播', '职责：开发排播'],
  ['乙公司 2021.10 – 2023.11', '后端开发工程师', '职责：集成服务'],
].flatMap((texts, page) => texts.map((text, i) => ({ text, page: page + 1, x: 40, y: 50 + i * 18, end: 400, right: 550, height: 11 })));
const paged = parseResume(pagedLines);
assert.equal(paged.profile.website, 'https://github.com/example');
assert.equal(paged.profile.location, '贵阳');
assert.equal(paged.profile.educationLevel, '本科');
assert.equal(paged.profile.experience, '8 年 Java 研发经验');
assert.equal(paged.profile.details, '示例大学');
const workRecords = paged.sections.at(-1).records;
assert.deepEqual(workRecords.map(record => record.pageBreakBefore), [true, true, true]);
assert.equal(workRecords[0].period, '2024.01 – 2026.12');
assert.equal(workRecords[0].subtitle, 'Java 工程师');
assert.match(workRecords[1].body, /^项目二：排播/);

const blank = createResume();
blank.sections.push(createSection('work', { records: [createRecord({ body: '主要负责搜索服务性能优化，平均延迟降低 23%。' })] }));
const wording = analyzeResume(blank).edits.find(edit => edit.key === 'wording');
assert.equal(wording.after, '负责搜索服务性能优化，平均延迟降低 23%。');

const delivery = createResume();
Object.assign(delivery.profile, {
  name: '示例人', role: 'Java 工程师', phone: '13812345678', email: 'user@example.com',
  experience: '8 年 · 示例大学 · 已离职', status: '已离职',
});
const currentWork = createRecord({ title: '示例科技', period: '2024年5月 至今', body: '项目一：排播\n项目三：查询' });
const oldWork = createRecord({ title: '旧公司', period: '2023.08 – 2023.02', body: '项目一：导入\n实现导入流程' });
const hiddenSection = createSection('work', { visible: false, records: [createRecord({ title: '【公司名称】' })] });
delivery.sections = [createSection('work', { records: [currentWork, oldWork] }), hiddenSection];
const checkDate = new Date(2026, 11, 11);
const issues = deliveryChecks(delivery, checkDate);
assert.deepEqual(issues.map(issue => issue.field), ['email', 'experience', 'period', 'body', 'period']);
assert.equal(issues[2].recordId, currentWork.id);
assert.match(issues[2].body, /已离职/);
assert.match(issues[4].body, /早于/);
Object.assign(delivery.profile, { email: '', experience: '8 年 Java 研发经验' });
Object.assign(currentWork, { period: '2024.05 – 2026.12', body: '项目一：排播\n项目二：查询' });
oldWork.period = '2023年至2024年';
assert.deepEqual(deliveryChecks(delivery, checkDate), []);

const fromHeader = parsePastedText([
  '示例人', '13812345678 | demo@example.com | 贵阳', '期望职位：Java 后端工程师',
  '30岁 | 男 | 9年工作经验 | 本科', '当前状态：离职,一个月内到岗',
  '意向城市：杭州、上海', '期望薪资：25–30K', '出生日期：1996年11月12日',
  'GitHub：https://github.com/example', '作品集：https://example.com/work', '工作经历', '测试内容',
].join('\n')).profile;
assert.equal(fromHeader.role, 'Java 后端工程师');
assert.equal(fromHeader.birthday, '1996-11-12');
assert.equal(fromHeader.targetLocation, '杭州、上海');
assert.equal(fromHeader.status, '离职');
assert.equal(fromHeader.availability, '一个月内到岗');
assert.equal(fromHeader.website, 'https://github.com/example');
assert.equal(fromHeader.portfolio, 'https://example.com/work');
assert.equal(fromHeader.details, '');
assert.ok(!profileJobEntries(fromHeader).some(({ value }) => value.includes('25–30K')));
assert.ok(!profileDemographicEntries(fromHeader).some(({ value }) => value === '男'));
assert.equal(ageFromBirthday('1996-11-12', new Date(2026, 10, 11)), '29');
assert.equal(ageFromBirthday('1996-11-12', new Date(2026, 10, 12)), '30');
assert.equal(ageFromBirthday('1996-02-30', new Date(2026, 10, 12)), '');
assert.equal(sectionGap(0), 0);
assert.equal(sectionGap(40), 36);
assert.equal(sectionGap(null), null);
const ordered = { ...delivery.profile, email: 'a@example.com', rows: [[], ['email', 'phone', 'email', 'unknown'], ['role']] };
assert.deepEqual(profileRows(ordered)[1].slice(0, 2), ['email', 'phone']);
assert.equal(profileRows(ordered).flat().filter(key => key === 'email').length, 1);
assert.equal(profileRows(ordered).flat().includes('unknown'), false);
assert.deepEqual(profileHeaderRows(ordered)[1].map(item => item.field), ['email', 'phone']);
assert.equal(profileHeaderRows(ordered)[2][0].field, 'role');
assert.equal(effectiveDivider('default', { divider: 'dashed' }), 'dashed');
assert.equal(effectiveDivider('none', { divider: 'solid' }), 'none');
assert.equal(effectiveDivider('invalid', {}), 'default');
const polished = createRecord({
  body: '职责：主要负责搜索\n\n成果：降低 23% 延迟',
  bodyBlocks: [
    { align: 'center', runs: [{ text: '职责：', bold: true }, { text: '主要负责搜索' }] },
    { runs: [] },
    { runs: [{ text: '成果：降低 23% 延迟', italic: true }] },
  ],
});
replaceBodyLines(polished, '职责：负责搜索\n\n成果：延迟降低 23%');
assert.equal(polished.bodyBlocks[0].align, 'center');
assert.deepEqual(polished.bodyBlocks[0].runs[0], { text: '职责：', bold: true });
assert.equal(polished.bodyBlocks[2].runs[0].italic, true);
assert.equal(textFromBlocks(polished.bodyBlocks), polished.body);

const old = {
  profile: { details: '30岁 · 男 · 9年工作经验 · 离职,月内到岗 · 其他自定义文字' },
};
upgradeResume(old);
assert.equal(old.profile.experience, '9年工作经验');
assert.equal(old.profile.showGender, true);
assert.equal(old.profile.ageDisplay, 'age');
assert.equal(old.profile.availability, '月内到岗');
assert.equal(old.profile.details, '其他自定义文字');
const structuredOld = structuredClone(old);
assert.deepEqual(upgradeResume(old), structuredOld);

const compatibilityResume = createResume('Java 后端核⼼');
compatibilityResume.profile.details = 'Graph 等核⼼抽象';
compatibilityResume.jobDescription = 'AI 应用核⼼能力';
compatibilityResume.sections.push(createSection('summary', { records: [createRecord({
  body: '理解其 Agent、Tool、Memory、Graph 等核⼼抽象。',
  bodyBlocks: [{ runs: [{ text: '理解其 Agent、Tool、Memory、Graph 等核⼼抽象。' }] }],
})] }));
compatibilityResume.source = { name: '原始简历.pdf', raw: '原始文本核⼼' };
upgradeResume(compatibilityResume);
assert.equal(compatibilityResume.title, 'Java 后端核心');
assert.equal(compatibilityResume.profile.details, 'Graph 等核心抽象');
assert.equal(compatibilityResume.jobDescription, 'AI 应用核心能力');
assert.equal(compatibilityResume.sections[0].records[0].body, '理解其 Agent、Tool、Memory、Graph 等核心抽象。');
assert.equal(compatibilityResume.sections[0].records[0].bodyBlocks[0].runs[0].text, '理解其 Agent、Tool、Memory、Graph 等核心抽象。');
assert.equal(compatibilityResume.source.raw, '原始文本核⼼');
const normalizedSnapshot = structuredClone(compatibilityResume);
assert.deepEqual(upgradeResume(compatibilityResume), normalizedSnapshot);

const rich = createRecord({
  body: '主要负责搜索，延迟降低 32%。\n第二段',
  bodyBlocks: [
    { align: 'center', list: 'ordered', runs: [{ text: '主要负责搜索，' }, { text: '延迟降低 32%', bold: true }, { text: '。' }] },
    { runs: [{ text: '第二段', italic: true }] },
  ],
});
replaceBodyText(rich, '负责搜索，延迟降低 32%。\n第二段');
assert.equal(textFromBlocks(recordBlocks(rich)), rich.body);
assert.match(runMarkup(recordBlocks(rich)[0].runs), /<strong>延迟降低 32%<\/strong>/);
assert.equal(recordBlocks(rich)[0].align, 'center');
replaceBodyText(rich, '第二段\n负责搜索，延迟降低 32%。', true);
assert.equal(recordBlocks(rich)[1].list, 'ordered');
assert.equal(runMarkup(recordBlocks(rich)[0].runs), '<em>第二段</em>');
assert.equal(runMarkup(sliceRuns([{ text: '火🔥', bold: true }, { text: '星', italic: true }], 1, 3)), '<strong>🔥</strong><em>星</em>');
assert.equal(runMarkup([{ text: '<script>', href: 'javascript:alert(1)' }]), '&lt;script&gt;');

// A visible continuation keeps the unselected prefix and suffix, including their formatting.
const splitParagraph = [
  { runs: [{ text: '第一段保持不变' }] },
  { align: 'right', list: 'ordered', runs: [{ text: '甲🔥乙', bold: true }, { text: '第二页' }, { text: '丙丁', italic: true }] },
];
const fragment = replacePaperFragment(splitParagraph, 1, 3, 6, [{ text: '修订', href: 'https://example.com/' }]);
assert.equal(textFromBlocks(fragment), '第一段保持不变\n甲🔥乙修订丙丁');
assert.equal(fragment[0], splitParagraph[0]);
assert.equal(fragment[1].align, 'right');
assert.equal(fragment[1].list, 'ordered');
assert.equal(runMarkup(fragment[1].runs), '<strong>甲🔥乙</strong><a href="https://example.com/" target="_blank" rel="noopener noreferrer">修订</a><em>丙丁</em>');
assert.equal(textFromBlocks(splitParagraph), '第一段保持不变\n甲🔥乙第二页丙丁');

const bytes = await readFile(new URL('../../extension/tests/fixtures/anonymous-resume-demo.pdf', import.meta.url));
const imported = await readResumePdf(new File([bytes], '匿名测试.pdf', { type: 'application/pdf' }));
assert.equal(imported.source.pages, 1);
assert.equal(imported.profile.email, 'demo@example.com');
assert.match(imported.source.raw, /Work Experience/);
await assert.rejects(() => readResumePdf(new File(['not a pdf'], 'broken.pdf')), /无法读取此 PDF/);
console.log('PASS: 网页简历 PDF 提取、结构识别、基本信息迁移、排版、富文本和跨页回写');
