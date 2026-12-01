// 未读消息状态中心
// 负责：WebSocket 订阅实时消息、汇总未读会话、通知页面/Tab 刷新、标记已读
const api = require('./api');
const { WS_BASE_URL, PROFILE_KEY, LOGGED_IN_KEY, TOKEN_KEY } = require('./config');

const HEARTBEAT_SEC = 25;  
const MAX_RETRY_MS = 30000;
const CATCHUP_PAGE_SIZE = 50;

const listeners = [];
const messageListeners = [];   // 新增：消息正文订
const state = {
    selfId: null,
    unread: {},          // { [发送者id]: true } 未读会话
    wsPending: {},       // WS 先收到、历史尚未同步的发送者
    socketReady: false,
    retryCount: 0,
    lastSeenId: 0,
    messageTimes: {},
    socket: null,
    connectedUserId: null,
    reconnectTimer: null,
    heartbeatTimer: null,
    manualClosed: false,
    lastMessage: null,
    activePeerId: null
};
function scheduleReconnect(userId) {
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  const base = Math.min(1000 * Math.pow(2, state.retryCount), MAX_RETRY_MS);
  state.retryCount += 1;
  const delay = base + Math.floor(Math.random() * 300);
  state.reconnectTimer = setTimeout(function () {
      state.reconnectTimer = null;
      connect(userId);
  }, delay);
}

function catchUp() {
  const self = state.selfId;
  if (!self) return;
  let cursor = Number(state.lastSeenId) || 0;

  function fetchNext() {
      return api.getChatHistorySince(self, cursor, CATCHUP_PAGE_SIZE).then(function (list) {
          if (!list || !list.length) return;
          const fresh = {};
          list.forEach(function (item) {
              const id = Number(item.id);
              if (id > cursor) cursor = id;
              const from = normalizeId(item.from !== undefined ? item.from : item.sender_id);
              const to = normalizeId(item.to !== undefined ? item.to : item.receiver_id);
              if (from && from !== Number(self) && to === Number(self)) {
                  fresh[String(from)] = true;
                  notifyMessage(item);
              }
          });
          state.lastSeenId = cursor;
          Object.keys(fresh).forEach(function (key) { state.unread[key] = true; });
          if (Object.keys(fresh).length) notify('catchup');
          if (list.length >= CATCHUP_PAGE_SIZE) return fetchNext();
      });
  }

  fetchNext().catch(function (error) {
      console.warn('[unread] 断线补偿失败', error);
  });
}

function normalizeId(value) {
    const n = Number(value);
    return isFinite(n) && n > 0 ? n : null;
}

// 心跳保活：每次收到后端 ping 都重置计时；两个周期未收到则主动断开，由 onClose 的重连兜底
function armHeartbeat(socket) {
    clearHeartbeat();
    state.heartbeatTimer = setTimeout(function () {
        state.heartbeatTimer = null;
        console.warn('[unread] 心跳超时，主动断开重连');
        try { socket.close(); } catch (error) {}
    }, HEARTBEAT_SEC * 2 * 1000);
}

