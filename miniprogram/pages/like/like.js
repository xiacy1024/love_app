// pages/like/like.js
const { API_BASE_URL, IMAGE_BASE_URL, PROFILE_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const loginBehavior = require('../../utils/login-behavior');
const tabBar = require('../../utils/tab-bar');
const unread = require('../../utils/unread');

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

// 对话头像占位色：按 id 取固定色，区分不同对话者
const AVATAR_COLORS = ['#e05a73', '#6c8cd5', '#4aa58c', '#d99a4e', '#9674c4', '#d46a6a'];

function avatarColor(id) {
    const n = Number(id) || 0;
    return AVATAR_COLORS[Math.abs(n) % AVATAR_COLORS.length];
}

// 把 create_time 截成 HH:MM 展示
function formatChatTime(value) {
    if (!value || typeof value !== 'string') return '';
    const parts = value.split(' ');
    const time = parts.length > 1 ? parts[1] : parts[0];
    return time ? time.slice(0, 5) : '';
}

// scroll-view 定位锚点，用于打开对话时滚动到最后一条（最新）消息
function lastAnchor(list) {
    if (!list || !list.length) return '';
    return list[list.length - 1].anchor || '';
}

// 取列表中最早一条真实服务端消息的 id（跳过本地尚未确认的消息），作为向前翻页游标
function firstRealId(list) {
    if (!list || !list.length) return null;
    for (let i = 0; i < list.length; i++) {
        const id = list[i].id;
        if (id !== undefined && id !== null && String(id).indexOf('local_') !== 0) return id;
    }
    return null;
}

// 聊天记录加工：分左右、带头像与颜色、按时间展示
function decorateChatItem(raw, selfId, peer) {
    const senderId = Number(raw.sender_id);
    const isSelf = senderId === Number(selfId);
    const who = isSelf ? (wx.getStorageSync(PROFILE_KEY) || {}) : (peer || {});
    const whoId = isSelf ? selfId : (peer && peer.id);
    const image = who.image_url;
    return Object.assign({}, raw, {
        isSelf: isSelf,
        anchor: 'msg-' + String(raw.id || ''),
        contentText: raw.content || raw.chat || raw.message || '',
        timeText: formatChatTime(raw.create_time),
        avatarUrl: image ? IMAGE_BASE_URL + image : '',
        avatarInitial: (who.name || (isSelf ? '我' : '?')).slice(0, 1),
        avatarColor: avatarColor(whoId)
    });
}

// 给卡片附加未读标记（未读集合的 key 为发送者 id，即对方 id）
function applyUnread(list, unreadMap) {
    return (list || []).map(function (item) {
        const flag = !!unreadMap[String(item.id)];
        return item.unread === flag ? item : Object.assign({}, item, { unread: flag });
    });
}

// 轮询刷新时，把本地刚发、后端尚未确认的消息合并进去（按内容去重）
function mergePending(list, pending) {
    if (!pending || !pending.length) return list;
    const merged = list.slice();
    pending.forEach(function (p) {
        const exists = merged.some(function (item) {
            return item.isSelf && item.contentText === p.contentText;
        });
        if (!exists) merged.push(p);
    });
    return merged;
}

// 两次历史内容一致则跳过 setData，避免轮询造成列表抖动
function sameHistory(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i].id !== b[i].id || a[i].contentText !== b[i].contentText) return false;
    }
    return true;
}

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
}

// 与遇见页 decorate 保持一致；兼容后端返回的 bithday 拼写
function decorate(raw) {
    const birthday = raw.birthday || raw.bithday;
    const age = calcAge(birthday);
    return Object.assign({}, raw, {
        ageText: age >= 0 ? age + ' 岁' : '保密',
        genderText: raw.gender === 1 ? '男' : (raw.gender === 2 ? '女' : '保密'),
        educationText: EDUCATION_TEXT[raw.education] || '未填写',
        incomeText: INCOME_TEXT[String(raw.income)] || '未填写',
        matchText: typeof raw.recommend_score === 'number' ? Math.round(raw.recommend_score * 100) + '%' : '0%',
        initial: (raw.name || '?').slice(0, 1)
    });
}

const CHAT_PAGE_SIZE = 20;   // 每次加载的消息条数

