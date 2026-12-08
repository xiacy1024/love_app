# 遇见(聊天交友功能的微信小程序)

一个用于展示交友功能开发的微信小程序。用户可以注册登录、填写个人信息、浏览候选人、对他们点赞并实时聊天

演示数据为随机生成的模拟数据

## 主要功能

用户信息展示，实时聊天，智能对话推荐

### 实时聊天功能实现

实时信息会快速发布到redis，前端通过websocket服务订阅获取，未读信息会标红点显示

### 智能对话推荐实现

引导用户从年龄、学历、收入、性格、爱好几方面描述自己对心动对象的期待。每次获得用户历史对话中抽取的偏好，并解析最新对话，把用户偏好加到历史偏好里并保存。用户点击“遇见TA”按钮可获得推荐结果。年龄、学历、收入作为过滤条件筛选返回候选人列表，性格、爱好描述会匹配到候选用户所选标签并打分，根据打分对返回候选人进行排序

## 功能演示

### 用户信息展示和实时对话：

https://github.com/xiacy1024/love_app/blob/master/love%20app%20demo.mp4
<video src="[https://github.com/user-attachments/assets/xxxxxxxx-xxxx-xxxx](https://github.com/xiacy1024/love_app/blob/master/love%20app%20demo.mp4)" controls></video>

### 智能对话推荐系统：

https://github.com/xiacy1024/love_app/blob/master/love%20app%20agent%20demo.mp4
<video src="[https://github.com/user-attachments/assets/xxxxxxxx-xxxx-xxxx](https://github.com/xiacy1024/love_app/blob/master/love%20app%20agent%20demo.mp4)" controls></video>

### 智能对话样例：

心动红娘：嗨，我是心动红娘，想找什么样的人？跟我说说，我帮你留意~

用户：我希望她年龄在30岁以下吧，高中以上学历

心动红娘：30岁以下、高中以上学历，我记下了。那性格上你更看重什么呢？

用户：我希望她是个温柔善良的人，性格温和不发火

心动红娘：温柔善良、性格温和，这个我记下啦。那你自己平时喜欢做点什么？有共同爱好更容易聊得来~

用户：能和我一起运动健身最好啦

心动红娘：温柔善良、性格温和，还能和你一起运动健身，这些我都记好啦。收入方面你有想法吗？还是说不太在意？

用户：不太在意

心动红娘：好嘞，你的偏好我都记全啦：30岁以下，高中以上学历，温柔善良不发火，还能陪你一起运动健身，收入不设限。要不要点一下“遇见TA”，看看我帮你挑的人？


## 代码入口

用户初始化：service/init.py

后端：service/main.py

启动脚本：gunicorn --worker-class eventlet -w 1 main:app

gunicorn -k geventwebsocket.gunicorn.workers.GeventWebSocketWorker -w 1 main:app

(生产环境websocket需要用gunicorn，开发测试可直接用python启动)

前端：miniprogram

智能对话系统配置：在环境变量中配置，SMART_CHAT_ENABLED变量表示是否使用智能对话，SMART_CHAT_PERSONALITY_CHECK表示是否对性格标签sbert匹配结果作验证。具体实现逻辑详见https://github.com/xiacy1024/love_app/blob/master/性格标签匹配方式.md