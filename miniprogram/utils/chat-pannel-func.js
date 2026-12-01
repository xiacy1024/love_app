// utils/chat-pannel-func.js
// 消息页（pages/chat）与心动页（pages/like）聊天弹框共用函数
const { IMAGE_BASE_URL, PROFILE_KEY } = require('./config');
const api = require('./api');

const AVATAR_COLORS = ['#e05a73', '#6c8cd5', '#4aa58c', '#d99a4e', '#9674c4', '#d46a6a'];
const CHAT_PAGE_SIZE = 20;   // 每次加载的消息条数

// 两个页面弹框绑定的 data 字段名不同，这里集中声明，页面调用时直接传对应分组
const KEYS = {
    chatDetail: {
        history: 'detailHistory',
        hasMore: 'detailHasMore',
        loading: 'chatLoading',
        loadingEarlier: 'detailLoadingEarlier',
        scrollTo: 'detailScrollTo'
    },
    likeChat: {
        history: 'chatHistory',
        hasMore: 'chatHasMore',
        loading: 'chatLoading',
        loadingEarlier: 'chatLoadingEarlier',
        scrollTo: 'chatScrollTo'
    }
};

function setDataKey(page, key, value) {
    const patch = {};
    patch[key] = value;
    page.setData(patch);
}

// 对话头像占位色：按 id 取固定色，区分不同对话者
function avatarColor(id) {
    const n = Number(id) || 0;
    return AVATAR_COLORS[Math.abs(n) % AVATAR_COLORS.length];
}

// 把 create_time 截成 HH:MM 展示
function formatChatTime(value) {
    if (!value || typeof value !== 'string') return '';
    const parts = value.split(' ');
    const time = parts.length > 1 ? parts[1] : parts[0];
    return time ? time.slice(0, 5) : '';
}

// scroll-view 定位锚点，用于打开对话时滚动到最后一条（最新）消息
function lastAnchor(list) {
    if (!list || !list.length) return '';
    return list[list.length - 1].anchor || '';
}

// 取列表中最早一条真实服务端消息的 id（跳过本地尚未确认的消息），作为向前翻页游标
function firstRealId(list) {
    if (!list || !list.length) return null;
    for (let i = 0; i < list.length; i++) {
        const id = list[i].id;
        if (id !== undefined && id !== null && String(id).indexOf('local_') !== 0) return id;
    }
    return null;
}

// 单条消息加工：分左右、带头像与颜色，两个页面共用
function decorateChatItem(raw, selfId, peer) {
    const senderId = Number(raw.sender_id);
    const isSelf = senderId === Number(selfId);
    const who = isSelf ? (wx.getStorageSync(PROFILE_KEY) || {}) : (peer || {});
    const whoId = isSelf ? selfId : (peer && peer.id);
    const image = who.image_url;
    return Object.assign({}, raw, {
        isSelf: isSelf,
        anchor: 'msg-' + String(raw.id || ''),
        contentText: raw.content || raw.chat || raw.message || '',
        timeText: formatChatTime(raw.create_time),
        avatarUrl: image ? IMAGE_BASE_URL + image : '',
        avatarInitial: (who.name || (isSelf ? '我' : '?')).slice(0, 1),
        avatarColor: avatarColor(whoId)
    });
}

// 给列表项附加未读标记（未读集合的 key 为对方 id）
function applyUnread(list, unreadMap) {
    return (list || []).map(function (item) {
        const flag = !!unreadMap[String(item.id)];
        return item.unread === flag ? item : Object.assign({}, item, { unread: flag });
    });
}

// 把本地刚发、后端尚未确认的消息合并进去（按消息 id 去重，避免相同文本被误吞）
function mergePending(list, pending) {
    if (!pending || !pending.length) return list;
    const merged = list.slice();
    const seen = {};
    merged.forEach(function (item) { seen[String(item.id)] = true; });
    pending.forEach(function (p) {
        if (!seen[String(p.id)]) {
            merged.push(p);
            seen[String(p.id)] = true;
        }
    });
    return merged;
}

