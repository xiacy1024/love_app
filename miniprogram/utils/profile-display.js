const EDUCATION_TEXT = {
    1: '高中及以下',
    2: '大专',
    3: '本科',
    4: '硕士',
    5: '博士'
};

const INCOME_TEXT = {
    1: '5k 以下',
    2: '5k-10k',
    3: '10k-20k',
    4: '20k-50k',
    5: '50k 以上'
};

function calcAge(birthday) {
    if (!birthday) return -1;
    const parts = birthday.split('-');
    if (parts.length < 3) return -1;
    const year = Number(parts[0]);
    if (!year) return -1;
    const now = new Date();
    let age = now.getFullYear() - year;
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) {
        age -= 1;
    }
    return age >= 0 && age < 120 ? age : -1;
};

function decorateProfile(raw) {
  const age = calcAge(raw.birthday);
  return Object.assign({}, raw, {
      ageText: age >= 0 ? age + ' 岁' : '保密',
      genderText: raw.gender === 1 ? '男' : (raw.gender === 2 ? '女' : '保密'),
      educationText: EDUCATION_TEXT[raw.education] || '未填写',
      incomeText: INCOME_TEXT[String(raw.income)] || '未填写',
      isVip: !!raw.vip && raw.vip !== '0',
      matchText: typeof raw.recommend_score === 'number' ? Math.round(raw.recommend_score * 100) + '%' : '0%',
      initial: (raw.name || '?').slice(0, 1)
  });
}

module.exports = {
  EDUCATION_TEXT: EDUCATION_TEXT,
  INCOME_TEXT: INCOME_TEXT, 
  calcAge: calcAge,
  decorateProfile: decorateProfile
}