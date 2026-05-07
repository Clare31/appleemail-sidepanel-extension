# AppleEmail Side Panel

独立的 Chrome 扩展，使用侧边栏导入 AppleEmail 邮箱令牌并自动轮询验证码。

## 支持格式

`txt` 文件中每行一条：

```txt
email----passwordOrNote----client_id----refresh_token
```

## 功能

- 拖拽或选择 `txt` 文件导入
- 一行一个邮箱卡片
- 复制邮箱后自动设为当前使用并高亮
- 当前邮箱自动轮询 `INBOX` / `Junk` 验证码
- 验证码显示在卡片中并可一键复制
- 支持将不用的邮箱移入垃圾箱
- 垃圾箱默认折叠，可展开恢复或彻底删除

## 安装

1. 打开 `chrome://extensions/`
2. 开启开发者模式
3. 点击“加载已解压的扩展程序”
4. 选择 `appleemail-sidepanel-extension` 目录
5. 点击扩展图标，Chrome 会打开该扩展的侧边栏
