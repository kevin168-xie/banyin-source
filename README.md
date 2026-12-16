# 半音专属聚合音源

供「半音 Banyin」/ 洛雪音乐自定义音源使用。仅供个人学习研究，请勿用于商业用途或批量下载。

## 订阅地址（导入到 音源 → 网络地址）

- 直连：`https://raw.githubusercontent.com/kevin168-xie/banyin-source/main/latest.js`
- 国内代理备用：`https://gh-proxy.org/https://raw.githubusercontent.com/kevin168-xie/banyin-source/main/latest.js`

## 平台与上游

| 平台 | 上游 | 实测 |
| --- | --- | --- |
| 酷我 kw | 酷我官方 convert_url 免登录接口（128k mp3） | 206 + audio/mpeg，约 0.2s |
| 网易云 wy | GD Studio 公开聚合（320/192/128/999/740 逐档回退） | 320k 206 + audio/mpeg，约 1.5s |

搜索能力由半音内置（酷我/网易云/QQ）提供，本源只负责取址，符合洛雪约定。

## 版本

- v1.0.0（2026-12-16）首次发布：kw 官方接口 + wy GD 聚合，多档回退。
