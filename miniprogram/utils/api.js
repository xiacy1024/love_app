
const { API_BASE_URL, PROFILE_KEY, LOGGED_IN_KEY, TOKEN_KEY } = require('./config');
const authState = require('./auth-state');

const ENDPOINTS = {
    recommend: '/get_user_profile',
    reaction: '/recommend/reaction',
    login: '/wechat/login',
    profile: '/profile',
    upload: '/upload_image',
    like: '/get_like_list',
    chatHistory: '/get_chat_history',
    smartChat: '/smart_chat/chat',
    sendMessage: '/send_message',
    smartChatPreference: '/smart_chat/chat_preference',
    smartChatRecommendation: '/smart_chat/get_recommendation',
    setRead: '/set_read',
    userTag: '/user_tag'
};

// 从本地读取 token，统一放进 Authorization header
function authHeader() {
    const token = wx.getStorageSync(TOKEN_KEY);
    const header = { 'content-type': 'application/json' };
    if (token) {
        header['Authorization'] = 'Bearer ' + token;
    }
    return header;
}

// 后端统一返回 {code, message, data}：code=0 成功，其余失败。
// 这里统一解包，业务层只拿到 data；同时兼容后端未升级时的裸数据。
function unwrap(body) {
    const isEnvelope = body && typeof body === 'object' && !Array.isArray(body) &&
        'code' in body && 'message' in body && 'data' in body;
    if (isEnvelope) {
        if (body.code !== 0) {
            throw new Error(body.message || '请求失败');
        }
        return body.data;
    }
    return body;
}

function errorText(res) {
    const body = res && res.data;
    if (body && typeof body === 'object' && body.message) return body.message;
    return 'HTTP ' + (res && res.statusCode);
}

// token 过期（401）时清掉本地登录态，避免后续请求反复失败
function clearSessionOn401(statusCode) {
    if (statusCode !== 401) return;
    wx.setStorageSync(TOKEN_KEY, '');
    wx.setStorageSync(LOGGED_IN_KEY, 0);
    authState.notify();
    // 同步断开 WS 并清红点，避免 HTTP 已登出但 WS 仍在推送
    try {
        require('./unread').reset();
    } catch (error) {}
}

function requestJson(path, method, data) {
    return new Promise(function (resolve, reject) {
        wx.request({
            url: API_BASE_URL + path,
            method: method,
            data: data || {},
            header: authHeader(),
            success: function (res) {
                clearSessionOn401(res.statusCode);
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                        resolve(unwrap(res.data));
                    } catch (error) {
                        reject(error);
                    }
                } else {
                    reject(new Error(errorText(res)));
                }
            },
            fail: reject
        });
    });
}

function getTargetGender(){ 
  return 3 - (wx.getStorageSync(PROFILE_KEY) || {}).gender
}

