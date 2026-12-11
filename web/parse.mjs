import { createRecord, createResume, createSection, normalizeCjkCompatibility } from './model.mjs';
import { projectLabel } from './rich-text.mjs';
import { assignProfileDetails } from './profile.mjs';

const headings = [
  ['basic', /^(基本信息|个人信息|个人资料|联系方式|Contact|Personal information)$/i],
  ['summary', /^(个人简介|个人总结|个人优势|自我评价|求职目标|职业概述|个人概述|Profile|Summary|Professional summary)$/i],
  ['skills', /^(专业技能|技能清单|技能特长|技能|技术栈|核心技能|Skills|Technical skills)$/i],
  ['work', /^(工作经历|工作经验|职业经历|任职经历|工作履历|实习经历|Experience|Work experience|Employment)$/i],
  ['projects', /^(项目经历|项目经验|项目实践|项目履历|AI项目|AI项目经历|AI应用项目|AI应用项目经历|Projects|Project experience)$/i],
  ['education', /^(教育经历|教育背景|教育|学历|Education)$/i],
  ['awards', /^(荣誉奖项|获奖经历|证书|荣誉与证书|资格证书|Awards|Certifications)$/i],
  ['custom', /^(其他|其他信息|语言能力|兴趣爱好|作品集|Languages|Other|Interests|Portfolio)$/i],
];
const date = '(?:19|20)\\d{2}\\s*(?:年|[./-])\\s*(?:1[0-2]|0?[1-9])\\s*月?';
const yearOnly = '(?:19|20)\\d{2}年?';
export const periodPattern = new RegExp(`(${date}|${yearOnly})\\s*(?:[-−–—~～]|至|到)\\s*(${date}|${yearOnly}|至今|今|现在|Present)`, 'i');
const bulletPattern = /^[•●▪◦‧·・◆▸] *|^[-–] +/u;
const listStart = /^(?:[•●▪◦‧·・◆▸]|[-–]\s|\d+[.、)）]\s*|[一二三四五六七八九十]+、)/u;
const labeledLine = /^(?:项目\s*[一二三四五六七八九十\d]+\s*[:：]|[^\s，。；,;:：]{1,24}\s*[:：])(?!\/\/)/;
const rolePattern = /(?:工程师|开发|主管|经理|顾问|设计师|实习生|研究员|教师|专员|负责人|本科|硕士|博士|大专|学院|Engineer|Developer|Manager|Consultant|Designer|Bachelor|Master|Intern)/i;
const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const phonePattern = /(?<!\d)(?:\+?86[ -]?)?1[3-9](?:[ -]?\d){9}(?!\d)|(?:\+\d{1,3}[ -])?\(?\d{3}\)?[ -]\d{3}[ -]\d{4}(?!\d)/;
const urlPattern = /(?:https?:\/\/|www\.|(?:github|gitlab|gitee)\.com\/)[^\s|，；。›]+/i;
const simplifiedRadicals = { '⻓': '长', '⻔': '门', '⻜': '飞', '⻚': '页' };

export function cleanText(text) {
  // Normalize Kangxi/compatibility glyphs without converting meaningful full-width punctuation.
  const mapped = text.replace(/[⻓⻔⻜⻚]/gu, character => simplifiedRadicals[character] || character);
  return normalizeCjkCompatibility(mapped)
    .replace(/[\u0000\u00ad\u200b\u200e\u200f\ufeff\ue000-\uf8ff]/gu, '')
    .replace(/[\u00a0\u3000]/gu, ' ').trim();
}

export function pageLines(items, viewport, pageNumber) {
  const spans = items.flatMap(item => {
    if (!item.str?.trim()) return [];
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    return [{ x, y, w: Math.abs(item.width * viewport.scale), h: item.height, raw: item.str }];
  }).sort((a, b) => a.y - b.y || a.x - b.x);

  const rows = [];
  for (const span of spans) {
    const row = rows.at(-1);
    if (row && Math.abs(span.y - row.y) <= 4.6) row.spans.push(span);
    else rows.push({ y: span.y, spans: [span] });
  }

  return rows.flatMap(({ y, spans }) => {
    spans.sort((a, b) => a.x - b.x);
    let line = '';
    let prev;
    for (const span of spans) {
      const gap = prev ? span.x - prev.x - prev.w : 0;
      if (prev) {
        if (gap > 18) line += '  ';
        else if (gap > 1.8 || /\s$/.test(prev.raw) || /^\s/.test(span.raw)) line += ' ';
      }
      line += span.raw.trim();
      prev = span;
    }
    const text = cleanText(line);
    if (!text || /^(?:第\s*\d+\s*页(?:\s*\/\s*共?\s*\d+\s*页?)?|\d+\s*\/\s*\d+|[-—–]?\s*\d+\s*[-—–]?)$/.test(text)
      && (y > viewport.height - 30 || y < 28)) return [];
    return [{
      text, y, x: spans[0].x, end: prev.x + prev.w, right: viewport.width - spans[0].x,
      height: Math.max(...spans.map(span => span.h)), page: pageNumber,
    }];
  });
}

