// pages/chat/chat.js
const { IMAGE_BASE_URL, PROFILE_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const loginBehavior = require('../../utils/login-behavior');
const tabBar = require('../../utils/tab-bar');
const unread = require('../../utils/unread');
const chatPanel = require('../../utils/chat-pannel-func');

function formatListTime(value) {
    if (!value || typeof value !== 'string') return '';
    const parts = value.split(' ');
    if (parts.length < 2) return value;
    const date = parts[0].split('-');
    const month = date.length >= 2 ? date[1] : '';
    const day = date.length >= 3 ? date[2] : '';
    return month + '-' + day + ' ' + parts[1].slice(0, 5);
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
            avatarColor: chatPanel.avatarColor(entry.peerId),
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
        this._sessionTimer = null;
        this._sessionToken = 0;
        this._unsubUnread = unread.subscribe(function (payload) {
            self.setData({
                unreadMap: payload.unread,
                sessions: chatPanel.applyUnread(self.data.sessions || [], payload.unread)
            });
            // 收到实时新消息时刷新会话列表的最新预览与时间
            if (payload.reason === 'message' && self.data.loggedIn) {
              clearTimeout(self._sessionTimer);
              self._sessionTimer = setTimeout(function () {
                  self.loadSessions(true);
              }, 150);
          }
      });
        this._unsubLive = unread.subscribeMessage(function (msg) {
          self._onLiveMessage(msg);
      });
    },

    onUnload: function () {
        if (this._unsubUnread) {
            this._unsubUnread();
            this._unsubUnread = null;
        }
        if (this._unsubLive) {
          this._unsubLive();
          this._unsubLive = null;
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
    _onLiveMessage: function (msg) {
      const selfId = Number((wx.getStorageSync(PROFILE_KEY) || {}).user_id);
      const from = Number(msg.from !== undefined ? msg.from : msg.sender_id);
      const to = Number(msg.to !== undefined ? msg.to : msg.receiver_id);
      if (!from || to !== selfId) return;
      if (!this.data.detailOpen || from !== this._detailPeerId) return;

      const item = chatPanel.decorateChatItem(msg, selfId, this.data.detailUser || { id: from });
      if (!this._liveDetail) this._liveDetail = [];
      this._liveDetail.push(item);
      this.setData({
          detailHistory: chatPanel.mergePending(this.data.detailHistory || [], [item]),
          detailScrollTo: item.anchor
      });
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
        const token = (this._sessionToken || 0) + 1;
        this._sessionToken = token;
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        const userId = profile.user_id;
        if (userId === undefined || userId === null || userId === '') {
            this.setData({ viewState: 'error' });
            return;
        }
        if (!silent) this.setData({ viewState: 'loading' });
        api.getChatHistory(userId).then(function (history) {
          if (token !== self._sessionToken) return;
            const list = Array.isArray(history) ? history : (history && Array.isArray(history.data) ? history.data : []);
            self._allMessages = list;
            // 用历史消息同步未读集合（WS 先到的消息也会被合并）
            unread.syncFromHistory(list, userId);
            const unreadMap = unread.getUnreadMap();
            // 喜欢列表仅用于补充对方头像/姓名，失败时退回用 id 占位
            return api.getLikes(userId).then(function (likes) {
                if (token !== self._sessionToken) return;
                const likeList = Array.isArray(likes) ? likes : (likes && Array.isArray(likes.data) ? likes.data : []);
                const peerMap = {};
                likeList.forEach(function (user) { peerMap[String(user.id)] = user; });
                self._peerMap = peerMap;
                const sessions = chatPanel.applyUnread(buildSessions(list, userId, peerMap), unreadMap);
                self.setData({ viewState: sessions.length ? 'ready' : 'empty', sessions: sessions });
            }).catch(function () {
                if (token !== self._sessionToken) return;
                self._peerMap = {};
                const sessions = chatPanel.applyUnread(buildSessions(list, userId, {}), unreadMap);
                self.setData({ viewState: sessions.length ? 'ready' : 'empty', sessions: sessions });
            });
        }).catch(function () {
            if (token !== self._sessionToken) return;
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
        this._liveDetail = [];
        this._pendingDetail = [];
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
        this.activePeerId = peerId
        unread.markRead(peerId, selfId).catch(function () {});
    },

    closeDetail: function () {
      this._liveDetail = [];
      this._pendingDetail = [];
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
        const isMore = beforeId !== null && beforeId !== undefined;
        chatPanel.loadHistoryPage(this, {
            targetId: peerId,
            userId: selfId,
            peer: this.data.detailUser || { id: peerId },
            beforeId: beforeId,
            isMore: isMore,
            keys: chatPanel.KEYS.chatDetail,
            clearOnError: !isMore,
            // 请求发出后若用户已切换会话，丢弃旧响应，避免串话
            isCurrent: function () { return self._detailPeerId === peerId; },
            live: this._liveDetail || [],
            pending: this._pendingDetail || [],
        });
    },

    sendMessage: function (e) {
      const self = this;
      const text = (e.detail || '').trim();
      if (!text || !this.data.detailOpen || !this.data.detailUser) return;
      const profile = wx.getStorageSync(PROFILE_KEY) || {};
      const selfId = Number(profile.user_id);
      const peerId = Number(this.data.detailUser.id || this._detailPeerId);
      const local = chatPanel.decorateChatItem({
          id: 'local_' + Date.now(),
          sender_id: selfId,
          content: text,
          create_time: ''
      }, selfId, this.data.detailUser);

      if (!this._pendingDetail) this._pendingDetail = [];
      this._pendingDetail.push(local);
      this.setData({
          detailHistory: chatPanel.mergePending(this.data.detailHistory || [], [local]),
          detailScrollTo: local.anchor
      });

      api.sendMessage(selfId, peerId, text).then(function (serverMsg) {
          self._pendingDetail = (self._pendingDetail || []).filter(function (item) {
              return item.id !== local.id;
          });
          if (!self.data.detailOpen || self._detailPeerId !== peerId) return;
          if (serverMsg && serverMsg.id !== undefined) {
              const real = chatPanel.decorateChatItem(serverMsg, selfId, self.data.detailUser);
              const list = (self.data.detailHistory || []).map(function (item) {
                  return item.id === local.id ? real : item;
              });
              const finalList = list.some(function (i) { return String(i.id) === String(real.id); })
                  ? list
                  : chatPanel.mergePending(list, [real]);
              self.setData({ detailHistory: finalList, detailScrollTo: real.anchor });
          } else {
              self.loadDetailPage(null);
          }
      }).catch(function () {
          wx.showToast({ title: '发送失败', icon: 'none' });
      });
  },

    // scroll-view 滚动到顶部时加载更早消息
    loadEarlierDetail: function () {
        const self = this;
        chatPanel.loadEarlier(this, {
            keys: chatPanel.KEYS.chatDetail,
            loadMore: function (beforeId) { self.loadDetailPage(beforeId); }
        });
    }
};

Page(Object.assign({}, loginBehavior, pageOptions));
