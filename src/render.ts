// SVG -> PNG внутри Worker: resvg (wasm) и один шрифт, без внешних сервисов.
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import font from "./fonts/LiberationSans-Regular.ttf";

let ready: Promise<void> | undefined;

export async function svgToPng(svg: string): Promise<Uint8Array> {
  ready ??= initWasm(wasm);
  await ready;
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1800 },
    font: { fontBuffers: [new Uint8Array(font)], defaultFontFamily: "Liberation Sans", loadSystemFonts: false },
  });
  return resvg.render().asPng();
}
