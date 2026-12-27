/**
 * OpenUI 组件库规格生成入口（scripts/gen-library-spec.mjs 的打包对象）。
 *
 * 机制对齐官方 @openuidev/cli 的 `openui generate src/library.ts --spec`：
 * 用 esbuild 打包本文件（资产导入打桩），取 `library` 与 `promptOptions`
 * 两个导出，写出 `src/generated/spec.json`（library.toSpec() + schema +
 * promptOptions），供服务端 /api/chat 组装系统提示词使用（§6.2 官方管线）。
 *
 * 组件库固定采用 react-ui 的 openuiLibrary（root=Stack；设计文档 v1.1 §14.2）。
 * 本文件只被规格生成脚本打包执行，不进入 Next 应用运行时。
 */
import { openuiAdditionalRules, openuiExamples, openuiLibrary } from "@openuidev/react-ui";

export { openuiLibrary };
export { openuiLibrary as library };

/**
 * 官方组件库自带的提示词选项（静态组件示例与通用规则）。
 * 契约投喂（tools/toolExamples/契约 additionalRules）在 /api/chat 组装时叠加，
 * 这里只提供库自身的 examples/additionalRules。
 */
export const promptOptions = {
  examples: openuiExamples,
  additionalRules: openuiAdditionalRules,
};
