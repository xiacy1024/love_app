// 未读消息状态中心
// 负责：WebSocket 订阅实时消息、汇总未读会话、通知页面/Tab 刷新、标记已读
const api = require('./api');
const { WS_BASE_URL, PROFILE_KEY, LOGGED_IN_KEY } = require('./config');

const listeners = [];
const state = {
    selfId: null,
    unread: {},          // { [发送者id]: true } 未读会话
    wsPending: {},       // WS 先收到、历史尚未同步的发送者
    socket: null,
    connectedUserId: null,
    reconnectTimer: null,
    manualClosed: false,
    lastMessage: null
};

function normalizeId(value) {
    const n = Number(value);
    return isFinite(n) && n > 0 ? n : null;
}

function snapshot(reason) {
    const keys = Object.keys(state.unread);
    return {
        unread: Object.assign({}, state.unread),
        ids: keys.map(Number),
        hasUnread: keys.length > 0,
        reason: reason || '',
        message: state.lastMessage
    };
}

function notify(reason) {
    const payload = snapshot(reason);
    listeners.slice().forEach(function (fn) {
        try {
            fn(payload);
        } catch (error) {
            console.error('[unread] 订阅回调异常', error);
        }
    });
}

// 订阅未读变化，返回取消订阅函数
function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    try {
        fn(snapshot('subscribe'));
    } catch (error) {
        console.error('[unread] 订阅回调异常', error);
    }
    return function () {
        const index = listeners.indexOf(fn);
        if (index >= 0) listeners.splice(index, 1);
    };
}

function getUnreadMap() {
    return Object.assign({}, state.unread);
}

function getUnreadIds() {
    return Object.keys(state.unread).map(Number);
}

function hasUnread() {
    return Object.keys(state.unread).length > 0;
}

// 根据历史记录重建未读集合：receiver 是自己且 read != 1 的消息，其发送者即为未读会话
function syncFromHistory(list, selfId) {
    const self = normalizeId(selfId);
    if (!self) return;
    state.selfId = self;
    const next = {};
    (Array.isArray(list) ? list : []).forEach(function (item) {
        if (!item) return;
        const sender = normalizeId(item.sender_id);
        const receiver = normalizeId(item.receiver_id);
        const isRead = Number(item.read) === 1 || item.read === true;
        if (sender && receiver === self && !isRead) {
            next[String(sender)] = true;
        }
    });
    // 合并 WebSocket 先收到、历史尚未落库的发送者
    Object.keys(state.wsPending).forEach(function (key) {
        if (normalizeId(key) && normalizeId(key) !== self) {
            next[key] = true;
        }
    });
    state.unread = next;
    notify('history');
}

function markUnread(senderId, reason) {
    const id = normalizeId(senderId);
    if (!id || id === Number(state.selfId)) return;
    const key = String(id);
    if (!state.unread[key]) {
        state.unread[key] = true;
    }
    // 即使已标记也通知一次，让列表刷新最新预览
    notify(reason || 'message');
}

function removeUnread(senderId) {
    const id = normalizeId(senderId);
    if (!id) return;
    delete state.unread[String(id)];
    delete state.wsPending[String(id)];
    notify('read');
}

// 打开对话后标记已读：POST /api/set_read
function markRead(senderId, selfId) {
    const sender = normalizeId(senderId);
    const receiver = normalizeId(selfId);
    if (!sender || !receiver) return Promise.resolve();
    return api.setRead(sender, receiver).then(function (res) {
        removeUnread(sender);
        return res;
    }).catch(function (error) {
        console.error('[unread] 标记已读失败', error);
        throw error;
    });
}

// 订阅当前用户的实时消息流
function connect(userId) {
    const id = normalizeId(userId);
    if (!id) return;
    state.selfId = id;
    if (state.socket && state.connectedUserId === id) return;

    state.manualClosed = false;
    if (state.socket) {
        try { state.socket.close(); } catch (error) {}
        state.socket = null;
    }
    if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
    }

    const url = WS_BASE_URL + '/ws/get_chat_latest/' + id + '/stream';
    const socket = wx.connectSocket({
        url: url,
        fail: function (error) {
            console.error('[unread] WS 连接失败', error);
        }
    });
    if (!socket) return;
    state.socket = socket;
    state.connectedUserId = id;

    socket.onMessage(function (res) {
        let msg = null;
        try {
            msg = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
        } catch (error) {
            return;
        }
        if (!msg) return;
        state.lastMessage = msg;
        const to = normalizeId(msg.to !== undefined ? msg.to : msg.receiver_id);
        const from = normalizeId(msg.from !== undefined ? msg.from : msg.sender_id);
        if (to && to === Number(state.selfId) && from && from !== Number(state.selfId)) {
            state.wsPending[String(from)] = true;
            markUnread(from, 'message');
        }
    });

    socket.onClose(function () {
        state.socket = null;
        // 非主动断开时自动重连，覆盖小程序切后台/网络波动导致的断线
        if (!state.manualClosed && state.connectedUserId) {
            if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
            const uid = state.connectedUserId;
            state.reconnectTimer = setTimeout(function () {
                state.reconnectTimer = null;
                connect(uid);
            }, 3000);
        }
    });

    socket.onError(function (error) {
        console.error('[unread] WS 异常', error);
    });
}

// 根据本地登录态自动连接（app.onShow 调用）
function ensureConnected() {
    if (!wx.getStorageSync(LOGGED_IN_KEY)) return;
    const profile = wx.getStorageSync(PROFILE_KEY) || {};
    if (profile.user_id) {
        connect(profile.user_id);
    }
}

function disconnect() {
    state.manualClosed = true;
    if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
    }
    if (state.socket) {
        try { state.socket.close({ code: 1000 }); } catch (error) {}
        state.socket = null;
    }
    state.connectedUserId = null;
}

// 退出登录：断开连接并清空未读
function reset() {
    disconnect();
    state.unread = {};
    state.wsPending = {};
    state.lastMessage = null;
    state.selfId = null;
    notify('reset');
}

module.exports = {
    subscribe: subscribe,
    getUnreadMap: getUnreadMap,
    getUnreadIds: getUnreadIds,
    hasUnread: hasUnread,
    syncFromHistory: syncFromHistory,
    markRead: markRead,
    connect: connect,
    ensureConnected: ensureConnected,
    disconnect: disconnect,
    reset: reset
};
