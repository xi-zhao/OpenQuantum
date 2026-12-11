import { isMap, isSeq, parseDocument } from "yaml";

const pilot = ["deepquantum_local", "tensorcircuit_local", "mindquantum_local", "pyquil_local",
  "spinqit_local", "qutrunk_local", "qcompute_local", "qibo_local"];

export function webMcpExclusions(profile = "full", include = "") {
  if (!["full", "compact"].includes(profile)) throw new Error("OPENQUANTUM_WEB_MCP_PROFILE must be compact or full");
  const requested = include.split(",").map(name => name.trim()).filter(Boolean);
  for (const name of requested) {
    if (!pilot.includes(name)) throw new Error(`Unknown OPENQUANTUM_WEB_MCP_INCLUDE server: ${name}`);
  }
  return new Set(profile === "compact" ? pilot.filter(name => !requested.includes(name)) : []);
}

// Omit the registrations from this Web composition. A missing registration
// is not a user prohibition when the same Home is later opened by Desktop.
export function webMcpPreset(source, excluded) {
  if (!excluded.size) return source;
  const document = parseDocument(source, { customTags: [{ tag: "tag:yaml.org,2002:js", resolve: value => value }] });
  if (document.errors.length || !isSeq(document.contents)) throw new Error("Invalid OpenQuantum Web preset");
  document.contents.items = document.contents.items.filter(row => !isMap(row) || !excluded.has(row.getIn(["config", "serverName"])));
  return document.toString({ lineWidth: 0 });
}
