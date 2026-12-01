// pages/like/like.js
const { API_BASE_URL, IMAGE_BASE_URL, PROFILE_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const loginBehavior = require('../../utils/login-behavior');
const tabBar = require('../../utils/tab-bar');
const unread = require('../../utils/unread');
const chatPanel = require('../../utils/chat-pannel-func');

const { decorateProfile } = require('../../utils/profile-display')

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
                list: chatPanel.applyUnread(self.data.list || [], payload.unread)
            });
        });
        this._unsubLive = unread.subscribeMessage(function (msg) {
          self._onLiveMessage(msg);
      });
    },

    onUnload: function () {
        unread.clearActivePeer();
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
        tabBar.sync(this, 1);
        if (loggedIn) {
            this.loadLikes();
        } else {
            // 游客不请求接口
            this.setData({ viewState: 'guest', list: [] });
        }
    },

    onHide: function () {
        unread.clearActivePeer();
    },

    _onLiveMessage: function (msg) {
      const selfId = Number((wx.getStorageSync(PROFILE_KEY) || {}).user_id);
      const from = Number(msg.from !== undefined ? msg.from : msg.sender_id);
      const to = Number(msg.to !== undefined ? msg.to : msg.receiver_id);
      if (!from || to !== selfId) return;
      if (!this.data.chatOpen || from !== this._chatTargetId) return;

      const item = chatPanel.decorateChatItem(msg, selfId, this.data.chatUser || { id: from });
      if (!this._liveChat) this._liveChat = [];
      this._liveChat.push(item);
      this.setData({
          chatHistory: chatPanel.mergePending(this.data.chatHistory || [], [item]),
          chatScrollTo: item.anchor
      });
  },
    afterLogin: function () {
        this.onShow();
    },

    openLogin: function () {
        this.setData({ showLogin: true });
    },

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
            const decorated = chatPanel.applyUnread(rawList.map(decorateProfile), unread.getUnreadMap());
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
        unread.setActivePeer(user.id);
        this._pendingMessages = [];
        this._liveChat = [];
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
        unread.clearActivePeer();
        this._pendingMessages = [];
        this.setData({ chatOpen: false, chatUser: null, chatHistory: [], chatInput: '', chatScrollTo: '', chatHasMore: true, chatLoadingEarlier: false });
        this._liveChat = [];
    },

    // 发送消息：本地即时展示 + 同步服务端；本地消息进 pending，避免被轮询冲掉
    sendMessage: function (e) {
      const self = this;
      const text = (e.detail || '').trim();
      if (!text || !this.data.chatUser) return;
      const profile = wx.getStorageSync(PROFILE_KEY) || {};
      const selfId = Number(profile.user_id);
      const peerId = Number(this.data.chatUser.id);
      const message = chatPanel.decorateChatItem({
          id: 'local_' + Date.now(),
          sender_id: selfId,
          content: text,
          create_time: ''
      }, selfId, this.data.chatUser);

      if (!this._pendingMessages) this._pendingMessages = [];
      this._pendingMessages.push(message);
      this.setData({
          chatHistory: chatPanel.mergePending(this.data.chatHistory, [message]),
          chatInput: '',
          chatScrollTo: message.anchor
      });

      api.sendMessage(selfId, peerId, text).then(function (serverMsg) {
          self._pendingMessages = (self._pendingMessages || []).filter(function (item) {
              return item.id !== message.id;
          });
          if (self._chatTargetId !== peerId || !self.data.chatOpen) return;
          // 后端 /api/send_message 已返回真实 id/create_time，直接替换，不再查历史
          if (serverMsg && serverMsg.id !== undefined) {
              const real = chatPanel.decorateChatItem(serverMsg, selfId, self.data.chatUser);
              const list = (self.data.chatHistory || []).map(function (item) {
                  return item.id === message.id ? real : item;
              });
              const finalList = list.some(function (i) { return String(i.id) === String(real.id); })
                  ? list
                  : chatPanel.mergePending(list, [real]);
              self.setData({ chatHistory: finalList, chatScrollTo: real.anchor });
          } else {
              self.loadChatHistory(self._chatTargetId, false);
          }
      }).catch(function () {
          wx.showToast({ title: '发送失败', icon: 'none' });
      });
  },

    // 历史对话分页：more=false 取最新一页（打开/发送后刷新），more=true 向上取更早一页
    loadChatHistory: function (targetId, showLoading, more) {
        const self = this;
        const userId = (wx.getStorageSync(PROFILE_KEY) || {}).user_id;
        const isMore = !!more;
        // 并发请求令牌：只接受最后一次请求的结果，避免乱序覆盖
        const token = (this._historyToken || 0) + 1;
        this._historyToken = token;
        const firstServerId = isMore ? chatPanel.firstRealId(this.data.chatHistory) : null;
        if (isMore && !firstServerId) {
            this.setData({ chatLoadingEarlier: false, chatHasMore: false });
            return;
        }
        chatPanel.loadHistoryPage(this, {
            targetId: targetId,
            userId: userId,
            peer: this.data.chatUser,
            beforeId: firstServerId,
            isMore: isMore,
            showLoading: !!showLoading,
            pending: this._pendingMessages || [],
            keys: chatPanel.KEYS.likeChat,
            clearOnError: !!showLoading && !isMore,
            isCurrent: function () {
                return token === self._historyToken && self._chatTargetId === targetId && self.data.chatOpen;
            }
        });
    },

    // scroll-view 滚动到顶部时加载更早消息
    loadEarlier: function () {
        const self = this;
        chatPanel.loadEarlier(this, {
            keys: chatPanel.KEYS.likeChat,
            loadMore: function () { self.loadChatHistory(self._chatTargetId, false, true); }
        });
    }
};

Page(Object.assign({}, loginBehavior, pageOptions));
