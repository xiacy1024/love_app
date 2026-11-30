const { PERSONALITY_TAGS, HOBBY_TAGS, HOBBY_ICONS } = require('../../utils/tags');

// 每个类型一套独立配置：标签池、数量上限、弹窗文案、选中高亮样式
const CONFIG = {
    personality: {
        pool: PERSONALITY_TAGS,
        max: 10,
        title: '编辑我的性格',
        desc: '选好性格标签，能帮你遇到更合拍的人，最多选 10 个，可随时修改。',
        sectionTitle: '性格标签',
        activeClass: 'editor-tag-active',
        maxTip: '性格标签最多选 10 个',
        confirmText: '保存性格标签'
    },
    hobby: {
        pool: HOBBY_TAGS,
        max: 8,
        title: '编辑我的爱好',
        desc: '选好爱好标签，更容易找到兴趣相投的人，最多选 8 个，可随时修改。',
        sectionTitle: '爱好标签',
        activeClass: 'editor-tag-active-hobby',
        maxTip: '爱好标签最多选 8 个',
        confirmText: '保存爱好标签'
    }
};

// 把标签池转成渲染项：cls、icon 都算好，WXML 只做取值，不用任何表达式判断
function toOptions(pool, selected, activeClass, withIcon) {
    return pool.map(function (tag) {
        return {
            text: tag,
            icon: withIcon ? (HOBBY_ICONS[tag] || '') : '',
            cls: selected.indexOf(tag) >= 0 ? activeClass : ''
        };
    });
}

Component({
    properties: {
        show: {
            type: Boolean,
            value: false
        },
        // 'personality' | 'hobby'，决定这个弹窗只编辑哪一类标签
        type: {
            type: String,
            value: 'personality'
        },
        // 该类型已选标签（打开时用来初始化草稿）
        selected: {
            type: Array,
            value: []
        }
    },
    data: {
        options: [],
        draft: [],
        title: '',
        desc: '',
        sectionTitle: '',
        confirmText: '',
        maxTip: '',
        max: 10,
        activeCls: ''
    },
    observers: {
        // 只在弹窗打开时初始化草稿；只监听 show，避免选中回传后把正在选的标签重置
        show: function (show) {
            if (!show) return;
            const cfg = CONFIG[this.properties.type] || CONFIG.personality;
            const selected = (this.properties.selected || []).filter(function (tag) {
                return cfg.pool.indexOf(tag) >= 0;
            });
            this.setData({
                draft: selected.slice(),
                options: toOptions(cfg.pool, selected, cfg.activeClass, this.properties.type === 'hobby'),
                title: cfg.title,
                desc: cfg.desc,
                sectionTitle: cfg.sectionTitle,
                confirmText: cfg.confirmText,
                maxTip: cfg.maxTip,
                max: cfg.max,
                activeCls: cfg.activeClass
            });
        }
    },
    methods: {
        toggle: function (event) {
            const index = Number(event.currentTarget.dataset.index);
            const opt = this.data.options[index];
            if (!opt) return;
            const tag = opt.text;
            const list = this.data.draft.slice();
            const at = list.indexOf(tag);
            let cls;
            if (at >= 0) {
                list.splice(at, 1);
                cls = '';
            } else {
                if (list.length >= this.data.max) {
                    wx.showToast({ title: this.data.maxTip, icon: 'none' });
                    return;
                }
                list.push(tag);
                cls = this.data.activeCls;
            }
            const options = this.data.options.map(function (item, i) {
                return i === index ? { text: item.text, icon: item.icon, cls: cls } : item;
            });
            this.setData({ draft: list, options: options });
            // 实时回传给主页面显示（不落库，点保存按钮才写接口）
            this.triggerEvent('change', { type: this.properties.type, tags: list });
        },
        confirm: function () {
            this.triggerEvent('confirm', { type: this.properties.type, tags: this.data.draft.slice() });
        },
        close: function () {
            this.triggerEvent('close');
        },
        noop: function () {}
    }
});
