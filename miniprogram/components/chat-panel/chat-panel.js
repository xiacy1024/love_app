
Component({
  properties: {
    chatUser: { type: Object, value: null },
    chatHistory: { type: Array, value: [] },
    chatLoading: { type: Boolean, value: false },
    chatLoadingEarlier: { type: Boolean, value: false },
    chatHasMore: { type: Boolean, value: true },
    chatScrollTo: { type: String, value: '' }
  },

  data: {
    chatInput: ''
  },

  methods: {
    noop() {},

    closeChat() {
      this.setData({ chatInput: '' });
      this.triggerEvent('close');
    },

    onChatInput(e) {
      this.setData({ chatInput: e.detail.value || '' });
    },

    sendMessage() {
      const text = (this.data.chatInput || '').trim();
      if (!text) return;
      this.triggerEvent('send', text);
      this.setData({ chatInput: '' });
    },

    loadEarlier() {
      this.triggerEvent('loadearlier');
    }
  }
});