// Entry point. All the logic lives in pipeline.ts so this stays tiny.
import { runPipeline } from "./pipeline";

runPipeline().catch((err) => {
  console.error("Pipeline failed:", err?.message || err);
  process.exit(1);
});
