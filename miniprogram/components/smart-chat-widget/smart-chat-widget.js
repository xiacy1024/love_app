const { IMAGE_BASE_URL, SMART_CHAT_ENABLED, DETAIL_USER_KEY, SMART_CHAT_DETAIL_PENDING_KEY, SMART_CHAT_DETAIL_FROM_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const authState = require('../../utils/auth-state');
const {calcAge} = require('../../utils/profile-display')

const AVATAR_COLORS = ['#e05a73', '#6c8cd5', '#4aa58c', '#d99a4e', '#9674c4', '#d46a6a'];

const BRAND = {
    name: '心动红娘',
    entrySub: '帮你牵线',
    welcome: '嗨，我是心动红娘。想找什么样的人？跟我说说，我帮你留意～',
    subtitle: '聊聊你的期待，我来帮你牵线',
    placeholder: '说说你的择偶小期待…',
    typing: '红娘正在认真想…',
    recTitle: '为你找到这些人',
    recLoading: '正在帮你物色合适的人…',
    recEmpty: '这次没找到合适的人，换个想法再试试吧',
    recError: '暂时没联系上推荐服务，稍后再试试',
    replyFallback: '我还在整理思路，我们可以换个角度再聊聊。'
};

function avatarColor(id) {
    const n = Number(id) || 0;
    return AVATAR_COLORS[Math.abs(n) % AVATAR_COLORS.length];
}

function prefText(value) {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) {
        return value.map(prefText).filter(function (text) { return !!text; }).join('、');
    }
    if (typeof value === 'object') {
        return Object.keys(value).map(function (key) {
            return key + '：' + prefText(value[key]);
        }).filter(function (text) { return !!text; }).join('，');
    }
    return String(value).trim();
}

// 把接口返回的偏好整理成弹窗可直接渲染的结构，并判断是否存在可用偏好
function buildPreferenceView(pref) {
    const fields = [
        { key: 'personality_prefered', title: '喜欢的性格', type: 'tags' },
        { key: 'personality_not_prefered', title: '不喜欢的性格', type: 'tags' },
        { key: 'hobby_prefered', title: '兴趣爱好', type: 'tags' },
        { key: 'age', title: '年龄范围', type: 'text' },
        { key: 'education', title: '学历期望', type: 'text' },
        { key: 'income', title: '收入期望', type: 'text' }
    ];
    const sections = [];
    if (pref && typeof pref === 'object' && !Array.isArray(pref)) {
        fields.forEach(function (field) {
            if (field.type === 'tags') {
                const raw = pref[field.key];
                const tags = (Array.isArray(raw) ? raw : []).map(prefText).filter(function (text) { return !!text; });
                if (tags.length) sections.push({ title: field.title, type: field.type, tags: tags, text: '' });
            } else {
                const text = prefText(pref[field.key]);
                if (text) sections.push({ title: field.title, type: field.type, tags: [], text: text });
            }
        });
    }
    return { available: sections.length > 0, sections: sections };
}


function fullAvatarUrl(image) {
    if (!image) return '';
    const value = String(image);
    if (/^(https?:|data:|\/)/.test(value)) return value;
    return IMAGE_BASE_URL + value;
}

function fallbackSmartReply(message) {
    const text = String(message || '').trim();
    const brief = text.length > 24 ? text.slice(0, 24) + '…' : text;
    return '（演示回复）我是' + BRAND.name + '，收到你说的「' + brief + '」。可以先聊聊你的兴趣、所在城市和期待的相处方式，我会帮你把话题整理得更自然。';
}

function smartMessageId() {
    return 'smart-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
}

// 列表只展示头像、年龄、性别；原始字段保留在 raw 里，进入详情页时使用
function decorateRecommendation(raw) {
    const item = raw || {};
    const id = item.id !== undefined && item.id !== null ? item.id : item.user_id;
    const age = item.age !== undefined && item.age !== null ? Number(item.age) : calcAge(item.birthday);
    const gender = Number(item.gender);
    return {
        raw: item,
        id: id,
        avatarUrl: fullAvatarUrl(item.image_url || item.avatar_url || item.avatar),
        initial: (item.name || '?').slice(0, 1),
        avatarColor: avatarColor(id),
        ageText: !isNaN(age) && age >= 0 ? age + ' 岁' : '保密',
        genderText: gender === 1 ? '男' : (gender === 2 ? '女' : '保密')
    };
}

