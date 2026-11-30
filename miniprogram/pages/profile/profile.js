const { API_BASE_URL, IMAGE_BASE_URL, PROFILE_KEY } = require('../../utils/config');
const api = require('../../utils/api');
const auth = require('../../utils/auth');
const loginBehavior = require('../../utils/login-behavior');
const tabBar = require('../../utils/tab-bar');
const tagsUtil = require('../../utils/tags');

const GENDERS = [
    { value: 1, text: '男' },
    { value: 2, text: '女' }
];

const EDUCATIONS = [
    { value: 1, text: '高中及以下' },
    { value: 2, text: '大专' },
    { value: 3, text: '本科' },
    { value: 4, text: '硕士' },
    { value: 5, text: '博士' }
];

const INCOMES = [
    { value: 1, text: '5k 以下' },
    { value: 2, text: '5k-10k' },
    { value: 3, text: '10k-20k' },
    { value: 4, text: '20k-50k' },
    { value: 5, text: '50k 以上' }
];

function getFormData() {
  const profile = wx.getStorageSync(PROFILE_KEY) || {}
  return {
    user_id: 'user_id' in profile ? profile.user_id : 0,
    image_url: 'image_url' in profile ? profile.image_url : '',
    name: 'name' in profile ? profile.name : '',
    birthday: 'birthday' in profile ? profile.birthday : '2000-01-01',
    current_city: 'current_city' in profile ? profile.current_city : '',
    education: 'education' in profile ? profile.education : 1,
    gender: 'gender' in profile ? profile.gender : 1,
    income: 'income' in profile ? profile.income : 1,
    job: 'job' in profile ? profile.job : '',
    school: 'school' in profile ? profile.school : '',
    self_intro: 'self_intro' in profile ? profile.self_intro : ''
    };
}

function todayString() {
    const d = new Date();
    const month = d.getMonth() + 1 < 10 ? '0' + (d.getMonth() + 1) : String(d.getMonth() + 1);
    const day = d.getDate() < 10 ? '0' + d.getDate() : String(d.getDate());
    return d.getFullYear() + '-' + month + '-' + day;
}

