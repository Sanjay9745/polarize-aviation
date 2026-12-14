import { readFileSync } from "node:fs";
import path from "node:path";
import { planDay } from "./planner.js";

function main(args) {
  const inputArg = args[0];
  if (!inputArg) {
    console.error("Usage: node src/cli.js <path-to-input.json>");
    process.exitCode = 1;
    return;
  }

  const inputPath = path.resolve(inputArg);
  const raw = readFileSync(inputPath, "utf8");
  const input = JSON.parse(raw);
  const output = planDay(input);

  console.log(JSON.stringify(output, null, 2));
}

try {
  main(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
