# Open Skydive 0.6.5：Win7 缺失 API 记录

**日期**：2026-12-27
**对照**：Windows 7 SP1 x64 + VxKex NEXT 1.2.3.2463
**检查对象**：Electron 45.7.0（Chromium 156）、ffmpeg、SwiftShader、onnxruntime、sherpa-onnx、koffi、esbuild 0.28.2

## 结论

- 静态导入缺失 **0 个**，所以程序能启动。
- 运行中动态查找的函数里，有 **16 个**在 Win7 + VxKex 下仍然没有。调用者都有退路，没有发现因此崩溃。
- 另有 **1 组已有但没有真正实现**的函数（休眠/唤醒通知），已在 VxKex 12-27 版实现。原先写“程序收不到休眠通知”是错的，见下文更正。
- 检查中还发现 VxKex 的 DPI 函数反复加载系统文件，属于效率和安全问题。
- 约 58 个函数由 VxKex 提供，例如 `WaitOnAddress`、`ProcessPrng`、`GetDpiForMonitor`、`CreateDXGIFactory2`。没有 VxKex，程序不能运行。

方法：扫描程序文件里的函数名，与 Win7 和 VxKex 的导出表对照，再用 VxKex 运行日志核对实际调用。扫描只能找到以文字形式出现的函数名。

## 缺失的函数

“处理”一列是对 VxKex-NEXT 的建议，做法见《VxKex-NEXT 实现设计》。

| 函数 | 原系统文件 | 最低系统 | 引用者 | 缺失时调用者怎么做 | 处理 |
|---|---|---|---|---|---|
| `FlsGetValue2` | kernel32 | Win11 24H2（推断） | electron、ffmpeg、SwiftShader、onnxruntime、sherpa、koffi | 改用 `FlsGetValue` | **实现** |
| `IsUserCetAvailableInEnvironment` | kernel32 | Win10 | electron | 视为没有硬件影子堆栈 | **实现**，如实返回“没有” |
| `MFTEnum2` | mfplat | Win10 | electron | 枚举不到指定显卡的编解码器 | **实现** |
| `GetNetworkConnectivityHint` | iphlpapi | Win10 2004 | electron | 按“未知”处理，改用旧方法 | 可选 |
| `VirtualAlloc2` | kernelbase | Win10 1803 | electron | 改用 `VirtualAlloc` | **不能补**，见下 |
| `NtCreateWaitCompletionPacket`、`NtAssociateWaitCompletionPacket`、`NtCancelWaitCompletionPacket` | ntdll | Win8 | esbuild（Go） | 改用普通定时器 | 不补 |
| `DCompositionWaitForCompositorClock`、`DCompositionGetFrameId`、`DCompositionGetStatistics` | dcomp | Win11 | electron | 用其他方式计时 | 不补 |
| `CreateDirect3D11DeviceFromDXGIDevice` | d3d11 | Win10 | electron | 不使用系统的窗口捕获接口 | 不补 |
| `MFCreateSensorActivityMonitor` | mfsensorgroup | Win10 | electron | 不监视摄像头占用 | 不补 |
| `WebAuthNGetApiVersionNumber`、`WebAuthNAuthenticatorMakeCredential` | webauthn | Win10 1903 | electron | 视为系统没有 Windows Hello | 不补 |
| `RtlDisownModuleHeapAllocation` | ntdll | 未查明 | onnxruntime | 未查明；实际运行没有报错 | 不补，继续观察 |

“缺失时调用者怎么做”一列中，查过源码的有 `IsUserCetAvailableInEnvironment`、`GetNetworkConnectivityHint`、`VirtualAlloc2` 和 3 个 `Nt` 函数；其余是根据函数用途和程序实际能运行作出的推断。

`CryptProtectMemory` 在扫描结果里也显示缺失，这是误报：Win7 的 crypt32 有这个函数。

### 为什么不能补 `VirtualAlloc2`

V8 引擎检查 `VirtualAlloc2`、`MapViewOfFile3`、`UnmapViewOfFile2` 三个函数。只要三个都在，就改用“占位符”方式管理内存，而 Win7 内核没有这个功能。

VxKex 已经提供后两个。现在正因为缺少 `VirtualAlloc2`，V8 才走旧方法并正常工作。单独补上它会让程序出错。

## 已有但不完整的函数

| 函数 | VxKex 现状 | 对本程序的影响 |
|---|---|---|
| `PowerRegisterSuspendResumeNotification` 及取消函数 | 占位，返回“不支持” | esbuild 和 Node 忽略失败，无影响 |
| `RegisterSuspendResumeNotification` 及取消函数 | 对窗口句柄总是失败；成功时返回的也不是句柄 | Electron 不受影响，见下面的更正 |
| `MapViewOfFile3` | 接受占位符标志但做不到 | 目前不会被这样调用 |

对本程序的影响：`desktop/main.mjs:4269` 起，程序在休眠时停止按键说话并更新托盘状态，唤醒后重新预热语音。**更正（12-27 安装后实测）**：Electron 45 的电源消息窗口 `Base_PowerMessageWindow` 是顶层窗口，能直接收到系统广播。模拟广播时，它正好收到一次休眠和一次唤醒，不依赖这组函数。真实的休眠还没有测。锁屏通知是另一条途径，不在此列。

## DPI 函数的问题

运行日志（82 份）里反复出现找不到函数的警告：

| 函数 | 次数 |
|---|---:|
| `IsMouseInPointerEnabled` | 1803 |
| `GetDpiForMonitor` | 917 |
| `GetProcessDpiAwareness` | 854 |
| `GetDpiForSystem` | 854 |
| `GetSystemMetricsForDpi` | 854 |

KxUser 每次被调用，都会重新加载 user32 或 shcore 并查找新系统的函数。这带来两个问题：

1. Win7 没有 shcore.dll，加载结果为空，代码仍拿空句柄去查找函数。Windows 会把空句柄当作主程序，日志里就显示“在 electron.exe 中找不到”。如果主程序恰好导出同名函数，会被误调用。
2. 每次查询都多一次加载、查找和写日志，影响速度，也淹没了有用的日志。
