const { IMAGE_BASE_URL, SMART_CHAT_USER_KEY } = require('../../utils/config');
const api = require('../../utils/api');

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
    const parts = String(birthday).split('-');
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
}

function fullAvatarUrl(image) {
    if (!image) return '';
    const value = String(image);
    if (/^(https?:|data:|\/)/.test(value)) return value;
    return IMAGE_BASE_URL + value;
}

function displayText(value) {
    return value === undefined || value === null || value === '' ? '未填写' : String(value);
}

function decorate(raw) {
    const item = raw || {};
    const age = item.age !== undefined && item.age !== null ? Number(item.age) : calcAge(item.birthday);
    const gender = Number(item.gender);
    const score = typeof item.recommend_score === 'number' ? Math.round(item.recommend_score * 100) + '%' : '';
    return Object.assign({}, item, {
        userId: item.id !== undefined && item.id !== null ? item.id : item.user_id,
        avatarUrl: fullAvatarUrl(item.image_url || item.avatar_url || item.avatar),
        initial: (item.name || '?').slice(0, 1),
        name: item.name || '匿名用户',
        ageText: !isNaN(age) && age >= 0 ? age + ' 岁' : '保密',
        genderText: gender === 1 ? '男' : (gender === 2 ? '女' : '保密'),
        cityText: displayText(item.current_city),
        birthdayText: displayText(item.birthday),
        educationText: EDUCATION_TEXT[item.education] || displayText(item.education),
        incomeText: INCOME_TEXT[String(item.income)] || displayText(item.income),
        jobText: displayText(item.job),
        schoolText: displayText(item.school),
        introText: displayText(item.self_intro),
        isVip: !!item.vip && item.vip !== '0' && item.vip !== 0,
        matchText: score,
        showMatch: !!score
    });
}

Page({
    data: {
        hasUser: false,
        user: null,
        tags: { personality: [], hobby: [] }
    },

    onLoad: function () {
        const raw = wx.getStorageSync(SMART_CHAT_USER_KEY);
        const userId = raw && (raw.id !== undefined && raw.id !== null ? raw.id : raw.user_id);
        if (!raw || userId === undefined || userId === null || userId === '') {
            this.setData({ hasUser: false });
            return;
        }
        const user = decorate(raw);
        this.setData({ hasUser: true, user: user });
        wx.setNavigationBarTitle({ title: user.name + '的资料' });
        this.loadTags(raw, userId);
    },

    loadTags: function (raw, userId) {
        const rawPersonality = Array.isArray(raw.personality) ? raw.personality : null;
        const rawHobby = Array.isArray(raw.hobby) ? raw.hobby : null;
        if (rawPersonality || rawHobby) {
            this.setData({
                tags: {
                    personality: rawPersonality || [],
                    hobby: rawHobby || []
                }
            });
            return;
        }
        const self = this;
        api.getUserTags(userId).then(function (data) {
            const result = data || {};
            self.setData({
                tags: {
                    personality: Array.isArray(result.personality) ? result.personality : [],
                    hobby: Array.isArray(result.hobby) ? result.hobby : []
                }
            });
        }).catch(function () {
            self.setData({ tags: { personality: [], hobby: [] } });
        });
    },

    goBack: function () {
        wx.navigateBack({
            delta: 1,
            fail: function () {
                wx.switchTab({ url: '/pages/chat/chat' });
            }
        });
    }
});