/**
 * 分页加载聊天历史，并按 options.keys 写回页面 data（两页共用）
 * options:
 *   targetId / userId / peer  当前会话信息与本人 id
 *   beforeId                  翻页游标；null 表示取最新一页
 *   isMore                    是否加载更早消息
 *   showLoading               首次打开时显示 loading
 *   clearOnError              失败时清空当前列表（两页失败策略不同，由页面传入）
 *   pending                   本地未确认消息（心动页使用）
 *   keys                      KEYS.chatDetail 或 KEYS.likeChat
 *   isCurrent                 异步返回时校验请求是否仍属于当前会话
 */
function loadHistoryPage(page, options) {
    const self = page;
    const keys = options.keys;
    const isMore = !!options.isMore;
    const beforeId = options.beforeId === undefined ? null : options.beforeId;

    if (options.showLoading) setDataKey(self, keys.loading, true);
    if (isMore) setDataKey(self, keys.loadingEarlier, true);

    api.getChatHistoryPage(options.userId, options.targetId, CHAT_PAGE_SIZE, beforeId).then(function (result) {
        if (options.isCurrent && !options.isCurrent()) return;
        const serverList = (result.list || []).map(function (item) {
            return decorateChatItem(item, options.userId, options.peer);
        });
        if (!isMore) {
          const list = mergePending(mergePending(serverList, options.live || []), options.pending || []);
            const patch = {};
            patch[keys.history] = list;
            patch[keys.hasMore] = result.hasMore;
            patch[keys.loading] = false;
            patch[keys.loadingEarlier] = false;
            patch[keys.scrollTo] = lastAnchor(list);
            self.setData(patch);
            return;
        }
        // 更早消息拼在前面，按 id 去重；定位回原首条锚点，避免视口跳动
        const current = self.data[keys.history] || [];
        const restoreAnchor = current.length ? current[0].anchor : '';
        const seen = {};
        current.forEach(function (item) { seen[String(item.id)] = true; });
        const fresh = serverList.filter(function (item) { return !seen[String(item.id)]; });
        const patch = {};
        patch[keys.history] = fresh.concat(current);
        patch[keys.hasMore] = result.hasMore;
        patch[keys.loading] = false;
        patch[keys.loadingEarlier] = false;
        patch[keys.scrollTo] = restoreAnchor || lastAnchor(fresh);
        self.setData(patch);
    }).catch(function () {
        if (options.isCurrent && !options.isCurrent()) return;
        const patch = {};
        patch[keys.loading] = false;
        patch[keys.loadingEarlier] = false;
        self.setData(patch);
        if (options.clearOnError) {
            const emptyPatch = {};
            emptyPatch[keys.history] = [];
            emptyPatch[keys.hasMore] = false;
            self.setData(emptyPatch);
        }
    });
}

/**
 * 滚动到顶部时加载更早消息：先做防抖与游标判断，再回调页面发起请求
 * options.loadMore(beforeId) 由页面提供，保留各自的会话校验/并发令牌逻辑
 */
function loadEarlier(page, options) {
    const keys = options.keys;
    if (page.data[keys.loadingEarlier] || page.data[keys.loading] || !page.data[keys.hasMore]) return;
    const firstServerId = firstRealId(page.data[keys.history] || []);
    if (!firstServerId) return;
    options.loadMore(firstServerId);
}

module.exports = {
    KEYS: KEYS,
    CHAT_PAGE_SIZE: CHAT_PAGE_SIZE,
    avatarColor: avatarColor,
    formatChatTime: formatChatTime,
    lastAnchor: lastAnchor,
    firstRealId: firstRealId,
    decorateChatItem: decorateChatItem,
    applyUnread: applyUnread,
    mergePending: mergePending,
    loadHistoryPage: loadHistoryPage,
    loadEarlier: loadEarlier
};
