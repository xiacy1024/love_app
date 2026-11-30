// pages/chat/chat.js
const { IMAGE_BASE_URL, PROFILE_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const loginBehavior = require('../../utils/login-behavior');
const tabBar = require('../../utils/tab-bar');
const unread = require('../../utils/unread');

const AVATAR_COLORS = ['#e05a73', '#6c8cd5', '#4aa58c', '#d99a4e', '#9674c4', '#d46a6a'];

function avatarColor(id) {
    const n = Number(id) || 0;
    return AVATAR_COLORS[Math.abs(n) % AVATAR_COLORS.length];
}

function formatChatTime(value) {
    if (!value || typeof value !== 'string') return '';
    const parts = value.split(' ');
    const time = parts.length > 1 ? parts[1] : parts[0];
    return time ? time.slice(0, 5) : '';
}

const CHAT_PAGE_SIZE = 20;   // 每次加载的消息条数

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

function formatListTime(value) {
    if (!value || typeof value !== 'string') return '';
    const parts = value.split(' ');
    if (parts.length < 2) return value;
    const date = parts[0].split('-');
    const month = date.length >= 2 ? date[1] : '';
    const day = date.length >= 3 ? date[2] : '';
    return month + '-' + day + ' ' + parts[1].slice(0, 5);
}

// 单条消息加工：分左右、带头像与颜色（与喜欢页对话弹框一致）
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

// 按对话对象分组，取每个对象最后一条，再按最后时间倒序
function buildSessions(list, selfId, peerMap) {
    const grouped = {};
    list.forEach(function (item) {
        const sender = Number(item.sender_id);
        const receiver = Number(item.receiver_id);
        let peerId = sender === Number(selfId) ? receiver : sender;
        if (!peerId) return;
        const key = String(peerId);
        const time = String(item.create_time || '');
        if (!grouped[key] || time > grouped[key].time) {
            grouped[key] = { peerId: peerId, last: item, time: time };
        }
    });
    return Object.keys(grouped).map(function (key) {
        const entry = grouped[key];
        const peer = peerMap[key] || {};
        const isSelf = Number(entry.last.sender_id) === Number(selfId);
        const content = entry.last.content || entry.last.chat || entry.last.message || '';
        return {
            id: entry.peerId,
            name: peer.name || ('用户 ' + entry.peerId),
            avatarUrl: peer.image_url ? IMAGE_BASE_URL + peer.image_url : '',
            avatarInitial: (peer.name || '客').slice(0, 1),
            avatarColor: avatarColor(entry.peerId),
            preview: (isSelf ? '我: ' : '') + content,
            timeText: formatListTime(entry.last.create_time),
            sortTime: entry.time
        };
    }).sort(function (a, b) {
        if (b.sortTime > a.sortTime) return 1;
        if (b.sortTime < a.sortTime) return -1;
        return 0;
    });
}

// 给会话附加未读标记（未读集合的 key 即对话对象 id）
function applySessionUnread(sessions, unreadMap) {
    return (sessions || []).map(function (item) {
        const flag = !!unreadMap[String(item.id)];
        return item.unread === flag ? item : Object.assign({}, item, { unread: flag });
    });
}

const pageOptions = {
    data: {
        loggedIn: false,
        showLogin: false,
        viewState: 'loading',   // loading / ready / empty / error / guest
        sessions: [],
        detailOpen: false,
        detailUser: null,
        detailHistory: [],
        detailScrollTo: '',  // scroll-view 定位锚点
        detailHasMore: true,
        detailLoadingEarlier: false,
        chatLoading: false,
        unreadMap: {}       // 未读会话：{ 对方id: true }
    },

    onLoad: function () {
        const self = this;
        this._unsubUnread = unread.subscribe(function (payload) {
            self.setData({
                unreadMap: payload.unread,
                sessions: applySessionUnread(self.data.sessions || [], payload.unread)
            });
            // 收到实时新消息时刷新会话列表的最新预览与时间
            if (payload.reason === 'message' && self.data.loggedIn) {
                self.loadSessions(true);
            }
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
        tabBar.sync(this, 2);
        if (loggedIn) {
            this.loadSessions();
        } else {
            this.setData({ viewState: 'guest', sessions: [] });
        }
    },

    afterLogin: function () {
        this.onShow();
    },

    openLogin: function () {
        this.setData({ showLogin: true });
    },

    noop: function () {},

    loadSessions: function (silent) {
        const self = this;
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        const userId = profile.user_id;
        if (userId === undefined || userId === null || userId === '') {
            this.setData({ viewState: 'error' });
            return;
        }
        if (!silent) this.setData({ viewState: 'loading' });
        api.getChatHistory(userId).then(function (history) {
            const list = Array.isArray(history) ? history : (history && Array.isArray(history.data) ? history.data : []);
            self._allMessages = list;
            // 用历史消息同步未读集合（WS 先到的消息也会被合并）
            unread.syncFromHistory(list, userId);
            const unreadMap = unread.getUnreadMap();
            // 喜欢列表仅用于补充对方头像/姓名，失败时退回用 id 占位
            return api.getLikes(userId).then(function (likes) {
                const likeList = Array.isArray(likes) ? likes : (likes && Array.isArray(likes.data) ? likes.data : []);
                const peerMap = {};
                likeList.forEach(function (user) { peerMap[String(user.id)] = user; });
                self._peerMap = peerMap;
                const sessions = applySessionUnread(buildSessions(list, userId, peerMap), unreadMap);
                self.setData({ viewState: sessions.length ? 'ready' : 'empty', sessions: sessions });
            }).catch(function () {
                self._peerMap = {};
                const sessions = applySessionUnread(buildSessions(list, userId, {}), unreadMap);
                self.setData({ viewState: sessions.length ? 'ready' : 'empty', sessions: sessions });
            });
        }).catch(function () {
            self.setData({ viewState: 'error' });
        });
    },

    onRetry: function () {
        this.loadSessions();
    },

    openDetail: function (event) {
        const peerId = Number(event.currentTarget.dataset.id);
        const selfId = Number((wx.getStorageSync(PROFILE_KEY) || {}).user_id);
        const peer = (this._peerMap && this._peerMap[String(peerId)]) || { id: peerId };
        this._detailPeerId = peerId;
        this.setData({
            detailOpen: true,
            detailUser: peer,
            detailHistory: [],
            detailScrollTo: '',
            detailHasMore: true,
            detailLoadingEarlier: false,
            chatLoading: true
        });
        this.loadDetailPage(null);
        // 打开会话即视为已读：通知后端并清除会话/Tab 上的红点
        unread.markRead(peerId, selfId).catch(function () {});
    },

    closeDetail: function () {
        this._detailPeerId = null;
        this.setData({
            detailOpen: false, detailUser: null, detailHistory: [], detailScrollTo: '',
            detailHasMore: true, detailLoadingEarlier: false, chatLoading: false
        });
    },

    // 对话历史分页：beforeId 为空取最新一页，传入则向上取更早一页
    loadDetailPage: function (beforeId) {
        const self = this;
        const selfId = Number((wx.getStorageSync(PROFILE_KEY) || {}).user_id);
        const peerId = this._detailPeerId;
        if (peerId === null || peerId === undefined) return;
        const peer = this.data.detailUser || { id: peerId };
        const isMore = beforeId !== null && beforeId !== undefined;
        if (isMore) this.setData({ detailLoadingEarlier: true });
        const restoreAnchor = isMore && this.data.detailHistory.length ? this.data.detailHistory[0].anchor : '';

        api.getChatHistoryPage(selfId, peerId, CHAT_PAGE_SIZE, beforeId).then(function (page) {
            const older = (page.list || []).map(function (item) {
                return decorateChatItem(item, selfId, peer);
            });
            if (!isMore) {
                self.setData({
                    detailHistory: older,
                    detailHasMore: page.hasMore,
                    detailLoadingEarlier: false,
                    chatLoading: false,
                    detailScrollTo: lastAnchor(older)
                });
                return;
            }
            const seen = {};
            self.data.detailHistory.forEach(function (item) { seen[String(item.id)] = true; });
            const fresh = older.filter(function (item) { return !seen[String(item.id)]; });
            const merged = fresh.concat(self.data.detailHistory);
            self.setData({
                detailHistory: merged,
                detailHasMore: page.hasMore,
                detailLoadingEarlier: false,
                detailScrollTo: restoreAnchor || lastAnchor(fresh)
            });
        }).catch(function () {
            self.setData({ detailLoadingEarlier: false, chatLoading: false });
            if (!isMore) self.setData({ detailHistory: [], detailHasMore: false });
        });
    },

    // scroll-view 滚动到顶部时加载更早消息
    loadEarlierDetail: function () {
        if (this.data.detailLoadingEarlier || this.data.chatLoading || !this.data.detailHasMore) return;
        const firstServerId = firstRealId(this.data.detailHistory);
        if (!firstServerId) return;
        this.loadDetailPage(firstServerId);
    }
};

Page(Object.assign({}, loginBehavior, pageOptions));
