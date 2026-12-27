import { writeFile } from "node:fs/promises";
import { build } from "esbuild";

async function buildCapabilityClientBundle(projectRoot) {
  const result = await build({
    absWorkingDir: projectRoot, entryPoints: ["runtime/openquantum/web-capabilities/client.js"],
    bundle: true, write: false, metafile: true, format: "iife", platform: "browser", target: "es2022",
  });
  return {
    text: result.outputFiles[0].text,
    inputs: Object.keys(result.metafile?.inputs ?? {}),
  };
}

export async function capabilityClientSource(projectRoot) {
  return (await buildCapabilityClientBundle(projectRoot)).text;
}

export async function buildCapabilityClient(projectRoot, target) {
  const bundle = await buildCapabilityClientBundle(projectRoot);
  await writeFile(target, bundle.text);
  return { inputs: bundle.inputs };
}
