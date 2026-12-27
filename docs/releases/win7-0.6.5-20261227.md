Open Skydive 0.6.5 的 **Windows 7 SP1 x64 便携版**：解压即可使用，不用安装。

这是在[官方项目](https://github.com/Valen-Team/open-skydive) 0.6.5 版之后的源码上修改而成的非官方版本，不是 Valen Team 发布的。Windows 10 和 11 用户请使用[官方版本](https://github.com/Valen-Team/open-skydive/releases)。

## 使用前准备

Windows 7 不能直接运行这个程序，要先安装兼容层 VxKex NEXT。

1. 安装 [VxKex NEXT 12 月 27 日版](https://github.com/liusj2000/VxKex-NEXT/releases/tag/KexSetup_Release_1.2.3.2463_20261227_2020)，按提示重启电脑。缺少的 Windows 补丁可以从该页面下载。
2. 从本页 **Assets** 下载 `Open-Skydive-0.6.5-windows-x64-portable.zip`，解压到任意文件夹。不要只取出其中的 exe。
3. 右键点击 `Open Skydive.exe`，选择“属性”，在 **VxKex** 选项卡中勾选“为此程序启用 VxKex NEXT”。不需要伪装 Windows 版本。
4. 双击 `Open Skydive.exe`。移动或改名文件夹后，要重新做第 3 步。

建议另外安装 PowerShell 7 并为它启用 VxKex，程序会优先使用它。没有时使用系统自带的 PowerShell。

## 与官方版的区别

- 不依赖 Windows 7 没有的 `tar.exe`，可以直接解压语音包和 Codex 压缩包。
- 优先使用 PowerShell 7。
- 电脑较慢时，不再因为查询用户信息超时而无法建立本机通信。
- 修复更新语音包时可能误删文件的问题：如果语音包目录是链接到别处的，原来会清空链接指向的文件夹。
- 便携版不会自动安装更新。“检查更新”只会打开官方发布页，那里的版本**不含**以上 Windows 7 修改。

## 数据保存位置

设置保存在 `%APPDATA%\Open Skydive`，语音包保存在用户文件夹的 `.cache\open-skydive`，都不在程序文件夹里。换电脑时需要重新设置。删除程序文件夹不会删除这些数据。

## 离线语音包（可选）

只用文字操作不需要语音包。要用语音，从本页 **Assets** 另外下载默认的中英文语音包（约 134 MB）：

`sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05.tar.bz2`

下载后不要解压。在程序的“设置语音”页面点击**导入离线归档**，选择这个文件。程序会先核对校验值再安装。

程序内的“下载”按钮会从 GitHub 下载同一个文件，能正常连接 GitHub 时也可以直接用它。语音包来自 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)，内容没有改动；模型来自 [X-ASR](https://github.com/Gilgamesh-J/X-ASR)，使用 Apache-2.0 许可证，见 `LICENSE-NOTICE-x-asr-model.txt`。

## 验证与限制

- 在 Windows 7 SP1 x64 虚拟机上，用本包解压出的程序测试：启动、桌面操作练习、流程录制与回放、月球海报演示均通过。
- 单元测试 1916 项：1872 项通过，0 项失败，31 项取消，13 项跳过。取消的 31 项是 Node 22 与项目测试写法不兼容造成的，未修改的官方代码结果相同。
- 按上面的步骤启用 VxKex 后，程序能正常启动。
- 离线语音包：用本包导入成功，语音包自带的 4 段中英文录音都能识别。
- 语音控制只用合成语音和模拟麦克风测过：“选择日落”“点一下日落”“请点击日落按钮”都听对并点中了目标；语速较慢的“点击日落”和英文“Click Sunset”没有听对。
- 测试虚拟机上，第一次打开麦克风时加载语音模型约需 10 秒，请稍等再说话。
- 真实麦克风、连接大模型控制桌面，以及有独立显卡的电脑，都还没有测试。首次使用请选择“只标注，不操作”，并用不重要的文档试用。
- 程序没有数字签名，系统可能提示风险。请核对下面的 SHA256。

## 文件信息

| 项目 | 内容 |
| --- | --- |
| 文件名 | `Open-Skydive-0.6.5-windows-x64-portable.zip` |
| 文件大小 | 172,402,380 字节，解压后约 385 MB |
| SHA256 | `270D0DA6EEFD3BC212E92F30C6BC545240C8DD5B73A94FB56DE5B66661A72F23` |
| 语音包大小 | 133,898,007 字节 |
| 语音包 SHA256 | `8A6FCA056E1A342546EDD78BE4D50274E2C01898E7B8AE8FC336F6410319C399` |

源码见本页标签对应的提交，修改记录见 [docs/win7](https://github.com/liusj2000/open-skydive/tree/win7-0.6.5-20261227/docs/win7)，也可以[查看全部改动](https://github.com/liusj2000/open-skydive/compare/3f4dbd3...win7-0.6.5-20261227)。

Open Skydive 使用 Apache-2.0 许可证。各组件的许可证在 `LICENSE`、`LICENSES.chromium.html` 和 `resources\app` 文件夹中。
