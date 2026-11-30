// Copies the two comparison libraries into web/vendor so the page needs no CDN and no build.
import fs from "node:fs";
const files = [
  ["node_modules/jsqr/dist/jsQR.js", "web/vendor/jsQR.js", "jsQR 1.4.0, Apache-2.0, https://github.com/cozmo/jsQR"],
  ["node_modules/qrcode-generator/qrcode.js", "web/vendor/qrcode.js", "qrcode-generator 1.4.4, MIT, https://github.com/kazuhikoarase/qrcode-generator"],
];
for (const [src, dst, note] of files) fs.writeFileSync(dst, `/* ${note} */\n` + fs.readFileSync(src, "utf8"));
