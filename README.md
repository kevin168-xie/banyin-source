# 半音专属聚合音源

供「半音 Banyin」/ 洛雪音乐自定义音源使用。仅供个人学习研究，请勿用于商业用途或批量下载。

## 订阅地址（导入到 音源 → 网络地址）

- 国内代理（推荐）：`https://gh-proxy.org/https://raw.githubusercontent.com/kevin168-xie/banyin-source/main/latest.js`
- CDN 镜像（备选）：`https://cdn.jsdelivr.net/gh/kevin168-xie/banyin-source@main/latest.js`
- 直连：`https://raw.githubusercontent.com/kevin168-xie/banyin-source/main/latest.js`

## 平台与上游

| 平台 | 上游池（按顺序回退） | 说明 |
| --- | --- | --- |
| 酷我 kw | 海棠 JSON → 念念不忘 JSON → 海棠直出 | 返回 `car-*.kuwo.cn` 完整直链（128k mp3） |
| 网易云 wy | 七七叶 meting → GD Studio → 175 直出 | 302 到 `music.126.net` 完整文件（320k） |

## 为什么之前只能播几秒

旧版用的是酷我免登录取址接口 `antiserver.kuwo.cn/anti.s`，该接口对不同歌曲一律返回 **181521 字节**（128k 下约 11 秒）的试听占位片段。播放器收到 200 后正常起播，播到片段末尾自然中断。

v1.1.0 的两道防线：

1. **换完整音频上游**：不再依赖免登录试听接口。
2. **长度闸门**：取到地址后发一次 `Range: bytes=0-1`，从 `Content-Range` 读总字节数；小于 900KB 判定为试听片段，直接丢弃并换下一个上游。探测只下载 2 字节，不会拖慢播放。

## 版本

- v1.0.0（2026-12-16）首次发布：kw 官方接口 + wy GD 聚合，多档回退。
- v1.1.0（2026-12-16）修复「只能播几秒」：更换完整音频上游池 + 长度闸门拦截试听片段。