function sectionHeading(text) {
  const title = text.replace(bulletPattern, '').replace(/\s*[:：]\s*$/, '').trim();
  const candidate = /[\p{Script=Han}]/u.test(title) ? title.replace(/\s/g, '') : title;
  const heading = headings.find(([, pattern]) => pattern.test(candidate));
  return heading ? { type: heading[0], title } : null;
}

function sourceText(lines) {
  return lines.map(line => line.text).join('\n');
}

function inlineDate(text) {
  const normalized = text.replace(/(?<=\d) (?=\d(?:\d*\s*[.年月/]|\d{2}\b))/g, '');
  const match = normalized.match(periodPattern);
  if (!match) return null;
  const title = normalized.slice(0, match.index).trim();
  const remainder = normalized.slice(match.index + match[0].length).trim();
  return { title, period: match[0], remainder };
}

function prettyBody(lines, type) {
  const paragraphs = [];
  for (const [index, line] of lines.entries()) {
    const text = line.text.replace(bulletPattern, '');
    const prev = lines[index - 1];
    const englishJoin = /[A-Za-z0-9]$/.test(prev?.text ?? '') && /^[A-Za-z0-9]/.test(text) ? ' ' : '';
    const gap = line.y - (prev?.y ?? 0);
    const wraps = prev && prev.right - prev.end < 43 && !/[。！？.!?；;：:]$/.test(prev.text) &&
      !listStart.test(line.text) && !labeledLine.test(text) && !inlineDate(text) &&
      (prev.page !== line.page || gap < 1.62 * Math.max(line.height, prev.height, 8));
    if (wraps && type !== 'skills') paragraphs[paragraphs.length - 1] += englishJoin + text;
    else paragraphs.push(text);
  }
  return paragraphs.join('\n');
}