Component({
    data: {
        visible: SMART_CHAT_ENABLED,
        brand: BRAND,
        userPreference: {},
        preferenceView: buildPreferenceView(null),
        preferenceOpen: false,
        smartChatOpen: false,
        smartMessages: [],
        smartDialogueReady: false,
        smartInput: '',
        smartSending: false,
        smartScrollTo: '',
        recommendOpen: false,
        recommendLoading: false,
        recommendList: [],
        recommendError: ''
    },

    lifetimes: {
        attached: function () {
            const self = this;
            this._unsubAuth = authState.subscribe(function (loggedIn) {
                const visible = !!SMART_CHAT_ENABLED && !!loggedIn;
                if (!visible) {
                    self.resetSmartDialogue();
                    self.setData({
                        visible: false,
                        smartChatOpen: false,
                        recommendOpen: false,
                        smartSending: false
                    });
                    return;
                }
                self.setData({ visible: true });
            });
        },
        detached: function () {
            if (this._unsubAuth) {
                this._unsubAuth();
                this._unsubAuth = null;
            }
        }
    },

    pageLifetimes: {
        show: function () {
            const visible = !!SMART_CHAT_ENABLED && !!authState.snapshot();
            this.setData({ visible: visible });
            if (!visible) {
                this.resetSmartDialogue();
                this.setData({ smartChatOpen: false, recommendOpen: false });
            }
        }
    },

    methods: {
        noop: function () {},

        openSmartChat: function () {
            if (!this.data.visible) return;
            this.setData({ smartChatOpen: true });
            this.appendSmartMessage(BRAND.welcome, false);
            if (!this.data.smartDialogueReady) {
                // 系统先调用接口生成对话，作为 smart-list 的第一条消息
                this.setData({ smartDialogueReady: true });
            }
        },

        closeSmartChat: function () {
            this.setData({ smartChatOpen: false, recommendOpen: false, preferenceOpen: false });
        },

        openPreferences: function () {
            if (!this.data.preferenceView.available) {
                wx.showToast({ title: '多聊几句，我就能记住你的偏好了', icon: 'none' });
                return;
            }
            this.setData({ preferenceOpen: true });
        },

        closePreferences: function () {
            this.setData({ preferenceOpen: false });
        },

        onSmartInput: function (event) {
            this.setData({ smartInput: event.detail.value || '' });
        },

        // 退出登录/入口隐藏时清空会话，下次进入由接口重新生成开场对话
        resetSmartDialogue: function () {
            this.setData({
                smartMessages: [],
                smartInput: '',
                smartSending: false,
                smartScrollTo: '',
                smartDialogueReady: false,
                userPreference: {},
                preferenceView: buildPreferenceView(null),
                preferenceOpen: false
            });
        },

        appendSmartMessage: function (content, isSelf) {
            const message = {
                id: smartMessageId(),
                isSelf: !!isSelf,
                content: content || ''
            };
            this.setData({
                smartMessages: this.data.smartMessages.concat([message]),
                smartSending: false,
                smartScrollTo: message.id
            });
        },

        sendSmartChat: function () {
            if (this.data.smartSending) return;
            const text = String(this.data.smartInput || '').trim();
            if (!text) return;

            const userMessage = { id: smartMessageId(), isSelf: true, content: text };
            this.setData({
                smartMessages: this.data.smartMessages.concat([userMessage]),
                smartInput: '',
                smartSending: true,
                smartScrollTo: userMessage.id,
                smartAnswer: text
            });
            const self = this;
            const smartHistoryList = this.data.smartMessages.map(function (item){
                return item.isSelf ? "用户：" + item.content : BRAND.name + ": " + item.content
            }).slice(-20);
            const userPreference = this.data.userPreference || {};
            api.smartChatPreference(smartHistoryList.slice(-2), userPreference).then(function(data){
                self.setData({ userPreference: data, preferenceView: buildPreferenceView(data) });
            }).catch(function () {});
            api.smartChat(smartHistoryList, userPreference).then(function (data) {
                self.appendSmartMessage(data, false);
            }).catch(function () {
                self.appendSmartMessage(fallbackSmartReply(text), false);
            });
        },

        openRecommendations: function () {
            this.setData({
                recommendOpen: true,
                recommendLoading: true,
                recommendList: [],
                recommendError: ''
            });
            this.loadRecommendations();
        },

        closeRecommendations: function () {
            this.setData({ recommendOpen: false });
        },

        retryRecommendations: function () {
            this.loadRecommendations();
        },

        loadRecommendations: function () {
            const self = this;
            this.setData({ recommendLoading: true, recommendError: '' });
            api.smartChatRecommendation(this.data.userPreference).then(function (list) {
                const rawList = Array.isArray(list) ? list : (list && Array.isArray(list.data) ? list.data : []);
                self.setData({
                    recommendLoading: false,
                    recommendList: rawList.map(decorateRecommendation),
                    recommendError: ''
                });
            }).catch(function () {
                self.setData({
                    recommendLoading: false,
                    recommendList: [],
                    recommendError: BRAND.recError
                });
            });
        },

        openRecommendDetail: function (event) {
            const index = Number(event.currentTarget.dataset.index);
            const user = this.data.recommendList[index];
            if (!user || !user.raw) return;
            wx.setStorageSync(DETAIL_USER_KEY, user.raw);
            // 记录来源 tab，详情返回时回到用户原本所在的推荐列表弹窗
            const app = getApp()
            app.switchRecommendPage()
        }
    }
});
