# 遇见(聊天交友功能的微信小程序)

一个用于展示交友功能开发的微信小程序。用户可以注册登录、填写个人信息、浏览候选人、对他们点赞并实时聊天

演示数据为随机生成的模拟数据

## 主要功能

用户信息展示和实时聊天

实时聊天功能实现：实时信息会快速发布到redis，前端通过websocket服务订阅获取，未读信息会标红点显示

## 功能演示
https://github.com/xiacy1024/love_app/blob/master/love%20app%20demo.mp4
<video src="[https://github.com/user-attachments/assets/xxxxxxxx-xxxx-xxxx](https://github.com/xiacy1024/love_app/blob/master/love%20app%20demo.mp4)" controls></video>
## 代码入口

用户初始化：service/init.py

后端：service/main.py

启动脚本：gunicorn --worker-class eventlet -w 1 main:app

gunicorn -k geventwebsocket.gunicorn.workers.GeventWebSocketWorker -w 1 main:app

(生产环境websocket需要用gunicorn，开发测试可直接用python启动)

前端：miniprogram