// PROTOTYPE: attribute bytes of a built chunk to source packages via its source map.
const fs = require("fs");
const { SourceMapConsumer } = require("source-map-js");
const [js, top = 30] = process.argv.slice(2);
const code = fs.readFileSync(js, "utf8");
const map = new SourceMapConsumer(
  JSON.parse(fs.readFileSync(js + ".map", "utf8")),
);
const lines = code.split("\n");
const sizes = {};
let total = 0;
map.eachMapping((m) => {}, null);
// walk generated positions: attribute each generated segment to its source
const segs = [];
map.eachMapping((m) => segs.push(m), null, SourceMapConsumer.GENERATED_ORDER);
for (let i = 0; i < segs.length; i++) {
  const a = segs[i],
    b = segs[i + 1];
  let len;
  if (b && b.generatedLine === a.generatedLine)
    len = b.generatedColumn - a.generatedColumn;
  else len = (lines[a.generatedLine - 1] ?? "").length - a.generatedColumn;
  if (len <= 0) continue;
  let src = a.source || "(none)";
  src = src.replace(/^(\.\.\/)+/, "");
  let key;
  const nm = src.match(/node_modules\/((@[^/]+\/)?[^/]+)/);
  if (nm) key = "npm:" + nm[1];
  else key = src.split("/").slice(0, 2).join("/");
  sizes[key] = (sizes[key] || 0) + len;
  total += len;
}
const rows = Object.entries(sizes)
  .sort((a, b) => b[1] - a[1])
  .slice(0, Number(top));
console.log("total attributed", total, "of", code.length);
for (const [k, v] of rows)
  console.log(String(Math.round(v / 1024)).padStart(6) + " KB  " + k);
