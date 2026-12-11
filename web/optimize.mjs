import { visibleRecords } from './model.mjs';
import { periodPattern } from './parse.mjs';
import { projectLabel as projectTitle } from './rich-text.mjs';

const skills = [
  ['Java', /\bJava\b/i], ['Python', /\bPython\b/i], ['Go', /\b(?:Golang|Go)\b/i],
  ['Spring Boot', /\bSpring\s*Boot\b/i], ['Spring Cloud', /\bSpring\s*Cloud\b/i],
  ['MyBatis', /\bMyBatis\b/i], ['MySQL', /\bMySQL\b/i], ['PostgreSQL', /\bPostgreSQL\b/i],
  ['Redis', /\bRedis\b/i], ['Elasticsearch', /\b(?:Elasticsearch|Elastic\s*Search)\b/i],
  ['Kafka', /\bKafka\b/i], ['Docker', /\bDocker\b/i], ['Kubernetes', /\b(?:Kubernetes|K8s)\b/i],
  ['分布式系统', /分布式/], ['微服务', /微服务|microservices?/i], ['高并发', /高并发/], ['性能优化', /性能优化/],
  ['React', /\bReact\b/i], ['TypeScript', /\bTypeScript\b/i], ['Git', /\bGit\b/i],
  ['FastAPI', /\bFastAPI\b/i], ['RAG', /\bRAG\b|检索增强/], ['Agent', /\bagents?\b|智能体/i],
  ['LLM', /\bLLMs?\b|大语言模型|大模型/i], ['LangChain', /\bLangChain\b/i],
  ['LangGraph', /\bLangGraph\b/i], ['MCP', /\bMCP\b/i],
  ['工具调用', /工具调用|tool calling|function calling/i], ['结构化输出', /结构化输出|structured output/i],
  ['工作流', /工作流|workflows?/i], ['向量检索', /向量检索|向量数据库|vector (?:search|database)/i],
  ['模型评估', /模型评估|LLM (?:eval|evaluation)/i], ['FDE', /\bFDE\b|前沿部署/i],
];

const results = /(?:\d[\d,.]*\s*(?:%|％|倍|万|ms\b|毫秒|秒|分钟|小时|QPS\b|TPM\b)|上线|发布|落地|交付|减少|降低|提升|缩短|接入|平滑迁移)/i;
const projectLabel = /^(描述|背景|职责|成果|结果|技术|技术栈)\s*[:：]/;

function monthIndex(date, endOfYear = false) {
  const [year, month] = date.match(/\d+/g).map(Number);
  return year * 12 + (month ?? (endOfYear ? 12 : 1)) - 1;
}

function checkWorkPeriod(record, profile, today) {
  const period = record.period.trim();
  const match = period.match(periodPattern);
  if (!match || match[0] !== period) return '请核对任职起止时间，可填写“2022.04 – 2025.06”或“2022.04 – 至今”。';
  const [, from, to] = match;
  const start = monthIndex(from);
  const currentMonth = today.getFullYear() * 12 + today.getMonth();
  if (start > currentMonth) return '这段工作的开始时间晚于当前月份，请核对年份和月份。';
  if (!/\d/.test(to)) {
    if (/^(?:已?离职|待业)$/.test(profile.status?.trim())) return '任职时间写到“至今”，求职状态显示已离职或待业，请核对。';
    return '';
  }
  if (start > monthIndex(to, true)) return '结束时间早于开始时间，请核对起止顺序。';
  if (monthIndex(to) > currentMonth) return '结束时间晚于当前月份，请确认是否为预计日期。';
  return '';
}

function projectNumber(label) {
  if (/^\d+$/.test(label)) return Number(label);
  const digits = '零一二三四五六七八九';
  if (!label.includes('十')) return digits.indexOf(label);
  const [tens, units] = label.split('十');
  return (tens ? digits.indexOf(tens) : 1) * 10 + (units ? digits.indexOf(units) : 0);
}