const pageOptions = {
    data: {
        loggedIn: false,
        showLogin: false,
        form: getFormData(),
        genderOptions: GENDERS,
        educationOptions: EDUCATIONS,
        incomeOptions: INCOMES,
        genderIndex: 0,
        educationIndex: 0,
        incomeIndex: 0,
        genderText: '男',
        educationText: '本科',
        incomeText: '20k-50k',
        vipChecked: false,
        maxDate: todayString(),
        errorText: '',
        saving: false,
        profileLoaded: false,
        imageBaseUrl: IMAGE_BASE_URL,
        myTags: { personality: [], hobby: [] },
        showPersonalityEditor: false,
        showHobbyEditor: false,
        tagSaving: false
    },

    onShow: function () {
        this.refreshAuth();
        tabBar.sync(this, 3);
    },

    reloadForm: function () {
      const form = getFormData();
      const patch = { form: form, errorText: '' };
      // 同步三个 picker 的派生字段
      for (let i = 0; i < GENDERS.length; i++) {
          if (GENDERS[i].value === form.gender) {
              patch.genderIndex = i; patch.genderText = GENDERS[i].text;
          }
      }
      for (let i = 0; i < EDUCATIONS.length; i++) {
          if (EDUCATIONS[i].value === form.education) {
              patch.genderIndex = i; patch.genderText = EDUCATIONS[i].text;
          }
      }
      for (let i = 0; i < INCOMES.length; i++) {
        if (INCOMES[i].value === form.income) {
            patch.genderIndex = i; patch.genderText = INCOMES[i].text;
        }
    }
      this.setData(patch);
    },
    refreshAuth: function () {
        const loggedIn = auth.isLoggedIn();
        this.setData({ loggedIn: loggedIn });
        if (loggedIn) {
            this.loadMyTags();
        } else {
            this.setData({ showLogin: true, myTags: { personality: [], hobby: [] } });
        }
    },

    // 拉取当前用户已保存的标签
    loadMyTags: function () {
        const profile = wx.getStorageSync(PROFILE_KEY) || {};
        const userId = profile.user_id;
        if (userId === undefined || userId === null || userId === '') return;
        const self = this;
        api.getUserTags(userId).then(function (data) {
            const tags = data || {};
            self.setData({
                myTags: {
                    personality: Array.isArray(tags.personality) ? tags.personality : [],
                    hobby: Array.isArray(tags.hobby) ? tags.hobby : []
                }
            });
        }).catch(function () {});
    },

    // 两个标签各自独立弹窗
    openPersonalityEditor: function () {
        this.setData({ showPersonalityEditor: true });
    },

    openHobbyEditor: function () {
        this.setData({ showHobbyEditor: true });
    },

    closePersonalityEditor: function () {
        this.setData({ showPersonalityEditor: false });
    },

    closeHobbyEditor: function () {
        this.setData({ showHobbyEditor: false });
    },

    // 编辑弹窗里每次勾选都实时回传，先在主页标签卡片显示（不落库）
    onTagChange: function (event) {
        const detail = event.detail || {};
        const type = detail.type === 'hobby' ? 'hobby' : 'personality';
        const tags = Array.isArray(detail.tags) ? detail.tags : [];
        const myTags = Object.assign({}, this.data.myTags);
        myTags[type] = tags;
        this.setData({ myTags: myTags });
    },

    saveTags: function (event) {
        if (this.data.tagSaving) return;
        const self = this;
        const detail = event.detail || {};
        const type = detail.type === 'hobby' ? 'hobby' : 'personality';
        const tags = Array.isArray(detail.tags) ? detail.tags : [];
        const myTags = Object.assign({}, this.data.myTags);
        myTags[type] = tags;
        this.setData({ tagSaving: true });
        wx.showLoading({ title: '保存中' });
        // 后端是全量覆盖，提交时把两类当前标签一起带上，避免清掉另一类
        api.saveUserTags(myTags.personality, myTags.hobby).then(function () {
            wx.hideLoading();
            self.setData({
                tagSaving: false,
                showPersonalityEditor: false,
                showHobbyEditor: false,
                myTags: myTags
            });
            wx.showToast({ title: '标签已保存', icon: 'success' });
        }).catch(function () {
            wx.hideLoading();
            self.setData({ tagSaving: false });
            wx.showToast({ title: '保存失败，请重试', icon: 'none' });
        });
    },

    openLogin: function () {
        this.setData({ showLogin: true });
    },

    afterLogin: function () {
        //this.loadProfile();
        this.reloadForm();
        this.loadMyTags();
    },

    afterCloseLogin: function () {
        wx.switchTab({ url: '/pages/recommend/recommend' });
    },

    setField: function (field, value) {
        const patch = {};
        patch['form.' + field] = value;
        patch.errorText = '';
        this.setData(patch);
    },

    onFieldInput: function (event) {
        this.setField(event.currentTarget.dataset.field, event.detail.value);
    },

    onDateChange: function (event) {
        this.setField('birthday', event.detail.value);
    },

    onPickerChange: function (event) {
        const type = event.currentTarget.dataset.type;
        const index = Number(event.detail.value);
        const patch = {};
        if (type === 'gender') {
            patch['form.gender'] = GENDERS[index].value;
            patch.genderIndex = index;
            patch.genderText = GENDERS[index].text;
        } else if (type === 'education') {
            patch['form.education'] = EDUCATIONS[index].value;
            patch.educationIndex = index;
            patch.educationText = EDUCATIONS[index].text;
        } else if (type === 'income') {
            patch['form.income'] = INCOMES[index].value;
            patch.incomeIndex = index;
            patch.incomeText = INCOMES[index].text;
        }
        patch.errorText = '';
        this.setData(patch);
    },

    onVipChange: function (event) {
        const checked = event.detail.value;
        this.setData({ vipChecked: checked });
        this.setField('vip', checked ? '1' : '');
    },

    chooseImage: function () {
        const self = this;
        wx.chooseMedia({
            count: 1,
            mediaType: ['image'],
            sourceType: ['album', 'camera'],
            success: function (res) {
                const file = res.tempFiles && res.tempFiles[0];
                if (!file) return;
                wx.showLoading({ title: '上传中' });
                api.uploadImage(file.tempFilePath).then(function (data) {
                    wx.hideLoading();
                    //const url = (data && (data.url || data.image_url)) || file.tempFilePath;
                    const url = data && (data.url || data.image_url);
                    self.setField('image_url', url);
                }).catch(function () {
                    wx.hideLoading();
                    wx.showToast({ title: '图片上传失败', icon: 'none' });
                });
            }
        });
    },

    saveProfile: function () {
        if (this.data.saving) return;
        const form = this.data.form;
        if (!form.name || !form.name.trim()) {
            this.setData({ errorText: '请填写名字' });
            return;
        }
        const self = this;
        this.setData({ saving: true });
        wx.showLoading({ title: '保存中' });
        // 标签在编辑器里勾选时已实时同步到 myTags，这里直接用当前值
        const myTags = this.data.myTags || { personality: [], hobby: [] };
        // 保存资料时一并保存标签，两个接口都成功才算成功
        Promise.all([
            api.saveProfile(form),
            api.saveUserTags(myTags.personality || [], myTags.hobby || [])
        ]).then(function () {
            wx.hideLoading();
            self.setData({
                saving: false,
                showPersonalityEditor: false,
                showHobbyEditor: false,
                myTags: myTags
            });
            wx.showToast({ title: '保存成功', icon: 'success' });
            wx.setStorageSync(PROFILE_KEY, form);
        }).catch(function () {
            wx.hideLoading();
            self.setData({ saving: false });
            wx.showToast({ title: '保存失败，请重试', icon: 'none' });
        });
    }
};

Page(Object.assign({}, loginBehavior, pageOptions));