const pageOptions = {
    data: {
        loggedIn: false,
        showLogin: false,
        viewState: 'loading',   // loading / ready / empty / error / guest
        list: [],
        imageBaseUrl: IMAGE_BASE_URL,
        activeId: null,         // hover 时展示详情的用户 id
        chatOpen: false,        // 对话弹框显隐
        chatUser: null,         // 当前对话对象
        chatHistory: [],
        chatLoading: false,
        chatHasMore: true,      // 是否还有更早的消息可加载
        chatLoadingEarlier: false,
        chatInput: '',          // 对话输入框内容
        chatScrollTo: '',       // scroll-view 定位锚点
        unreadMap: {}           // 未读会话：{ 对方id: true }
    },

    onLoad: function () {
        const self = this;
        // 订阅全局未读状态：WS 新消息 / 其它页面标记已读都会同步到这里
        this._unsubUnread = unread.subscribe(function (payload) {
            self.setData({
                unreadMap: payload.unread,
                list: applyUnread(self.data.list || [], payload.unread)
            });
        });
    },

    onUnload: function () {
        if (this._unsubUnread) {
            this._unsubUnread();
            this._unsubUnread = null;
        }
    },

    onShow: function () {
        const loggedIn = auth.isLoggedIn();
        this.setData({ loggedIn: loggedIn, showLogin: !loggedIn });
        tabBar.sync(this, 1);
        if (loggedIn) {
            this.loadLikes();
        } else {
            // 游客不请求接口
            this.setData({ viewState: 'guest', list: [] });
        }
    },

    afterLogin: function () {
        this.onShow();
    },

    openLogin: function () {
        this.setData({ showLogin: true });
    },

    noop: function () {},

    loadLikes: function () {
        const self = this;
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        const userId = profile.user_id;
        if (userId === undefined || userId === null || userId === '') {
            this.setData({ viewState: 'error' });
            return;
        }
        this.setData({ viewState: 'loading' });
        api.getLikes(userId).then(function (list) {
            const rawList = Array.isArray(list) ? list : (list && Array.isArray(list.data) ? list.data : []);
            // 用聊天历史同步未读集合（含 WS 先到的消息）
            return api.getChatHistory(userId).then(function (history) {
                const historyList = Array.isArray(history) ? history : (history && Array.isArray(history.data) ? history.data : []);
                unread.syncFromHistory(historyList, userId);
                return rawList;
            }).catch(function () {
                // 历史拉取失败时保留当前未读状态，不影响列表展示
                return rawList;
            });
        }).then(function (rawList) {
            const decorated = applyUnread(rawList.map(decorate), unread.getUnreadMap());
            if (!decorated.length) {
                self.setData({ viewState: 'empty', list: [] });
                return;
            }
            self.setData({ viewState: 'ready', list: decorated });
        }).catch(function () {
            self.setData({ viewState: 'error' });
        });
    },

    onRetry: function () {
        this.loadLikes();
    },

    onCardEnter: function (event) {
        this.setData({ activeId: Number(event.currentTarget.dataset.id) });
    },

    onCardLeave: function () {
        this.setData({ activeId: null });
    },

    openChat: function (event) {
        const id = Number(event.currentTarget.dataset.id);
        const user = this.data.list.filter(function (item) { return Number(item.id) === id; })[0];
        if (!user) return;
        this._chatTargetId = user.id;
        this._pendingMessages = [];
        this.setData({
            chatOpen: true,
            chatUser: user,
            chatHistory: [],
            chatLoading: true,
            chatHasMore: true,
            chatLoadingEarlier: false,
            chatInput: '',
            chatScrollTo: '',
            activeId: null
        });
        this.loadChatHistory(user.id, true);
        // 打开对话即视为已读：通知后端并清除卡片/Tab 上的红点
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        unread.markRead(user.id, profile.user_id).catch(function () {});
    },

    closeChat: function () {
        this._chatTargetId = null;
        this._pendingMessages = [];
        this.setData({ chatOpen: false, chatUser: null, chatHistory: [], chatInput: '', chatScrollTo: '', chatHasMore: true, chatLoadingEarlier: false });
    },

    onChatInput: function (event) {
        this.setData({ chatInput: event.detail.value || '' });
    },

    // 发送消息：本地即时展示 + 同步服务端；本地消息进 pending，避免被轮询冲掉
    sendMessage: function () {
        const self = this;
        const text = (this.data.chatInput || '').trim();
        if (!text || !this.data.chatUser) return;
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        const message = decorateChatItem({
            id: 'local_' + Date.now(),
            sender_id: profile.user_id,
            content: text,
            create_time: ''
        }, profile.user_id, this.data.chatUser);
        if (!this._pendingMessages) this._pendingMessages = [];
        this._pendingMessages.push(message);
        this.setData({
            chatHistory: mergePending(this.data.chatHistory, [message]),
            chatInput: '',
            chatScrollTo: message.anchor
        });
        api.sendMessage(profile.user_id, this.data.chatUser.id, text).then(function () {
            // 发送成功：清掉 pending 里该条，让轮询拉回服务端真实记录（带 id/时间）
            self._pendingMessages = (self._pendingMessages || []).filter(function (item) {
                return item.id !== message.id;
            });
            if (self._chatTargetId !== null && self._chatTargetId !== undefined && self.data.chatOpen) {
                self.loadChatHistory(self._chatTargetId, false);
            }
        }).catch(function (error) {
            console.error('发送消息失败', error);
            wx.showToast({ title: '发送失败', icon: 'none' });
        });
    },

    // 历史对话分页：more=false 取最新一页（打开/发送后刷新），more=true 向上取更早一页
    // 后端返回时间正序（旧→新），前端直接渲染；加载更早时定位回原首条消息保持视觉位置
    loadChatHistory: function (targetId, showLoading, more) {
        const self = this;
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        const userId = profile.user_id;
        const isMore = !!more;
        if (showLoading) this.setData({ chatLoading: true });
        if (isMore) this.setData({ chatLoadingEarlier: true });

        // 加载更早前记住原首条锚点，加载后滚回这里，避免视图跳到顶部新内容
        const restoreAnchor = isMore && this.data.chatHistory.length ? this.data.chatHistory[0].anchor : '';
        // 游标取当前最早一条真实服务端消息的 id（跳过本地未确认消息）
        const firstServerId = firstRealId(this.data.chatHistory);
        if (isMore && !firstServerId) {
            this.setData({ chatLoadingEarlier: false, chatHasMore: false });
            return;
        }
        const beforeId = isMore ? firstServerId : null;

        api.getChatHistoryPage(userId, targetId, CHAT_PAGE_SIZE, beforeId).then(function (page) {
            const older = (page.list || []).map(function (item) {
                return decorateChatItem(item, userId, self.data.chatUser);
            });
            if (!isMore) {
                const list = mergePending(older, self._pendingMessages || []);
                self.setData({
                    chatHistory: list,
                    chatHasMore: page.hasMore,
                    chatLoading: false,
                    chatLoadingEarlier: false,
                    chatScrollTo: lastAnchor(list)
                });
                return;
            }
            // 更早消息拼在前面，按 id 去重（服务端游标为 id < beforeId，正常不重复）
            const seen = {};
            self.data.chatHistory.forEach(function (item) { seen[String(item.id)] = true; });
            const fresh = older.filter(function (item) { return !seen[String(item.id)]; });
            const merged = fresh.concat(self.data.chatHistory);
            self.setData({
                chatHistory: merged,
                chatHasMore: page.hasMore,
                chatLoadingEarlier: false,
                chatScrollTo: restoreAnchor || lastAnchor(fresh)
            });
        }).catch(function () {
            self.setData({ chatLoading: false, chatLoadingEarlier: false });
            if (showLoading) self.setData({ chatHistory: [], chatHasMore: false });
        });
    },

    // scroll-view 滚动到顶部时加载更早消息
    loadEarlier: function () {
        if (this.data.chatLoadingEarlier || this.data.chatLoading || !this.data.chatHasMore) return;
        const firstServerId = firstRealId(this.data.chatHistory);
        if (!firstServerId) return;
        this.loadChatHistory(this._chatTargetId, false, true);
    }
};

Page(Object.assign({}, loginBehavior, pageOptions));
