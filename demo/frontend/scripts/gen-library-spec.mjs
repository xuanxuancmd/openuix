#!/usr/bin/env node
/**
 * 组件库规格生成脚本 —— 官方 @openuidev/cli `openui generate --spec` 机制的最小移植。
 *
 * 与 packages/openui-cli/src/commands/generate/lib/worker.ts 同一做法：
 *   1. esbuild 把 src/library.ts 打成单文件 CJS（CSS/图片等资产导入打桩）；
 *   2. Node 执行该 bundle，取 `library`（createLibrary 产物）与 `promptOptions` 导出；
 *   3. 写出 src/generated/spec.json = { ...toSpec(), schema: toJSONSchema(), promptOptions }。
 *
 * 产出被 /api/chat 读取：library 部分喂给官方 generateSystemPrompt，promptOptions
 * 提供官方组件库自带的 examples/additionalRules（§6.2 依赖倒置：服务端不 import
 * React 组件运行时，只消费纯数据规格）。
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import * as esbuild from "esbuild";

// .mjs 里没有 require；用 createRequire 加载打包出的 CJS bundle。
const require = createRequire(import.meta.url);

const root = process.cwd();
const entry = path.join(root, "src", "library.ts");
const outFile = path.join(root, "src", "generated", "spec.json");

/** 资产导入打桩：React 组件模块里的 CSS/字体/图片 import 在 Node 里不可求值。 */
const ASSET_RE = /\.(css|scss|less|sass|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|eot)(\?.*)?$/i;
function assetStubPlugin() {
  return {
    name: "openui-asset-stub",
    setup(build) {
      build.onResolve({ filter: ASSET_RE }, (args) => {
        const assetPath = args.path.split("?")[0];
        const resolvedPath = path.isAbsolute(assetPath)
          ? assetPath
          : path.join(args.resolveDir, assetPath);
        return { path: resolvedPath, namespace: "openui-asset-stub" };
      });
      build.onLoad({ filter: /.*/, namespace: "openui-asset-stub" }, (args) => {
        const ext = path.extname(args.path).toLowerCase();
        const contents =
          ext === ".svg"
            ? "export default {}; export const ReactComponent = () => null;"
            : "export default {};";
        return { contents, loader: "js" };
      });
    },
  };
}

function isLibrary(value) {
  return (
    !!value &&
    typeof value === "object" &&
    typeof value.prompt === "function" &&
    typeof value.toSpec === "function"
  );
}

async function main() {
  if (!fs.existsSync(entry)) {
    console.error(`[gen-library-spec] entry not found: ${entry}`);
    process.exit(1);
  }

  const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), "openui-demo-gen-"));
  const bundlePath = path.join(bundleDir, "entry.cjs");
  let mod;
  try {
    await esbuild.build({
      absWorkingDir: root,
      bundle: true,
      entryPoints: [entry],
      format: "cjs",
      outfile: bundlePath,
      platform: "node",
      plugins: [assetStubPlugin()],
      target: "node18",
      write: true,
    });
    mod = require(bundlePath);
  } finally {
    fs.rmSync(bundleDir, { force: true, recursive: true });
  }

  const library = isLibrary(mod.library)
    ? mod.library
    : Object.values(mod).find((v) => isLibrary(v));
  if (!library) {
    console.error(`[gen-library-spec] no createLibrary() export found in ${entry}`);
    process.exit(1);
  }

  const promptOptions =
    mod.promptOptions && typeof mod.promptOptions === "object" ? mod.promptOptions : undefined;

  const spec = {
    ...library.toSpec(),
    schema: library.toJSONSchema(),
    ...(promptOptions ? { promptOptions } : {}),
  };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(spec, null, 2) + "\n");
  console.log(`[gen-library-spec] written ${outFile} (root=${spec.root ?? "?"})`);
}

main();
