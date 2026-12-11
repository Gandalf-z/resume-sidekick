import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { createResume, createSection, createRecord, validResume } from '../model.mjs';
import { docxResume } from '../export-docx.mjs';
import { exportFilename, markdownResume, sidecarBackup, visibleResume } from '../export.mjs';

const resume = createResume('示例/后端');
Object.assign(resume.profile, {
  name: '示例候选人', role: 'Java 工程师', website: 'https://example.test',
  phone: '18800000000', email: 'demo@example.test', salary: '内部薪资',
  rows: [['role'], ['email', 'phone', 'website']],
  photo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9uoAAAAASUVORK5CYII=',
});
resume.layout.photo = false;
resume.sections.push(
  createSection('summary', { records: [createRecord({ body: '概览文字 <script>' })] }),
  createSection('work', { visible: false, records: [createRecord({ title: '隐藏内容', body: '内部记录' })] }),
  createSection('education', { records: [createRecord()] }),
  createSection('projects', { divider: 'dashed', records: [createRecord({
    title: '检索系统', subtitle: '后端工程师', period: '2024.01 – 2026.01', pageBreakBefore: true,
    body: '• Redis 检索\n开放接口\n非法链接',
    bodyBlocks: [
      { runs: [{ text: '• ' }, { text: 'Redis', bold: true }, { text: ' 检索' }] },
      { list: 'ordered', runs: [{ text: '开放接口', italic: true, href: 'https://example.test/path?a=1&b=2' }] },
      { list: 'ordered', runs: [{ text: '非法链接', href: 'javascript:alert(1)' }] },
    ],
  })] }),
);
assert.equal(visibleResume(resume).photo, '');
assert.equal(exportFilename(resume.title, 'docx'), '示例_后端.docx');
assert.equal(exportFilename('CON', 'html'), '_CON.html');
assert.equal(exportFilename(resume.title, 'sidepanel.json'), '示例_后端.sidepanel.json');
const sidecar = sidecarBackup(resume);
assert.equal(sidecar.version, 1);
assert.equal(sidecar.format, 'resume-sidekick-workshop');
assert.equal(sidecar.resume.profile.photo, '');
assert.equal('age' in sidecar.resume.profile, false);
assert.equal('birthday' in sidecar.resume.profile, false);
assert.equal('gender' in sidecar.resume.profile, false);
assert.equal('ethnicity' in sidecar.resume.profile, false);
assert.equal('showSalary' in sidecar.resume.profile, false);
assert.equal(sidecar.resume.source, null);
assert.equal(sidecar.resume.jobDescription, '');
assert.equal(sidecar.resume.profile.salary, '内部薪资');
assert.equal(resume.profile.photo.startsWith('data:image/png'), true, 'sidecar export must not mutate the original resume');
assert.equal(validResume(sidecar.resume), true, 'sidecar JSON remains a valid Resume Workshop resume');
const markdown = markdownResume(resume);
assert.match(markdown, /^# 示例候选人/);
assert.match(markdown, /demo@example.test · 18800000000/);
assert.match(markdown, /^- \*\*Redis\*\* 检索$/m);
assert.match(markdown, /^1\. \[\*开放接口\*\]/m);
assert.match(markdown, /^2\. 非法链接$/m);
assert.doesNotMatch(markdown, /隐藏内容|内部记录|教育经历|内部薪资|<script>|javascript:/);

const asset = async path => new Response(await readFile(new URL('../' + path, import.meta.url)));
const blob = await docxResume(resume, asset);
assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
const bytes = Buffer.from(await blob.arrayBuffer());
const parts = new Map();
for (let cursor = 0; bytes.readUInt32LE(cursor) === 0x04034b50;) {
  const nameLength = bytes.readUInt16LE(cursor + 26);
  const dataStart = cursor + 30 + nameLength + bytes.readUInt16LE(cursor + 28);
  const end = dataStart + bytes.readUInt32LE(cursor + 18);
  const compressed = bytes.subarray(dataStart, end);
  const data = bytes.readUInt16LE(cursor + 8) === 8 ? inflateRawSync(compressed) : compressed;
  parts.set(bytes.subarray(cursor + 30, cursor + 30 + nameLength).toString(), data);
  cursor = end;
}
const main = parts.get('word/document.xml').toString();
const links = parts.get('word/_rels/document.xml.rels').toString();
assert.match(main, /<w:pStyle w:val="Heading1"\/>/);
assert.match(main, /<w:pageBreakBefore\/>/);
assert.match(main, /<w:numPr>/);
assert.match(main, /w:bottom w:val="dashed"/);
assert.match(main, /&lt;script&gt;/);
assert.match(links, /https:\/\/example\.test\/path\?a=1&amp;b=2/);
assert.doesNotMatch(main + links, /内部记录|内部薪资|javascript:|rPhoto/);
assert.ok(parts.has('word/numbering.xml') && parts.has('word/fonts/resume-400.odttf'));
console.log('PASS: export structure, visibility, rich text, safe links and embedded font packaging');
