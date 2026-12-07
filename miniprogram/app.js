const unread = require('./utils/unread');

App({
    globalData: {
        appName: '遇见',
        recommendPage: 'pages/recommend/recommend',
        fromPage: 'pages/recommend/recommend',
        recommendPending: false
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
   setRecommendPending: function (pending) {
      this.globalData.recommendPending = pending;
  },
  switchRecommendPage: function(){
    this.setfromPage()
    this.setRecommendPending(true)
    console.log("qqqqq", this.globalData.fromPage)
    const recommendPageRoute = this.globalData.recommendPage
    const pages = getCurrentPages();
    const recommendPage = pages.find(p => p.route === recommendPageRoute)
    if (recommendPage) {
        recommendPage.setPendingState()
      }
      else{
          wx.switchTab({ url: '/'+recommendPageRoute })
       };
  },
    setfromPage: function(){
       const pages = getCurrentPages();
       const app = getApp()
       app.globalData.fromPage = (pages && pages.length) ? pages[pages.length - 1].route : app.globalData.recommendPage;
    }
});
