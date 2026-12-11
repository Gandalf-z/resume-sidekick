export const extraProfileFields = {
  experience: '工作年限', educationLevel: '最高学历', gender: '性别', ethnicity: '民族', age: '年龄', birthday: '出生日期',
  status: '当前状态', availability: '到岗时间', targetLocation: '意向城市', salary: '期望薪资', portfolio: '作品集链接',
};

const defaultRows = [
  ['role'],
  ['phone', 'email', 'location', 'website', 'portfolio'],
  ['ageDisplay', 'gender', 'ethnicity', 'experience', 'educationLevel'],
  ['status', 'availability', 'targetLocation', 'salary'],
  ['details'],
];

export function profileRows(profile) {
  const valid = new Set(defaultRows.flat());
  const seen = new Set();
  const saved = Array.isArray(profile.rows) ? profile.rows : [];
  const rows = defaultRows.map((_, index) => Array.isArray(saved[index]) ? saved[index].filter(key => {
    if (!valid.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }) : []);
  defaultRows.forEach((fields, index) => rows[index].push(...fields.filter(key => !seen.has(key))));
  return rows;
}

const aliases = {
  experience: /^(?:工作年限|工作经验|工作经验年限)\s*[:：]\s*(.+)$/,
  educationLevel: /^(?:最高学历|学历)\s*[:：]\s*(.+)$/,
  gender: /^性别\s*[:：]\s*(.+)$/,
  ethnicity: /^民族\s*[:：]\s*(.+)$/,
  age: /^年龄\s*[:：]\s*(\d{1,3})(?:\s*岁)?$/,
  birthday: /^(?:出生日期|出生年月|生日)\s*[:：]\s*(.+)$/,
  status: /^(?:当前状态|求职状态|在职状态)\s*[:：]\s*(.+)$/,
  availability: /^(?:到岗时间|到岗周期)\s*[:：]\s*(.+)$/,
  targetLocation: /^(?:意向城市|期望城市|求职城市)\s*[:：]\s*(.+)$/,
  salary: /^(?:期望薪资|薪资期望)\s*[:：]\s*(.+)$/,
  portfolio: /^(?:作品集|作品集链接)\s*[:：]\s*(.+)$/,
};

const simpleFacts = [
  ['age', /^(\d{1,3})\s*岁$/],
  ['gender', /^(男|女)$/],
  ['experience', /^((?:\d+(?:\.\d+)?|[一二三四五六七八九十]+)\s*年\s*[+＋]?\s*(?:[A-Za-z][A-Za-z0-9+#.]*\s*)?(?:工作经验|工作经历|研发经验|开发经验))$/],
  ['educationLevel', /^(博士(?:研究生)?|硕士(?:研究生)?|本科|大专|专科)$/],
  ['status', /^(在职|离职|待业|自由职业|应届毕业生|在职看机会|在职，考虑机会)$/],
  ['availability', /^((?:随时|立即|即刻|月内|(?:一个月|[一二三四五六七八九十\d]+\s*(?:天|周|个月|月))内?)到岗)$/],
];

function dateValue(value = '') {
  const match = (typeof value === 'string' ? value : '').trim().match(/^(\d{4})[年.\/-](\d{1,2})[月.\/-](\d{1,2})日?$/);
  if (!match) return '';
  const [, year, month, day] = match;
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : '';
}

export function ageFromBirthday(value, today = new Date()) {
  const date = dateValue(value);
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  const beforeBirthday = today.getMonth() + 1 < month || today.getMonth() + 1 === month && today.getDate() < day;
  const age = today.getFullYear() - year - Number(beforeBirthday);
  return age >= 0 && age <= 130 ? String(age) : '';
}

export function assignProfileFact(profile, part, { legacy = false } = {}) {
  const candidates = [...Object.entries(aliases), ...simpleFacts];
  const fact = candidates.find(([, pattern]) => pattern.test(part));
  if (!fact) return false;
  const [key, pattern] = fact;
  let value = part.match(pattern)[1].trim();
  if (key === 'birthday') value = dateValue(value);
  if (key === 'age' && Number(value) > 130) return false;
  if (!value || profile[key] && profile[key] !== value) return false;
  profile[key] = value;
  if (key === 'age' && profile.ageDisplay === 'hidden') profile.ageDisplay = 'age';
  if (key === 'gender' && legacy) profile.showGender = true;
  if (key === 'ethnicity' && legacy) profile.showEthnicity = true;
  if (key === 'salary' && legacy) profile.showSalary = true;
  return true;
}

export function assignProfileDetails(profile, part, options) {
  const bits = part.split(/[,，、]/).map(value => value.trim());
  if (bits.length > 1) {
    const draft = { ...profile };
    if (bits.every(bit => assignProfileFact(draft, bit, options))) {
      Object.assign(profile, draft);
      return true;
    }
  }
  return assignProfileFact(profile, part.trim(), options);
}

export function profileDefaults() {
  return {
    ...Object.fromEntries(Object.keys(extraProfileFields).map(key => [key, ''])),
    ageDisplay: 'hidden', showGender: false, showEthnicity: false, showSalary: false,
  };
}

export function upgradeProfile(profile) {
  const draft = { ...profileDefaults(), ...profile };
  if (typeof draft.experience !== 'string') draft.experience = '';
  // Old saves used one freeform field. Move only fragments with an unambiguous field.
  if (!Object.hasOwn(profile, 'ageDisplay') && typeof draft.details === 'string') {
    draft.details = draft.details.split(/\s+[·•]\s+/)
      .filter(part => !assignProfileDetails(draft, part, { legacy: true })).join(' · ');
  }
  return draft;
}

export function profileDemographicEntries(profile) {
  const { ageDisplay, birthday, age, showGender, showEthnicity, gender, ethnicity, experience, educationLevel } = profile;
  const calculated = ageFromBirthday(birthday);
  const manual = typeof age === 'string' && /^\d{1,3}$/.test(age) && Number(age) <= 130 ? age : '';
  const displayedAge = ageDisplay === 'age' ? calculated || manual : '';
  return [
    { value: ageDisplay === 'birthday' ? dateValue(birthday || '') : '' },
    { field: calculated ? '' : 'age', value: displayedAge, suffix: ' 岁' },
    { field: 'gender', value: showGender && gender },
    { field: 'ethnicity', value: showEthnicity && ethnicity },
    { field: 'experience', value: experience },
    { field: 'educationLevel', value: educationLevel },
  ].filter(entry => typeof entry.value === 'string' && entry.value.trim());
}

export function profileJobEntries(profile) {
  return [
    { field: 'status', value: profile.status },
    { field: 'availability', value: profile.availability },
    { field: 'targetLocation', value: profile.targetLocation, prefix: '意向城市 ' },
    { field: 'salary', value: profile.showSalary && profile.salary, prefix: '期望薪资 ' },
  ].filter(entry => typeof entry.value === 'string' && entry.value.trim());
}

export function profileHeaderRows(profile) {
  const links = ['website', 'portfolio'];
  const entries = new Map(['role', 'phone', 'email', 'location', 'details', ...links].map(field =>
    [field, { field, value: profile[field], link: links.includes(field) }]));
  for (const entry of profileDemographicEntries(profile)) {
    const key = entry.field === 'age' || !entry.field ? 'ageDisplay' : entry.field;
    entries.set(key, entry);
  }
  for (const entry of profileJobEntries(profile)) entries.set(entry.field, entry);
  const shownLinks = new Set();
  return profileRows(profile).map(row => row.flatMap(key => {
    const entry = entries.get(key);
    const value = typeof entry?.value === 'string' ? entry.value.trim() : '';
    if (!value || (entry.link && shownLinks.has(value))) return [];
    if (entry.link) shownLinks.add(value);
    return [{ ...entry, value }];
  }));
}
