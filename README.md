# VIN Image Organizer / VIN 图片整理工具

A small browser tool for organizing vehicle photos by Vehicle Identification Number (VIN) and exporting ZIP archives. Built with React, TypeScript and JSZip.

## Features

- Import JPEG, PNG and WebP photos by file selection, drag-and-drop or clipboard paste.
- Recognize a 17-character VIN in a filename; edit the VIN manually.
- Check VIN format and calculate the ninth-character check digit.
- Preview images, filter validation results and search filenames or VINs.
- Export individual VIN ZIP files or a single archive containing VIN folders.
- Image previews and ZIP generation take place in the browser.

The format and check-digit checks do not establish a vehicle's identity or authenticity. Check the applicable VIN rules before using the output in a real workflow.

## Run locally

With Node.js and npm installed:

```sh
npm ci
npm run dev
```

Open the URL displayed by Vite. Build with `npm run build`. Run the TypeScript check with `npm run lint` and regression tests with `npm test`. Optional real Chrome smoke test after building: `node tests/browser-smoke.mjs` (set `CHROME_PATH` if needed).

The **Export standalone page** button saves a self-contained HTML file with JSZip bundled locally, so no connection to a CDN is needed. For duplicate VINs, batch downloads add a numeric suffix to keep individual ZIP names distinct, and consolidated archives retain each photograph.

---

## 中文

一个用于按车辆识别码（VIN）整理车辆照片并批量导出 ZIP 的浏览器工具。

- 支持 JPEG、PNG、WebP 图片，文件选择、拖放、剪贴板粘贴导入。
- 尝试从文件名识别 17 位 VIN，支持手动编辑及第 9 位校验码检查。
- 图片预览、搜索、按校验结果筛选。
- 分别导出 VIN 压缩包，或导出包含多个 VIN 文件夹的总压缩包。
- 图片预览和 ZIP 打包在浏览器中完成。

格式及校验码检查不能证明车辆身份或真实性。请按实际使用地区的规则核对。

本地运行方法见上方。使用 `npm test` 运行校验与打包回归测试。
导出独立页面包含本地 JSZip，可断网使用。同一 VIN 的批量独立 ZIP 名称自动编号，汇总包保留每张图片，共用同一个 VIN 文件夹。

项目目前尚无单独的开源许可证。