function findProfile(lines, resume) {
  if (!lines.length) return;
  const text = sourceText(lines);
  const profile = resume.profile;
  const namedLine = lines.find(line => /^(?:姓名|Name)\s*[:：]/i.test(line.text));
  const first = lines.find(line => !/^(?:个人简历|求职简历|简历|Resume|Curriculum vitae)$/i.test(line.text));
  profile.name = namedLine?.text.replace(/^(?:姓名|Name)\s*[:：]\s*/i, '') ??
    (first && (/^[\p{Script=Han}·]{2,6}$/u.test(first.text) || /^[A-Z][a-z]+(?:[ -][A-Z][a-z.'-]+){1,3}$/.test(first.text)) &&
      !/(?:工程师|应聘|开发|简历)/.test(first.text) ? first.text : '');
  profile.phone = text.match(phonePattern)?.[0] ?? '';
  profile.email = text.match(emailPattern)?.[0] ?? '';
  const links = text.split(/\r?\n/).flatMap(line => line.match(new RegExp(urlPattern.source, 'gi')) ?? []);
  profile.website = links.find(link => /(?:github\.com|gitee\.com|gitlab\.com)\//i.test(link)) ?? links[0] ?? '';
  if (links.length > 1) profile.portfolio = links.find(link => link !== profile.website) ?? '';
  const extras = [];
  for (const { text: raw } of lines) {
    if (raw === profile.name || raw === namedLine?.text || /^(?:个人简历|求职简历|简历|Resume|Curriculum vitae)$/i.test(raw)) continue;
    const hasContact = emailPattern.test(raw) || phonePattern.test(raw);
    const portfolio = raw.match(/(?:作品集|作品集链接)\s*[:：]\s*((?:https?:\/\/|www\.)[^\s|，；。]+)/i)?.[1];
    if (portfolio) {
      profile.portfolio = portfolio;
      if (profile.website === portfolio) profile.website = links.find(link => link !== portfolio) ?? '';
    }
    const line = raw.replace(emailPattern, '').replace(phonePattern, '').replace(new RegExp(urlPattern.source, 'gi'), '')
      .replace(/(?:手机(?:号码)?|电话|邮箱|电子邮件|GitHub|个人主页|个人网站|网站|作品集(?:链接)?|链接|Phone|Email)\s*[:：]\s*/gi, '');
    const slashMetadata = /\s\/\s/.test(raw) && (hasContact || urlPattern.test(raw) || /(?:本科|硕士|博士|工作经验|研发经验)/.test(raw));
    const separated = slashMetadata ? line.replace(/(?<=\s)\/(?=\s)/g, '|') : line;
    const parts = separated.split(/[|｜]| {2,}/)
      .map(value => value.trim()).filter(value => value && value !== '/');
    for (const part of parts) {
      if (assignProfileDetails(profile, part)) continue;
      if (!profile.role && (rolePattern.test(part) || /^(?:目标岗位|求职意向|期望职位|期望岗位|岗位)\s*[:：]/.test(part))) {
        profile.role = part.replace(/^(?:目标岗位|求职意向|期望职位|期望岗位|岗位)\s*[:：]\s*/, '');
      } else if (!profile.location && (hasContact && /^[\p{Script=Han}]{2,6}$/u.test(part) || slashMetadata && /^[\p{Script=Han}]{2,4}$/u.test(part) && !/(学院|大学)$/.test(part) || /^(?:城市|现居地|现居城市|地点)\s*[:：]/.test(part))) {
        profile.location = part.replace(/^(?:城市|现居地|现居城市|地点)\s*[:：]\s*/, '');
      } else if (part !== profile.location) {
        extras.push(part);
      }
    }
  }
  for (const field of ['website', 'portfolio']) {
    if (/^(?:github|gitlab|gitee)\.com\//i.test(profile[field])) profile[field] = 'https://' + profile[field];
  }
  profile.details = extras.join(' · ');
}

function structuredRecords(lines, type, pageStarts) {
  const records = [];
  let current = { body: [] };
  const commit = () => {
    if (!current.title && !current.body.length) return;
    records.push(createRecord({ ...current, body: prettyBody(current.body, type) }));
  };
  for (const [index, line] of lines.entries()) {
    const dated = inlineDate(line.text);
    const next = lines[index + 1];
    const alignedHeading = next && next.page === line.page && Math.abs(next.y - line.y) < 28 &&
      rolePattern.test(next.text) && !labeledLine.test(next.text) && next.text.length < 58;
    if (dated?.title && dated.title.length <= 65 && !labeledLine.test(dated.title) && !listStart.test(line.text)
        && !/[。；！？]/.test(dated.title)) {
      commit();
      current = { title: dated.title, period: dated.period, subtitle: dated.remainder, body: [], pageBreakBefore: pageStarts.has(line) };
    } else if (type === 'work' && pageStarts.has(line) && projectLabel.test(line.text) && current.body.length) {
      commit();
      current = { body: [line], pageBreakBefore: true };
    } else if (type === 'projects' && line.text.length < 95 && !listStart.test(line.text) && !labeledLine.test(line.text)
        && (alignedHeading || / {2,}(?:AI |后端|前端|项目)/.test(line.text))) {
      commit();
      const [title, ...metadata] = line.text.split(/ {2,}/);
      current = { title, subtitle: metadata.join(' · '), body: [] };
    } else if (current.title && !current.body.length && !current.subtitle && line.text.length < 60 &&
        !labeledLine.test(line.text) && !listStart.test(line.text) && rolePattern.test(line.text)) {
      current.subtitle = line.text.replace(/ {2,}/g, ' · ');
    } else if (current.title && !current.body.length && current.subtitle && type === 'work'
        && (line.x > 360 && line.text.length < 10 && /^[\p{Script=Han}]+$/u.test(line.text))) {
      current.subtitle += ' · ' + line.text;
    } else {
      current.body.push(line);
    }
  }
  commit();
  return records;
}

export function parseResume(lines, fileName = '导入的简历') {
  const resume = createResume(fileName.replace(/\.pdf$/i, ''));
  const pageStarts = new Set(lines.filter((line, index) => index > 0 && line.page !== lines[index - 1].page));
  const header = [];
  const groups = [];
  let current;
  for (const line of lines) {
    // A colon-suffixed “其他” in a work entry is typically an internal note label.
    const workNote = current?.type === 'work' && /^其\s*他\s*[:：]$/.test(line.text);
    const heading = workNote ? null : sectionHeading(line.text);
    if (heading) {
      if (heading.type === 'basic' && !groups.length) continue;
      current = { type: heading.type === 'basic' ? 'custom' : heading.type, title: heading.title, pageBreakBefore: pageStarts.has(line), lines: [] };
      groups.push(current);
    } else {
      (current?.lines ?? header).push(line);
    }
  }
  if (groups.length) findProfile(header, resume);
  for (const { type, title, lines: body, pageBreakBefore } of groups) {
    if (!body.length) continue;
    const records = ['work', 'education', 'projects'].includes(type)
      ? structuredRecords(body, type, pageStarts)
      : [createRecord({ body: prettyBody(body, type) })];
    if (pageBreakBefore && records[0]) records[0].pageBreakBefore = true;
    resume.sections.push(createSection(type, { title, records }));
  }
  if (!resume.sections.length && lines.length) {
    resume.sections.push(createSection('custom', {
      title: '导入内容', records: [createRecord({ body: prettyBody(lines, 'custom') })],
    }));
  }
  return resume;
}

export function parsePastedText(text, fileName) {
  return parseResume(text.split(/\r?\n/).flatMap((raw, index) => {
    const line = cleanText(raw);
    return line ? [{ text: line, y: index * 25, height: 10, x: 0, right: Infinity, end: 0, page: 1 }] : [];
  }), fileName);
}
