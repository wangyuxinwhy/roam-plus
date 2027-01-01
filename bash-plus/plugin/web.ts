import { defineFacet } from "@earendil-works/pi-roam/v1";
import { PluginTexts } from "@earendil-works/pi-roam/v1/web";
import { bashYield } from "./plugin.ts";

export default defineFacet((_host, self) => {
  self.contribute(PluginTexts, [
    { locale: "zh-Hans", plugins: { [bashYield.name]: { description: "在后台运行耗时命令。" } } },
    { locale: "zh-Hant", plugins: { [bashYield.name]: { description: "在背景執行耗時的指令。" } } },
  ]);
});
