import { runJob } from "../src/jobs.js";
import { setInlineRunner } from "../src/lib/queue.js";
setInlineRunner(runJob);
