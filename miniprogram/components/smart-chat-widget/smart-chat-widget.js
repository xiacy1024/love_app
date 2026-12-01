const { IMAGE_BASE_URL, SMART_CHAT_ENABLED, SMART_CHAT_USER_KEY, SMART_CHAT_DETAIL_PENDING_KEY, SMART_CHAT_DETAIL_FROM_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const authState = require('../../utils/auth-state');

const AVATAR_COLORS = ['#e05a73', '#6c8cd5', '#4aa58c', '#d99a4e', '#9674c4', '#d46a6a'];

// 名称与文案集中在这里，想换成「心动顾问」等叫法时只改这一处
const BRAND = {
    name: 'AI红娘',
    entrySub: '帮你牵线',
    welcome: '嗨，我是 AI 红娘。想找什么样的人？跟我说说，我帮你留意～',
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

// 智能对话返回的 data 可能是字符串，也可能是 { reply/content/message/answer/text }
function parseSmartReply(data) {
    if (typeof data === 'string') return data.trim();
    if (data && typeof data === 'object') {
        const keys = ['reply', 'content', 'message', 'answer', 'text', 'response'];
        for (let i = 0; i < keys.length; i++) {
            if (typeof data[keys[i]] === 'string' && data[keys[i]].trim()) {
                return data[keys[i]].trim();
            }
        }
        if (typeof data.data === 'string') return data.data.trim();
    }
    return '';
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
        visible: false,
        brand: BRAND,
        smartChatOpen: false,
        smartMessages: [{
            id: 'smart-welcome',
            isSelf: false,
            content: BRAND.welcome
        }],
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
                this.setData({ smartChatOpen: false, recommendOpen: false });
            }
        }
    },

    methods: {
        noop: function () {},

        openSmartChat: function () {
            if (!this.data.visible) return;
            this.setData({ smartChatOpen: true, smartScrollTo: 'smart-welcome' });
        },

        closeSmartChat: function () {
            this.setData({ smartChatOpen: false, recommendOpen: false });
        },

        onSmartInput: function (event) {
            this.setData({ smartInput: event.detail.value || '' });
        },

        appendSmartMessage: function (content, isSelf, isDemo) {
            const message = {
                id: smartMessageId(),
                isSelf: !!isSelf,
                content: content || '',
                isDemo: !!isDemo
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
            const messages = this.data.smartMessages.concat([userMessage]);
            const history = messages
                .filter(function (item) { return item.id !== 'smart-welcome'; })
                .map(function (item) {
                    return { role: item.isSelf ? 'user' : 'assistant', content: item.content };
                });
            const self = this;
            this.setData({
                smartMessages: messages,
                smartInput: '',
                smartSending: true,
                smartScrollTo: userMessage.id
            });

            api.sendSmartChatMessage(text, history).then(function (data) {
                const reply = parseSmartReply(data) || BRAND.replyFallback;
                self.appendSmartMessage(reply, false, false);
            }).catch(function () {
                // 后端 /api/smart_chat 未接入时保留可演示的回复，接入成功后会自动走真实接口
                self.appendSmartMessage(fallbackSmartReply(text), false, true);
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
            api.getRecommendations(2).then(function (list) {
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
            wx.setStorageSync(SMART_CHAT_USER_KEY, user.raw);
            // 记录来源 tab，详情返回时回到用户原本所在的推荐列表弹窗
            const pages = getCurrentPages();
            let from = '/pages/chat/chat';
            if (pages && pages.length) {
                const route = '/' + pages[pages.length - 1].route;
                if (route === '/pages/recommend/recommend' || route === '/pages/like/like'
                    || route === '/pages/chat/chat' || route === '/pages/profile/profile') {
                    from = route;
                }
            }
            wx.setStorageSync(SMART_CHAT_DETAIL_FROM_KEY, from);
            wx.setStorageSync(SMART_CHAT_DETAIL_PENDING_KEY, true);
            // 详情由遇见页复用卡片渲染；tab 页实例保留，推荐弹窗状态不会丢失
            wx.switchTab({ url: '/pages/recommend/recommend' });
        }
    }
});