function clearHeartbeat() {
    if (state.heartbeatTimer) {
        clearTimeout(state.heartbeatTimer);
        state.heartbeatTimer = null;
    }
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

function subscribeMessage(fn) {
  if (typeof fn !== 'function') return function () {};
  messageListeners.push(fn);
  return function () {
      const index = messageListeners.indexOf(fn);
      if (index >= 0) messageListeners.splice(index, 1);
  };
}

function notifyMessage(msg) {
  messageListeners.slice().forEach(function (fn) {
      try {
          fn(msg);
      } catch (error) {
          console.error('[unread] 消息订阅回调异常', error);
      }
  });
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

function syncFromHistory(list, selfId) {
  const self = normalizeId(selfId);
  if (!self) return;
  state.selfId = self;
  // 只做增量合并，不再整体替换 state.unread，
  // 避免一条在途的旧历史响应把 WS 刚设置的红点冲掉
  (Array.isArray(list) ? list : []).forEach(function (item) {
      if (!item) return;
      const sender = normalizeId(item.sender_id);
      const receiver = normalizeId(item.receiver_id);
      const isRead = Number(item.read) === 1 || item.read === true;
      if (sender && receiver === self && !isRead) {
          state.unread[String(sender)] = true;
      }
  });
  Object.keys(state.wsPending).forEach(function (key) {
      if (normalizeId(key) && normalizeId(key) !== self) {
          state.unread[key] = true;
      }
      delete state.wsPending[key];
  });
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
  const startedAt = Date.now();
  return api.setRead(sender, receiver).then(function (res) {
      // 标记已读请求期间若又收到该发送者的新消息，则保留红点
      if ((state.messageTimes[String(sender)] || 0) <= startedAt) {
          removeUnread(sender);
      }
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
    const token = wx.getStorageSync(TOKEN_KEY);
    if (!token) {
        console.warn('[unread] 缺少 token，跳过 WS 连接');
        return;
    }
    state.selfId = id;
    if (state.socket && state.connectedUserId === id && (state.socketReady || state.reconnectTimer)) return;

    state.manualClosed = false;
    if (state.socket) {
        try { state.socket.close(); } catch (error) {}
        state.socket = null;
    }
    if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
    }

    const url = WS_BASE_URL + '/ws/get_chat_latest/' + id + '/stream?token=' + encodeURIComponent(token);
    const socket = wx.connectSocket({
        url: url,
        fail: function (error) {
            console.error('[unread] WS 连接失败', error);
        }
    });
    if (!socket) return;
    state.socket = socket;
    state.connectedUserId = id;
    armHeartbeat(socket);

    socket.onMessage(function (res) {
        let msg = null;
        try {
            msg = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
        } catch (error) {
            return;
        }
        if (!msg) return;
        armHeartbeat(socket);
        if (msg.type === 'ping') {
            // 回 pong 让服务端读线程确认连接存活；心跳本身不标记为未读
            try { socket.send({ data: JSON.stringify({ type: 'pong' }) }); } catch (error) {}
            return;
        }
        if (msg.type === 'auth_error') {
            handleAuthFailure();
            return;
        }
        state.lastMessage = msg;
        notifyMessage(msg);
        const to = normalizeId(msg.to !== undefined ? msg.to : msg.receiver_id);
        const from = normalizeId(msg.from !== undefined ? msg.from : msg.sender_id);
        if (to && to === Number(state.selfId) && from && from !== Number(state.selfId)) {
            state.messageTimes[String(from)] = Date.now();
            if (from === state.activePeerId) {
                // 当前正在查看该会话：直接置为已读，不亮红点
                markRead(from, state.selfId).catch(function () {});
            } else {
                state.wsPending[String(from)] = true;
                markUnread(from, 'message');
            }
        }
    });

    socket.onClose(function () {
        // 切换账号重连时，旧连接的异步 onClose 不应清掉新连接
        if (state.socket !== socket) return;
        state.socket = null;
        clearHeartbeat();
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
function ensureConnected() {
  if (!wx.getStorageSync(LOGGED_IN_KEY)) return;
  const profile = wx.getStorageSync(PROFILE_KEY) || {};
  const id = normalizeId(profile.user_id);
  if (!id) return;
  // socket 对象还在但未 OPEN、且没有重连定时器时主动重建
  if (state.socket && state.connectedUserId === id && !state.socketReady && !state.reconnectTimer) {
      try { state.socket.close(); } catch (error) {}
      state.socket = null;
  }
  connect(id);
}

function disconnect() {
  state.socketReady = false;
  state.retryCount = 0;
    state.manualClosed = true;
    clearHeartbeat();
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

// WS 鉴权失败：清本地登录态、停止重连、清红点并提示重新登录
function handleAuthFailure() {
    wx.setStorageSync(TOKEN_KEY, '');
    wx.setStorageSync(LOGGED_IN_KEY, 0);
    state.manualClosed = true;
    if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = null;
    }
    reset();
    wx.showToast({ title: '登录已过期，请重新登录', icon: 'none' });
}

// 退出登录：断开连接并清空未读
function reset() {
  state.socketReady = false;
  state.retryCount = 0;
  state.lastSeenId = 0;
  state.messageTimes = {};
  state.activePeerId = null;
    disconnect();
    state.unread = {};
    state.wsPending = {};
    state.lastMessage = null;
    state.selfId = null;
    notify('reset');
}

// 登记/清除当前正在查看的会话，用于 WS 新消息不亮红点
function setActivePeer(senderId) {
    state.activePeerId = normalizeId(senderId);
}

function clearActivePeer(senderId) {
    const id = normalizeId(senderId);
    if (id === null || state.activePeerId === id) {
        state.activePeerId = null;
    }
}

module.exports = {
    subscribe: subscribe,
    getUnreadMap: getUnreadMap,
    syncFromHistory: syncFromHistory,
    markRead: markRead,
    connect: connect,
    ensureConnected: ensureConnected,
    disconnect: disconnect,
    reset: reset,
    subscribeMessage: subscribeMessage,
    setActivePeer: setActivePeer,
    clearActivePeer: clearActivePeer
};
