const unread = require('./utils/unread');

App({
    globalData: {
        appName: '遇见',
    },

    onLaunch: function () {
        // 已登录时启动实时消息订阅
        unread.ensureConnected();
    },

    onShow: function () {
        // 从后台切回前台时检查连接，断线由状态中心自动重连
        unread.ensureConnected();
    },
    onLaunch: function () {
      unread.ensureConnected();
      wx.onNetworkStatusChange(function (res) {
          if (res.isConnected) unread.ensureConnected();
      });
  },
});
