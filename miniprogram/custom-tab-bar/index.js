const auth = require('../utils/auth');
const tabBar = require('../utils/tab-bar');
const unread = require('../utils/unread');

Component({
    data: {
        selected: 0,
        loggedIn: false,
        hasUnread: false,   // 心动 / 消息 标签红点
        list: [
            { pagePath: '/pages/recommend/recommend', text: '遇见' },
            { pagePath: '/pages/like/like', text: '心动' },
            { pagePath: '/pages/chat/chat', text: '消息' },
            { pagePath: '/pages/profile/profile', text: '我的' }
        ]
    },

    lifetimes: {
        attached: function () {
            const self = this;
            this.setData({ loggedIn: auth.isLoggedIn() });
            // 订阅全局未读状态，心动与消息标签同步显示红点
            this._unsubUnread = unread.subscribe(function (payload) {
                self.setData({ hasUnread: !!(auth.isLoggedIn() && payload.hasUnread) });
            });
        },
        detached: function () {
            if (this._unsubUnread) {
                this._unsubUnread();
                this._unsubUnread = null;
            }
        }
    },

    methods: {
        onTabTap: function (event) {
            const path = event.currentTarget.dataset.path;
            if (path) {
                wx.switchTab({ url: path });
            }
        },

        onLogout: function () {
            const self = this;
            wx.showModal({
                title: '退出登录',
                content: '退出后将以游客身份浏览，确定退出吗？',
                confirmText: '退出',
                cancelText: '取消',
                confirmColor: '#e05a73',
                success: function (res) {
                    if (!res.confirm) return;
                    auth.logout();
                    tabBar.syncLogout();
                    self.setData({ loggedIn: false });
                    wx.showToast({ title: '已退出登录', icon: 'success' });
                }
            });
        }
    }
});