export function deliveryChecks(resume, today = new Date()) {
  const issues = [];
  const profile = resume.profile;
  const profileIssue = (field, title, body) => issues.push({ sectionId: 'profile', field, title, body });
  if (!profile.name.trim()) profileIssue('name', '缺少姓名', '请填写招聘方用于联系你的姓名。');
  if (!profile.role.trim()) profileIssue('role', '缺少求职岗位', '请填写这份简历面向的岗位。');
  const phone = profile.phone.normalize('NFKC').replace(/[\s()-]/g, '');
  const email = profile.email.trim();
  if (!phone && !email) profileIssue('phone', '缺少联系方式', '请留下手机号或邮箱。');
  if (phone && (!/^\+?\d{7,15}$/.test(phone) || /^(?:\+?86)?1[3-9]/.test(phone) && !/^(?:\+?86)?1[3-9]\d{9}$/.test(phone))) {
    profileIssue('phone', '核对联系电话', '号码位数或字符格式异常，请核对原号码和区号。');
  }
  if (email && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || /@example\.(?:com|net|org)$/i.test(email))) {
    profileIssue('email', '核对联系邮箱', '邮箱格式异常或使用了示例域名，请填写可收信的地址。');
  }
  if (/大学|学院|本科|硕士|博士|离职|到岗/.test(profile.experience || '')) {
    profileIssue('experience', '工作年限混入了其他信息', '请将学校、学历、求职状态和到岗时间填写到对应字段。');
  }

  const sections = resume.sections.filter(section => section.visible && visibleRecords(section).length);
  if (!sections.length) issues.push({ title: '正文为空', body: '请添加内容或显示已有模块，再预览投递稿。', sectionId: resume.sections[0]?.id || 'profile' });
  for (const section of sections) {
    let previousProject = '';
    for (const record of visibleRecords(section)) {
      const issue = (field, title, body) => issues.push({
        sectionId: section.id, recordId: record.id, field, title, body: `「${record.title || section.title}」${body}`,
      });
      // An untitled record can continue the same employer across an imported PDF page break.
      if (record.title.trim() || record.period.trim()) previousProject = '';
      if (section.type === 'work' && (record.title.trim() || record.period.trim())) {
        const message = checkWorkPeriod(record, profile, today);
        if (message) issue('period', '核对任职时间', message);
      }
      for (const field of ['title', 'subtitle', 'body']) {
        if (/待填写|待补充|\[(?:公司名称|项目名称|填写[^\]]*)\]|【(?:公司名称|项目名称|请填写[^】]*)】/.test(record[field])) {
          issue(field, '正文里留有占位文字', '含有待填写的内容，请核对后替换。');
          break;
        }
      }
      if (!['work', 'projects'].includes(section.type)) continue;
      let reported = false;
      for (const line of record.body.split('\n')) {
        const label = line.trim().match(projectTitle)?.[1];
        if (!label) continue;
        if (!reported && previousProject && projectNumber(label) !== projectNumber(previousProject) + 1) {
          issue('body', '项目编号不连续', `从“项目${previousProject}”接到“项目${label}”，请核对编号或删去序号。`);
          reported = true;
        }
        previousProject = label;
      }
    }
  }
  return issues;
}

function revision(text) {
  const seen = new Set();
  return text.split('\n').flatMap(line => {
    const improved = line.trim().replace(/ {2,}/g, ' ').replace(/\s+([，。；：！？])/g, '$1')
      .replace(/^(?:本人|我本人)\s*(?=负责|参与|主导|协助)/, '')
      .replace(/^主要负责(?=.{5,})/, '负责')
      .replace(/的的/g, '的');
    if (!improved) return [''];
    if (improved.length > 8 && seen.has(improved)) return [];
    seen.add(improved);
    return [improved];
  }).join('\n').trim();
}

function leadWithResults(text) {
  const lines = text.split('\n');
  const boundaries = lines.flatMap((line, index) => projectTitle.test(line.trim()) ? [index] : []);
  boundaries.push(lines.length);
  for (let i = boundaries.length - 2; i >= 0; i--) {
    const start = boundaries[i] + 1;
    const end = boundaries[i + 1];
    if (!/^(?:描述|背景|职责)\s*[:：]/.test(lines[start]?.trim() || '')) continue;
    const fields = lines.slice(start, end).flatMap((line, index) => {
      const label = line.trim().match(projectLabel)?.[1];
      return label ? [{ label, index: start + index }] : [];
    });
    const outcome = fields.findIndex(field => field.label === '成果' || field.label === '结果');
    if (outcome <= 0 || !fields[outcome + 1]) continue;
    const moved = lines.splice(fields[outcome].index, fields[outcome + 1].index - fields[outcome].index);
    lines.splice(start, 0, ...moved);
  }
  return lines.join('\n');
}

export function analyzeResume(resume) {
  const sections = resume.sections.filter(section => section.visible);
  const text = [resume.profile.role, ...sections.flatMap(section =>
    section.records.flatMap(record => [record.title, record.subtitle, record.body]))].join('\n');
  const keywords = skills.filter(([, pattern]) => pattern.test(resume.jobDescription));
  const matched = keywords.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  const missing = keywords.filter(([, pattern]) => !pattern.test(text)).map(([name]) => name);
  const edits = [];
  const guidance = [];

  for (const section of sections) {
    for (const record of section.records) {
      if (!record.body.trim()) continue;
      const after = revision(record.body);
      if (after !== record.body) edits.push({
        key: 'wording', label: '整理表达', sectionId: section.id, recordId: record.id,
        title: record.title || section.title, before: record.body, after,
      });
      const withResultsFirst = ['work', 'projects'].includes(section.type) ? leadWithResults(record.body) : record.body;
      if (withResultsFirst !== record.body) edits.push({
        key: 'results-first', label: '把项目成果放到前面', sectionId: section.id, recordId: record.id,
        title: record.title || section.title, before: record.body, after: withResultsFirst,
      });
      if (['work', 'projects'].includes(section.type) && record.body.length > 70 && !results.test(record.body)) {
        guidance.push({ title: '补充可核实的成果', body: `「${record.title || section.title}」可以补充上线范围、性能变化或交付结果。使用能够在面试中说明来源的数据。`, sectionId: section.id });
      }
      if (section.type === 'summary' && record.body.length > 260) {
        guidance.push({ title: '精简个人简介', body: '调整为 3–4 句，优先保留目标岗位、主要能力与最有代表性的成果。', sectionId: section.id });
      }
      if (['work', 'projects'].includes(section.type) && record.body.split('\n').some(line => line.length > 165)) {
        guidance.push({ title: '拆分较长的描述', body: `「${record.title || section.title}」中有较长的段落，可以按技术行动、产出与结果改成分条。`, sectionId: section.id });
      }
    }
  }
  return { matched, missing, keywords: keywords.length, edits, guidance };
}
