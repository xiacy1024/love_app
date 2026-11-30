const { LOGGED_IN_KEY } = require('./config');

const listeners = [];

function snapshot() {
    return !!wx.getStorageSync(LOGGED_IN_KEY, 0);
}

function notify() {
    const loggedIn = snapshot();
    listeners.slice().forEach(function (listener) {
        try {
            listener(loggedIn);
        } catch (error) {}
    });
}

// 订阅登录态变化；订阅时立即收到一次当前状态，返回取消订阅函数
function subscribe(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.push(listener);
    try {
        listener(snapshot());
    } catch (error) {}
    return function () {
        const index = listeners.indexOf(listener);
        if (index >= 0) listeners.splice(index, 1);
    };
}

module.exports = {
    snapshot: snapshot,
    notify: notify,
    subscribe: subscribe
};
