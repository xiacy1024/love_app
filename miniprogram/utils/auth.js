const api = require('./api');
const authState = require('./auth-state');
const { API_BASE_URL, PROFILE_KEY, LOGGED_IN_KEY, TOKEN_KEY } = require('./config');

function isLoggedIn() {
    return wx.getStorageSync(LOGGED_IN_KEY, 0);
}

function exchange(code) {
    return api.login(code).then(function (data) {
        const userId = data && data.user_id;
        if (userId === undefined || userId === null || userId === '') {
            throw new Error('登录接口未返回 user_id');
        }
        const token = data && data.token;
        if (!token) {
            throw new Error('登录接口未返回 token');
        }
        wx.setStorageSync(PROFILE_KEY, data);
        wx.setStorageSync(TOKEN_KEY, token);
        return data;
    });
}

function login() {
    return new Promise(function (resolve, reject) {
        wx.login({
            success: function (res) {
                const code = res.code || (API_BASE_URL ? '' : 'mock-code');
                if (!code) {
                    reject(new Error('wx.login 未返回 code'));
                    return;
                }
                exchange(code).then(function (data) {
                    wx.setStorageSync(LOGGED_IN_KEY, 1);
                    authState.notify();
                    resolve(data);
                }).catch(reject);
            },
            fail: function () {
                reject(new Error('wx.login 调用失败'));
            }
        });
    });
}

function logout() {
    wx.setStorageSync(LOGGED_IN_KEY, 0);
    wx.setStorageSync(TOKEN_KEY, '');
    authState.notify();
}


module.exports = {
    isLoggedIn: isLoggedIn,
    login: login,
    logout: logout
};
