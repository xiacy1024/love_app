const { DETAIL_USER_KEY, IMAGE_BASE_URL, PROFILE_KEY, REALTIME_RECOMMEND } = require('../../utils/config');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const preference = require('../../utils/preference');
const loginBehavior = require('../../utils/login-behavior');
const tabBar = require('../../utils/tab-bar');
const { decorateProfile } = require('../../utils/profile-display')

// 实时推荐：后台每 30 秒刷新一次候选列表
const REALTIME_REFRESH_INTERVAL = 30 * 1000;
// 模拟接口耗时，用来体现"刷新是否完成"的状态；接入真实接口后可移除
const REALTIME_MOCK_DELAY = 800;

// Fisher-Yates 随机打乱，测试阶段用它模拟接口返回的新列表
function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
    }
    return arr;
}

// 测试阶段的实时推荐接口：用当前列表随机 shuffle 作为返回结果。
// 接入真实接口时，把这里替换成 api.getRecommendations(...) 即可，其余逻辑不用改。
function fetchRealtimeList(currentList) {
    return new Promise(function (resolve) {
        setTimeout(function () {
            resolve(shuffle(currentList));
        }, REALTIME_MOCK_DELAY);
    });
}

const pageOptions = {
    data: {
        viewState: 'loading',
        list: [],
        current: null,
        currentIndex: 0,
        progressText: '',
        showLogin: false,
        switchClass: '',
        preferredGender: 0,
        preferenceText: '',
        showGenderPicker: false,
        genderRequired: false,
        imageBaseUrl: IMAGE_BASE_URL,
        currentTags: { personality: [], hobby: [] }
    },

    onLoad: function () {
        this.pendingAction = null;
        const gender = preference.getPreferredGender();
        if (gender) {
            this.setData({ preferredGender: gender, preferenceText: gender === 2 ? '想看男生' : '想看女生' });
            this.loadList();
        } else {
            // 首次进入：先选想看的性别，不请求接口
            this.setData({ showGenderPicker: true, genderRequired: true, viewState: 'idle' });
        }
    },

    openGenderPicker: function () {
        this.setData({ showGenderPicker: true, genderRequired: false });
    },

    closeGenderPicker: function () {
        if (this.data.genderRequired) return;
        this.setData({ showGenderPicker: false });
    },

    handleGenderConfirm: function (event) {
        const gender = event.detail.gender;
        if (gender !== 1 && gender !== 2) return;
        preference.setPreferredGender(gender);
        this.setData({
            preferredGender: gender,
            preferenceText: gender === 2 ? '想看男生' : '想看女生',
            showGenderPicker: false,
            genderRequired: false
        });
        this.loadList();
    },

    onShow: function () {
        this.setPendingState();
        this.setData({ loggedIn: auth.isLoggedIn()});
        tabBar.sync(this, 0);
        this.startRealtimeRefresh();
    },

    onHide: function () {
        // 离开本页暂停定时刷新，待采用的最新结果保留，回来后仍可使用
        this.stopRealtimeRefresh();
    },

    onUnload: function () {
        this.stopRealtimeRefresh();
        this._pendingList = null;
        this._refreshReady = false;
    },

    setPendingState: function(){
      const app = getApp()
      //app.globalData.recommendPending = false
      var raw = wx.getStorageSync(DETAIL_USER_KEY);
      
      this.setData({
          pendingState: app.globalData.recommendPending,
          viewState: 'ready',
          current: raw ? decorateProfile(raw) : this.data.current
      });
    },
    backFromDetail: function(){
      const app = getApp()
      app.globalData.recommendPending = false
      this.setData({pendingState: false})
      console.log("aaaaa", app.globalData.fromPage)
      wx.switchTab({url: "/" + app.globalData.fromPage})
    },

    // ---------- 实时推荐 ----------
    startRealtimeRefresh: function () {
        if (!REALTIME_RECOMMEND || this._realtimeTimer) return;
        const self = this;
        this._realtimeTimer = setInterval(function () {
            self.refreshRealtimeList();
        }, REALTIME_REFRESH_INTERVAL);
    },

    stopRealtimeRefresh: function () {
        if (this._realtimeTimer) {
            clearInterval(this._realtimeTimer);
            this._realtimeTimer = null;
        }
    },

    // 后台刷新：结果先缓存，不打断用户正在看的卡片
    refreshRealtimeList: function () {
        if (!REALTIME_RECOMMEND || this._refreshing) return;
        const current = this.data.list || [];
        if (!current.length) return;

        const self = this;
        this._refreshing = true;
        fetchRealtimeList(current).then(function (list) {
            self._refreshing = false;
            if (!REALTIME_RECOMMEND) return;
            const decorated = (Array.isArray(list) ? list : []).map(decorateProfile);
            if (!decorated.length) return;
            self._pendingList = decorated;
            self._refreshReady = true;
        }).catch(function () {
            // 刷新失败时保留当前列表和上一次的待采用结果
            self._refreshing = false;
        });
    },

    loadList: function () {
        const self = this;
        // 主动重载时清掉后台缓存，避免旧结果被误用
        this._pendingList = null;
        this._refreshReady = false;
        this.setData({ viewState: 'loading' });
        if (!this.data.pendingState){
            api.getRecommendations(this.data.preferredGender)
            .then(function (list) {
                const rawList = Array.isArray(list) ? list : (list && Array.isArray(list.data) ? list.data : []);
                const decorated = rawList.map(decorateProfile);
                if (!decorated.length) {
                    self.setData({ viewState: 'empty', list: [], current: null, progressText: '' });
                    return;
                }
                self.setData({
                    viewState: 'ready',
                    list: decorated,
                    currentIndex: 0,
                    current: decorated[0],
                    progressText: '1 / ' + decorated.length
                });
                self.loadTags(decorated[0].id);
            }).catch(function () {
                self.setData({ viewState: 'error' });
            });
          }
    },

    // 按当前候选人 id 拉取标签；token 防止快速切换时旧请求覆盖新结果
    loadTags: function (userId) {
        const self = this;
        const token = (this._tagToken || 0) + 1;
        this._tagToken = token;
        this.setData({ currentTags: { personality: [], hobby: [] } });
        api.getUserTags(userId).then(function (data) {
            if (token !== self._tagToken) return;
            const tags = data || {};
            self.setData({
                currentTags: {
                    personality: Array.isArray(tags.personality) ? tags.personality : [],
                    hobby: Array.isArray(tags.hobby) ? tags.hobby : []
                }
            });
        }).catch(function () {
            // 标签属附加信息，失败时保持空，不影响主流程
        });
    },

    handleRetry: function () {
        this.loadList();
    },

    showAt: function (index) {
        let list = this.data.list;
        // 实时推荐：最近一次刷新已完成时，查看下一位切到最新结果；否则沿用当前列表
        const adoptLatest = REALTIME_RECOMMEND && this._refreshReady
            && this._pendingList && this._pendingList.length;
        if (adoptLatest) {
            list = this._pendingList;
            this._pendingList = null;
            this._refreshReady = false;
        }
        if (!list.length) return;
        const next = (index + list.length) % list.length;
        const self = this;
        const patch = {
            currentIndex: next,
            current: list[next],
            progressText: (next + 1) + ' / ' + list.length,
            switchClass: 'card-enter'
        };
        if (adoptLatest) patch.list = list;
        this.setData(patch, function () {
            self.loadTags(list[next].id);
            setTimeout(function () {
                self.setData({ switchClass: '' });
            }, 280);
        });
    },

    nextCandidate: function () {
        this.showAt(this.data.currentIndex + 1);
    },

    onTouchStart: function (event) {
        const touch = event.touches[0];
        this.touchStartX = touch.clientX;
        this.touchStartY = touch.clientY;
    },

    onTouchEnd: function (event) {
        const touch = event.changedTouches[0];
        const dx = touch.clientX - this.touchStartX;
        const dy = touch.clientY - this.touchStartY;
        if (dx > 70 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            this.nextCandidate();
        }
    },

    ensureAuth: function (action) {
        if (auth.isLoggedIn()) {
            action();
            return;
        }
        this.pendingAction = action;
        this.setData({ showLogin: true });
    },

    afterLogin: function () {
        const pending = this.pendingAction;
        this.pendingAction = null;
        if (pending) pending();
    },

    afterCloseLogin: function () {
        this.pendingAction = null;
    },

    handleLike: function () {
        this.react(1);
    },

    handleDislike: function () {
        this.react(0);
    },

    react: function (action) {
        const candidate = this.data.current;
        if (!candidate) return;
        const self = this;
        this.ensureAuth(function () {
            api.sendReaction({ 
              sender_id: wx.getStorageSync(PROFILE_KEY).user_id, 
              receiver_id: candidate.id, 
              action: action }).then(function () {
                wx.showToast({ title: action === 1 ? '已喜欢' : '已跳过', icon: 'success' });
                self.nextCandidate();
            }).catch(function () {
                wx.showToast({ title: '提交失败，请重试', icon: 'none' });
            });
        });
    }
};

Page(Object.assign({}, loginBehavior, pageOptions));