module.exports = {
    //遇见列表
    getRecommendations: function(){
        return requestJson(ENDPOINTS.recommend + '?gender=' + wx.getStorageSync('preferred_gender'), 'GET')
    },
    // 心动列表
    getLikes: function (userId) {
        return requestJson(ENDPOINTS.like + '?user_id=' + userId, 'GET');
    },

    // 消息列表：传 targetId 查两人对话；不传则查该用户所有对话记录
    getChatHistory: function (userId, targetId) {
        let path = ENDPOINTS.chatHistory + '?user_id=' + userId;
        if (targetId !== undefined && targetId !== null && targetId !== '') {
            path += '&target_id=' + targetId;
        }
        return requestJson(path, 'GET');
    },

    // 分页历史对话：beforeId 为空表示取最新一页，传入后取 id 更小的更早一页
    // 后端返回 {list, has_more}，这里统一成 {list, hasMore}，list 为时间正序（旧→新）
    getChatHistoryPage: function (userId, targetId, limit, beforeId) {
        let path = ENDPOINTS.chatHistory + '?user_id=' + userId + '&limit=' + (limit || 20);
        if (targetId !== undefined && targetId !== null && targetId !== '') {
            path += '&target_id=' + targetId;
        }
        if (beforeId !== undefined && beforeId !== null && beforeId !== '') {
            path += '&before_id=' + beforeId;
        }
        return requestJson(path, 'GET').then(function (res) {
            const list = res && Array.isArray(res.list) ? res.list : [];
            return { list: list, hasMore: !!(res && res.has_more) };
        });
    },

    // 发送消息
    sendMessage: function (senderId, receiverId, content) {
        return requestJson(ENDPOINTS.sendMessage, 'POST', {
            sender_id: senderId,
            receiver_id: receiverId,
            content: content
        });
    },

    // 标记来自某人的消息为已读：POST {sender_id, receiver_id}
    setRead: function (senderId, receiverId) {
        return requestJson(ENDPOINTS.setRead, 'POST', {
            sender_id: senderId,
            receiver_id: receiverId
        });
    },

    sendReaction: function (payload) {
        return requestJson(ENDPOINTS.reaction, 'POST', payload);
    },

    // 按 user_id 查询性格/爱好标签；后端返回 { personality: [...], hobby: [...] }
    getUserTags: function (userId) {
        return requestJson(ENDPOINTS.userTag + '?user_id=' + userId, 'GET');
    },

    // 更新当前登录用户的标签：{ personality: [...], hobby: [...] }
    saveUserTags: function (personality, hobby) {
        return requestJson(ENDPOINTS.userTag, 'POST', {
            personality: personality || [],
            hobby: hobby || []
        });
    },

    login: function (code) {
        return requestJson(ENDPOINTS.login, 'POST', { code: code });
    },

    getProfile: function () {
        return requestJson(ENDPOINTS.profile, 'GET', {});
    },

    saveProfile: function (profile) {
        return requestJson(ENDPOINTS.profile, 'POST', profile).then(function (data) {
            // 只有保存成功才更新本地缓存，避免失败时本地与服务端不一致
            wx.setStorageSync(PROFILE_KEY, profile);
            return data;
        });
    },

    uploadImage: function (filePath) {
        return new Promise(function (resolve, reject) {
            wx.uploadFile({
                url: API_BASE_URL + ENDPOINTS.upload,
                filePath: filePath,
                name: 'file',
                header: authHeader(),
                success: function (res) {
                    clearSessionOn401(res.statusCode);
                    if (res.statusCode < 200 || res.statusCode >= 300) {
                        reject(new Error(errorText({ statusCode: res.statusCode, data: res.data })));
                        return;
                    }
                    try {
                        resolve(unwrap(JSON.parse(res.data)));
                    } catch (e) {
                        reject(e && e.message ? e : new Error('上传返回格式错误'));
                    }
                },
                fail: reject
            });
        });
    },
    getChatHistorySince: function (userId, afterId, limit) {
      const path = ENDPOINTS.chatHistory + '?user_id=' + userId +
          '&after_id=' + (afterId || 0) + '&limit=' + (limit || 50);
      return requestJson(path).then(function (res) {
          return (res && Array.isArray(res.list)) ? res.list : [];
        });
      },
    smartChatPreference: function(histChatList, userPreference){
        const payload = {
          'target_gender': 3 - (wx.getStorageSync(PROFILE_KEY) || {}).gender,
          'hist_chat_list': histChatList,
          'user_preference': userPreference
        };
        return requestJson(ENDPOINTS.smartChatPreference, 'POST', payload);
      },
    smartChat: function (histChatList, userPreference) {
        return requestJson(ENDPOINTS.smartChat, 'POST', {
          'target_gender': 3 - (wx.getStorageSync(PROFILE_KEY) || {}).gender,
          'hist_chat_list': histChatList, 
          'user_preference': userPreference
        });
    },
    smartChatRecommendation: function (userPreference){
        return requestJson(ENDPOINTS.smartChatRecommendation, 'POST', {
            'target_gender': getTargetGender(), 
            'user_preference': userPreference
        });
    }
};
