//'http://192.168.50.23:8000/api' 
// http://192.168.71.83:8000/api

const base_url = 'http://192.168.50.23'
const ws_base_url = base_url.replace(/^https/, 'wss').replace(/^http/, 'ws')

const smart_chat_enabled = true
const realtime_recommend = true

module.exports = {
  API_BASE_URL: base_url + ':8000/api',
  WS_BASE_URL: ws_base_url + ':8000',
  IMAGE_BASE_URL: base_url + ':8888/buckets/pics/',
  PROFILE_KEY: 'profile',
  LOGGED_IN_KEY: 'logged_in',
  TOKEN_KEY: 'auth_token',
  SMART_CHAT_ENABLED: smart_chat_enabled,
  SMART_CHAT_USER_KEY: 'smart_chat_selected_user',
  SMART_CHAT_DETAIL_PENDING_KEY: 'smart_chat_detail_pending',
  SMART_CHAT_DETAIL_FROM_KEY: 'smart_chat_detail_from',
  REALTIME_RECOMMEND: realtime_recommend
};