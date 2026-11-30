const { HOBBY_ICONS } = require('../../utils/tags');

Component({
    properties: {
        personality: {
            type: Array,
            value: []
        },
        hobby: {
            type: Array,
            value: []
        },
        compact: {
            type: Boolean,
            value: false
        }
    },
    data: {
        hobbyList: []
    },
    observers: {
        // 爱好字段是字符串数组，这里补上图标供 WXML 直接渲染
        hobby: function (hobby) {
            this.setData({
                hobbyList: (hobby || []).map(function (tag) {
                    return { text: tag, icon: HOBBY_ICONS[tag] || '' };
                })
            });
        }
    }
});
