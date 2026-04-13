<p align="center">
  <img src="assets/icon-128.png" alt="ChatGPT Silent Speedup 图标" width="96" height="96">
</p>

<h1 align="center">ChatGPT Silent Speedup</h1>

<p align="center">
  一个专门解决 ChatGPT 长对话持续变慢问题的 Chrome 插件。
</p>

<p align="center">
  <a href="./README.md">English</a>
</p>

## 为什么做这个

ChatGPT 的一个对话如果一直用、一直长，前端页面会越来越重。
消息越多，DOM 越大，布局和渲染压力也会越来越高，最后整个页面会开始发沉、发卡。

这个项目专门解决的是下面这个场景：

- 一个对话从短会话开始
- 你持续在同一个对话里工作
- 它慢慢涨到很长
- 页面依然尽量保持流畅

## 原理

这个插件不会只用 CSS 把旧消息藏起来，而是把较早的对话 turn 从 live DOM 里移出去。

- 识别 ChatGPT 页面里的对话 turn
- 只保留最近一段 live window
- 较早的 turn 从 live DOM 中移除
- 页面上方保留一条很细的折叠条
- 支持 `Show N` 和 `Show all`
- 恢复时按原位置插回，避免顺序和格式错乱
- 同一个对话继续增长时，会自动再次收口

## 适用于什么情况

- 一个 ChatGPT 对话被你持续使用很久
- 研究、写作、编程、规划这类会在同一线程里长期推进的工作
- 对话已经变得很长，继续输入和浏览开始变慢

## Scope

这个项目故意做得很窄。

- 只支持 Chrome
- 只支持 ChatGPT Web
- 默认静默运行
- 只做长对话流畅性优化

它不打算变成一个“大而全”的 ChatGPT 工具箱。

- 不做导出
- 不做搜索
- 不做 Prompt 库
- 不做时间线
- 不做文件夹管理
- 不做浮动工具栏或侧边面板

它也不以“一个超长旧会话首次打开更快”为主要目标。
它最擅长的是“同一个对话持续变长时，页面还能保持顺滑”。

## 安装

```bash
git clone https://github.com/sypsyp97/chatgpt-silent-speedup.git
cd chatgpt-silent-speedup
```

然后在 Chrome 中加载：

1. 打开 `chrome://extensions/`
2. 打开右上角 `Developer mode`
3. 点击 `Load unpacked`
4. 选择刚刚 clone 下来的仓库目录

## 使用方式

- 默认保留最近 `18` 条 turn
- 对话继续增长后，较早的 turn 会从 live DOM 中移除
- 页面上方会出现一条细的折叠条
- `Show N` 会恢复一部分旧消息
- `Show all` 会恢复当前页全部消息
- 弹窗里的 `Reveal page` 也会把当前页面完全展开

## 参考说明

这个项目是独立开发的。

在前期调研阶段，我们看过 ChatGPT 长对话优化方向的一些公开项目，其中包括：

- https://github.com/bujue3709/chatgpt-Long-conversation-optimization

那个仓库对我们的价值主要是帮助确认“这个问题值得做”。
当前这个仓库里的实现方式、产品范围、UI，以及现在这套“DOM 移除 + marker 原位恢复”的机制，都是围绕更窄的 Chrome-only 场景单独开发的。
